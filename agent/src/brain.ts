import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { cfg } from "./config.js";
import type { Market } from "./price.js";
import type { Balances, Recent } from "./state.js";

export const Decision = z.object({
  action: z.enum(["HOLD", "SWAP_HBAR_TO_USDC", "SWAP_USDC_TO_HBAR"]),
  amount_hbar: z.number().describe("Trade size expressed in HBAR terms. 0 for HOLD."),
  confidence: z.number().describe("0..1"),
  reasoning: z.string().describe("1-3 short sentences explaining why. Shown publicly on HCS and the dashboard."),
  risk_flags: z.array(z.string()),
});
export type Decision = z.infer<typeof Decision> & { brain: string };

export type Snapshot = {
  market: Pick<Market, "price" | "source" | "momentumPct" | "volatilityPct" | "samples" | "staleOracle">;
  balances: Balances;
  limits: Record<string, number>;
  recentDecisions: Pick<Recent, "ts" | "action" | "amount_hbar" | "status">[];
};

const SYSTEM = `You are Vigil, a cautious treasury agent managing a small HBAR/USDC treasury on Hedera testnet.
Every tick you receive a JSON market snapshot and must return exactly one decision.

Strategy rules:
1. Rebalance toward the target HBAR allocation (limits.targetHbarPct). balances.hbarPct is the current HBAR share, valued at the SaucerSwap pool price (balances.dexUsdcPerHbar).
2. Rebalance gradually: size each trade at or below limits.maxTradeHbar so the treasury converges over several ticks (less slippage on a thin pool). Size even smaller when volatility is high. Never propose more than needed to close the allocation gap.
3. Rotate into USDC (SWAP_HBAR_TO_USDC) on sharp downward momentum to protect capital, even if that moves away from target.
4. Prefer HOLD when the signal is weak (allocation within ~3 percentage points of target and no strong momentum), or when data looks unreliable (stale oracle, very few samples).
5. amount_hbar is always expressed in HBAR terms, also for USDC->HBAR swaps.
6. You do not execute anything yourself. Deterministic guardrails (per-trade limit, daily cap, cooldown, gas reserve) check your decision afterwards; trades above limits.maxTradeHbar wait for a human. Still, propose what you believe is right and explain why.
7. Reasoning: 1-3 plain sentences that cite the numbers you used. confidence is 0..1.`;

// ---- Gemini (free tier via Google AI Studio key), REST + JSON schema, validated with the same Zod schema ----
const GEMINI_SCHEMA = {
  type: "OBJECT",
  properties: {
    action: { type: "STRING", enum: ["HOLD", "SWAP_HBAR_TO_USDC", "SWAP_USDC_TO_HBAR"] },
    amount_hbar: { type: "NUMBER", description: "Trade size in HBAR terms. 0 for HOLD." },
    confidence: { type: "NUMBER", description: "0..1" },
    reasoning: { type: "STRING", description: "1-3 short sentences citing the numbers used." },
    risk_flags: { type: "ARRAY", items: { type: "STRING" } },
  },
  required: ["action", "amount_hbar", "confidence", "reasoning", "risk_flags"],
  propertyOrdering: ["action", "amount_hbar", "confidence", "reasoning", "risk_flags"],
};

