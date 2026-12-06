import type { Decision } from "./brain.js";
import type { Balances } from "./state.js";

export type Verdict = "EXECUTE" | "HOLD_FOR_APPROVAL" | "REJECT" | "NO_ACTION";
export type GuardInput = {
  balances: Balances;
  limits: { maxTradeHbar: number; dailyCapHbar: number; cooldownMin: number; gasReserveHbar: number; minConfidence: number };
  tradedTodayHbar: number;
  lastTradeTs: number;
  now?: number;
  approved?: boolean; // a human already approved this decision (approve.ts)
};

/** Pure policy function. The LLM decides; this code decides whether the decision may run. */
export function check(d: Pick<Decision, "action" | "amount_hbar" | "confidence">, g: GuardInput): { verdict: Verdict; reason: string } {
  const now = g.now ?? Date.now();
  const { limits: l, balances: b } = g;
  if (d.action === "HOLD" || d.amount_hbar <= 0) return { verdict: "NO_ACTION", reason: "agent chose HOLD" };

  if (d.action === "SWAP_HBAR_TO_USDC") {
    const spendable = b.hbar - l.gasReserveHbar;
    if (d.amount_hbar > spendable) return { verdict: "REJECT", reason: `amount ${d.amount_hbar} HBAR exceeds spendable balance ${spendable.toFixed(2)} (keeping ${l.gasReserveHbar} HBAR gas reserve)` };
  } else {
    if (!b.usdcAssociated) return { verdict: "REJECT", reason: "USDC not associated with the treasury account" };
    const needUsdc = d.amount_hbar * b.dexUsdcPerHbar;
    if (needUsdc > b.usdc) return { verdict: "REJECT", reason: `needs ${needUsdc.toFixed(4)} USDC but only ${b.usdc.toFixed(4)} available` };
    if (b.hbar < l.gasReserveHbar) return { verdict: "REJECT", reason: `HBAR below ${l.gasReserveHbar} gas reserve` };
  }
  if (g.tradedTodayHbar + d.amount_hbar > l.dailyCapHbar)
    return { verdict: "REJECT", reason: `daily cap: ${g.tradedTodayHbar.toFixed(2)} + ${d.amount_hbar} > ${l.dailyCapHbar} HBAR` };
  // A human approval may override the per-trade limit, confidence floor and cooldown, never balance/gas reserve/daily cap.
  if (g.approved) return { verdict: "EXECUTE", reason: "approved by human" };
  if (d.amount_hbar > l.maxTradeHbar) return { verdict: "HOLD_FOR_APPROVAL", reason: `amount ${d.amount_hbar} HBAR > auto-execute limit ${l.maxTradeHbar}` };
  if (d.confidence < l.minConfidence) return { verdict: "HOLD_FOR_APPROVAL", reason: `confidence ${d.confidence} < ${l.minConfidence}` };
  const cooldownLeft = g.lastTradeTs + l.cooldownMin * 60_000 - now;
  if (cooldownLeft > 0) return { verdict: "REJECT", reason: `cooldown active (${Math.ceil(cooldownLeft / 1000)}s left)` };
  return { verdict: "EXECUTE", reason: "within all limits" };
}
