import { cfg } from "./config.js";
import { limits, loadLocal, pushRecent, readBalances, recordTrade, saveLocal } from "./state.js";
import { check } from "./guard.js";
import { execute } from "./swap.js";
import { audit } from "./audit.js";
import { topicLink } from "./hedera.js";

const args = process.argv.slice(2);
const local = loadLocal();

if (args.includes("--list") || args.length === 0) {
  if (!local.pending.length) console.log("No decisions awaiting approval.");
  for (const p of local.pending)
    console.log(`${p.id}  ${new Date(p.ts).toISOString()}  ${p.decision.action} ${p.decision.amount_hbar} HBAR  — ${p.reason}\n   "${p.decision.reasoning}"`);
  if (local.pending.length) console.log("\nApprove with: npm run approve <id>    Reject with: npm run approve <id> --reject");
  process.exit(0);
}

const id = args[0];
const p = local.pending.find((x) => x.id === id);
if (!p) {
  console.error(`No pending decision ${id}. Use: npm run pending`);
  process.exit(1);
}

if (args.includes("--reject")) {
  local.pending = local.pending.filter((x) => x.id !== id);
  saveLocal(local);
  await audit({ v: 1, id: `${id}-r`, ref: id, ts: new Date().toISOString(), status: "REJECTED", action: p.decision.action, amount: p.decision.amount_hbar, reason: "rejected by human" });
  console.log(`Rejected ${id} and logged it to HCS.`);
  process.exit(0);
}

const balances = await readBalances();
const g = check(p.decision, { balances, limits: limits(), tradedTodayHbar: local.tradedTodayHbar, lastTradeTs: local.lastTradeTs, approved: true });
if (g.verdict !== "EXECUTE") {
  console.error(`Guard still blocks this even with approval: ${g.reason}`);
  process.exit(1);
}

console.log(`Executing approved decision ${id}: ${p.decision.action} ${p.decision.amount_hbar} HBAR`);
const r = await execute(p.decision.action, p.decision.amount_hbar, balances.dexUsdcPerHbar, balances.usdc);
recordTrade(local, p.decision.amount_hbar);
local.pending = local.pending.filter((x) => x.id !== id);
pushRecent(local, { id: `${id}-a`, ts: Date.now(), action: p.decision.action, amount_hbar: p.decision.amount_hbar, status: "APPROVED", reasoning: p.decision.reasoning });
saveLocal(local);
console.log(`swap EXECUTED ${r.pathLabel}: ${r.amountIn} → ${r.amountOut}\n  ${r.link}`);

const seq = await audit({
  v: 1,
  id: `${id}-a`,
  ref: id,
  ts: new Date().toISOString(),
  status: "APPROVED",
  action: p.decision.action,
  amount: p.decision.amount_hbar,
  price: p.market?.price,
  source: p.market?.source,
  reasoning: p.decision.reasoning,
  verdict: "EXECUTE",
  reason: "approved by human operator",
  tx: r.txHash,
  out: `${r.amountIn}→${r.amountOut}`,
});
if (seq) console.log(`audit → HCS ${cfg.hcsTopicId} #${seq}  ${topicLink(cfg.hcsTopicId)}`);
process.exit(0);