async function gemini(snap: Snapshot): Promise<Decision> {
  const models = [cfg.geminiModel, "gemini-3.5-flash-lite", "gemini-flash-lite-latest", "gemini-3.1-flash-lite"].filter(Boolean);
  let lastErr = "";
  for (const model of models) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": cfg.geminiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM }] },
        contents: [{ role: "user", parts: [{ text: JSON.stringify(snap) }] }],
        generationConfig: { responseMimeType: "application/json", responseSchema: GEMINI_SCHEMA, temperature: 0.2 },
      }),
      signal: AbortSignal.timeout(25_000),
    });
    if (r.status === 404) {
      lastErr = `model ${model} not found`;
      continue;
    }
    if (!r.ok) throw new Error(`gemini ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const j = (await r.json()) as any;
    const text = j.candidates?.[0]?.content?.parts?.map((p: any) => p.text ?? "").join("") ?? "";
    const d = Decision.parse(JSON.parse(text));
    return { ...d, amount_hbar: Math.max(0, d.amount_hbar), confidence: Math.min(1, Math.max(0, d.confidence)), brain: model };
  }
  throw new Error(lastErr || "no gemini model available");
}

export async function decide(snap: Snapshot): Promise<Decision> {
  if (!cfg.hasClaude) {
    if (cfg.geminiKey) {
      try {
        return await gemini(snap);
      } catch (e) {
        console.warn("[brain] Gemini unavailable; using rule-based fallback:", (e as Error).message);
        return { ...ruleBased(snap), brain: "rules (gemini error)" };
      }
    }
    return { ...ruleBased(snap), brain: "rules (no LLM key)" };
  }
  try {
    const client = new Anthropic({ timeout: 90_000 });
    const res = await client.messages.parse({
      model: cfg.model,
      max_tokens: 16000,
      output_config: { format: zodOutputFormat(Decision), effort: "low" },
      system: SYSTEM,
      messages: [{ role: "user", content: JSON.stringify(snap) }],
    });
    if (res.stop_reason === "refusal" || !res.parsed_output) {
      return { ...ruleBased(snap), brain: `rules (claude ${res.stop_reason ?? "unparsed"})` };
    }
    const d = res.parsed_output;
    return { ...d, amount_hbar: Math.max(0, d.amount_hbar), confidence: Math.min(1, Math.max(0, d.confidence)), brain: cfg.model };
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) console.warn("[brain] Claude auth failed; using rule-based fallback");
    else if (e instanceof Anthropic.RateLimitError) console.warn("[brain] Claude rate-limited; using rule-based fallback");
    else if (e instanceof Anthropic.APIError) console.warn(`[brain] Claude API error ${e.status}; using rule-based fallback`);
    else console.warn("[brain] Claude unavailable; using rule-based fallback:", (e as Error).message);
    return { ...ruleBased(snap), brain: "rules (claude error)" };
  }
}

/** Same output shape as Claude, so the demo never dies. */
export function ruleBased(snap: Snapshot): z.infer<typeof Decision> {
  const { market: m, balances: b, limits: l } = snap;
  const gap = b.hbarPct - l.targetHbarPct; // + = too much HBAR
  const totalHbar = b.hbar + b.usdc / (b.dexUsdcPerHbar || 1);
  const volScale = m.volatilityPct > 2 ? 0.5 : 1;
  if (m.momentumPct < -3) {
    const amt = +(Math.min(l.maxTradeHbar, Math.max(1, b.hbar * 0.05)) * volScale).toFixed(2);
    return { action: "SWAP_HBAR_TO_USDC", amount_hbar: amt, confidence: 0.7, reasoning: `Sharp downward momentum (${m.momentumPct.toFixed(2)}%); rotating ${amt} HBAR into USDC to protect capital.`, risk_flags: ["downtrend"] };
  }
  if (Math.abs(gap) < 3) {
    return { action: "HOLD", amount_hbar: 0, confidence: 0.6, reasoning: `Allocation ${b.hbarPct.toFixed(1)}% HBAR is within 3pp of the ${l.targetHbarPct}% target; no trade needed.`, risk_flags: [] };
  }
  const amt = +(Math.min((Math.abs(gap) / 100) * totalHbar, l.maxTradeHbar) * volScale).toFixed(2);
  return gap > 0
    ? { action: "SWAP_HBAR_TO_USDC", amount_hbar: amt, confidence: 0.65, reasoning: `HBAR is ${b.hbarPct.toFixed(1)}% of the treasury vs a ${l.targetHbarPct}% target; selling ${amt} HBAR for USDC to rebalance.`, risk_flags: volScale < 1 ? ["high_volatility"] : [] }
    : { action: "SWAP_USDC_TO_HBAR", amount_hbar: amt, confidence: 0.65, reasoning: `HBAR is only ${b.hbarPct.toFixed(1)}% of the treasury vs a ${l.targetHbarPct}% target; buying ${amt} HBAR with USDC to rebalance.`, risk_flags: volScale < 1 ? ["high_volatility"] : [] };
}
