import fs from "node:fs";
import path from "node:path";
import { parseAbi, parseUnits } from "viem";
import { cfg, DATA_DIR, HEDERA } from "./config.js";
import { accountId, mirror, publicClient, retry } from "./hedera.js";

const routerAbi = parseAbi(["function getAmountsOut(uint256 amountIn, address[] path) view returns (uint256[] amounts)"]);

export type Balances = {
  accountId: string;
  hbar: number;
  usdc: number;
  usdcAssociated: boolean;
  dexUsdcPerHbar: number; // SaucerSwap V1 pool quote for 1 HBAR
  hbarPct: number; // HBAR share of treasury value (valued at the DEX price you can actually trade at)
};

export async function dexQuoteUsdcPerHbar(): Promise<number> {
  const amounts = await retry(() =>
    publicClient.readContract({
      address: HEDERA.saucerV1Router,
      abi: routerAbi,
      functionName: "getAmountsOut",
      args: [parseUnits("1", 8), [HEDERA.whbarToken, HEDERA.usdcToken]],
    }),
  );
  return Number(amounts[1]) / 1e6;
}

export async function readBalances(): Promise<Balances> {
  const id = await accountId();
  const [acct, toks, dex] = await Promise.all([
    mirror<any>(`/accounts/${id}`),
    mirror<any>(`/accounts/${id}/tokens?token.id=${HEDERA.usdcTokenId}`),
    dexQuoteUsdcPerHbar(),
  ]);
  const hbar = Number(acct.balance.balance) / 1e8;
  const rel = (toks.tokens ?? [])[0];
  const usdc = rel ? Number(rel.balance) / 1e6 : 0;
  const hbarValue = hbar * dex;
  const total = hbarValue + usdc;
  return { accountId: id, hbar, usdc, usdcAssociated: !!rel, dexUsdcPerHbar: dex, hbarPct: total > 0 ? (hbarValue / total) * 100 : 100 };
}

// ---- local agent state (cooldown, daily cap, recent decisions, pending approvals) ----
export type Recent = { id: string; ts: number; action: string; amount_hbar: number; status: string; reasoning: string };
export type Pending = { id: string; ts: number; decision: any; market: any; reason: string };
type Local = { lastTradeTs: number; day: string; tradedTodayHbar: number; recent: Recent[]; pending: Pending[] };

const FILE = path.join(DATA_DIR, "state.json");
const today = () => new Date().toISOString().slice(0, 10);

export function loadLocal(): Local {
  let s: Local;
  try {
    s = JSON.parse(fs.readFileSync(FILE, "utf8"));
  } catch {
    s = { lastTradeTs: 0, day: today(), tradedTodayHbar: 0, recent: [], pending: [] };
  }
  if (s.day !== today()) {
    s.day = today();
    s.tradedTodayHbar = 0;
  }
  return s;
}

export function saveLocal(s: Local) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(s, null, 1));
}

export function recordTrade(s: Local, amountHbar: number) {
  s.lastTradeTs = Date.now();
  s.tradedTodayHbar += amountHbar;
}

export function pushRecent(s: Local, r: Recent) {
  s.recent = [...s.recent, r].slice(-10);
}

export const limits = () => ({
  maxTradeHbar: cfg.maxTradeHbar,
  dailyCapHbar: cfg.dailyCapHbar,
  cooldownMin: cfg.cooldownMin,
  targetHbarPct: cfg.targetHbarPct,
  gasReserveHbar: cfg.gasReserveHbar,
  minConfidence: cfg.minConfidence,
});
