import { randomBytes } from "node:crypto";
import { cfg } from "./config.js";
import { readMarket } from "./price.js";
import { limits, loadLocal, pushRecent, readBalances, recordTrade, saveLocal } from "./state.js";
import { decide, type Decision } from "./brain.js";
import { check } from "./guard.js";
import { execute } from "./swap.js";
import { audit, type AuditEntry } from "./audit.js";
import { topicLink } from "./hedera.js";

const args = process.argv.slice(2);
const flag = (f: string) => args.includes(f);
const opt = (f: string) => {
  const i = args.indexOf(f);
  return i >= 0 ? args[i + 1] : undefined;
};

export async function tick() {
  const id = randomBytes(3).toString("hex");
  const local = loadLocal();
  console.log(`\n=== Vigil tick ${id} @ ${new Date().toISOString()} ===`);

  const [market, balances] = await Promise.all([readMarket(), readBalances()]);
  console.log(`price $${market.price.toFixed(5)} (${market.source}) momentum ${market.momentumPct.toFixed(2)}% vol ${market.volatilityPct.toFixed(2)}% [${market.samples} samples]`);
  console.log(`treasury ${balances.accountId}: ${balances.hbar.toFixed(3)} HBAR + ${balances.usdc.toFixed(4)} USDC → ${balances.hbarPct.toFixed(1)}% HBAR (target ${cfg.targetHbarPct}%), pool 1 HBAR = ${balances.dexUsdcPerHbar.toFixed(4)} USDC`);

  const lim = limits();
  let decision: Decision = await decide({
    market: { price: market.price, source: market.source, momentumPct: +market.momentumPct.toFixed(3), volatilityPct: +market.volatilityPct.toFixed(3), samples: market.samples, staleOracle: market.staleOracle },
    balances,
    limits: lim,
    recentDecisions: local.recent.slice(-5).map(({ ts, action, amount_hbar, status }) => ({ ts, action, amount_hbar, status })),
  });

  // Demo overrides (logged on HCS as `forced` so nothing is hidden)
  let forced: string | undefined;
  const forceAction = opt("--force-action");
  if (forceAction) {
    decision = { ...decision, action: forceAction as Decision["action"], amount_hbar: Number(opt("--amount") ?? 1), confidence: Math.max(decision.confidence, 0.8) };
    forced = `action=${forceAction}`;
  }
  if (flag("--force-large")) {
    const action = decision.action === "HOLD" ? "SWAP_HBAR_TO_USDC" : decision.action;
    decision = { ...decision, action, amount_hbar: +(lim.maxTradeHbar * 2).toFixed(2) };
    forced = (forced ? forced + "," : "") + "large";
  }
  if (forced) decision = { ...decision, reasoning: `${decision.reasoning} [demo override (${forced}): ${decision.action} ${decision.amount_hbar} HBAR]` };

  console.log(`brain [${decision.brain}]: ${decision.action} ${decision.amount_hbar} HBAR (conf ${decision.confidence})`);
  console.log(`  "${decision.reasoning}"`);

  const g = check(decision, { balances, limits: lim, tradedTodayHbar: local.tradedTodayHbar, lastTradeTs: local.lastTradeTs });
  console.log(`guard: ${g.verdict} (${g.reason})`);

  const entry: AuditEntry = {
    v: 1,
    id,
    ts: new Date().toISOString(),
    status: "NO_ACTION",
    price: +market.price.toFixed(6),
    source: market.source,
    momentum: +market.momentumPct.toFixed(3),
    volatility: +market.volatilityPct.toFixed(3),
    hbarPct: +balances.hbarPct.toFixed(2),
    action: decision.action,
    amount: decision.amount_hbar,
    confidence: decision.confidence,
    brain: decision.brain,
    reasoning: decision.reasoning,
    flags: decision.risk_flags,
    verdict: g.verdict,
    reason: g.reason,
    forced,
  };

  if (g.verdict === "EXECUTE") {
    try {
      const r = await execute(decision.action, decision.amount_hbar, balances.dexUsdcPerHbar, balances.usdc);
      recordTrade(local, decision.amount_hbar);
      Object.assign(entry, { status: "EXECUTED", tx: r.txHash, out: `${r.amountIn}→${r.amountOut}` });
      console.log(`swap EXECUTED ${r.pathLabel}: ${r.amountIn} → ${r.amountOut}\n  ${r.link}`);
    } catch (e) {
      Object.assign(entry, { status: "FAILED", reason: `swap failed: ${(e as Error).message.slice(0, 160)}` });
      console.error("swap FAILED:", (e as Error).message);
    }
  } else if (g.verdict === "HOLD_FOR_APPROVAL") {
    entry.status = "HELD";
    local.pending.push({ id, ts: Date.now(), decision, market: { price: market.price, source: market.source }, reason: g.reason });
    console.log(`⏸  HELD for human approval → run:  npm run approve ${id}`);
  } else if (g.verdict === "REJECT") {
    entry.status = "REJECTED";
  }

  pushRecent(local, { id, ts: Date.now(), action: decision.action, amount_hbar: decision.amount_hbar, status: entry.status, reasoning: decision.reasoning });
  saveLocal(local);

  try {
    const seq = await audit(entry);
    if (seq) console.log(`audit → HCS ${cfg.hcsTopicId} #${seq}  ${topicLink(cfg.hcsTopicId)}`);
  } catch (e) {
    console.error("audit FAILED:", (e as Error).message);
  }
  return entry;
}

const isMain = process.argv[1]?.replace(/\\/g, "/").endsWith("src/loop.ts");
if (isMain) {
  const once = flag("--once") || flag("--force-large") || !!opt("--force-action");
  const run = async () => {
    try {
      await tick();
    } catch (e) {
      console.error("tick error:", (e as Error).message);
    }
  };
  await run();
  if (!once) {
    console.log(`\nlooping every ${cfg.loopMinutes} min (Ctrl+C to stop)`);
    setInterval(run, cfg.loopMinutes * 60_000);
  } else process.exit(0);
}
