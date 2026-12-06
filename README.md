# Vigil: a named, guarded DeFi treasury agent on Hedera

**Vigil** is an AI treasury agent that rebalances HBAR ↔ USDC on **SaucerSwap (Hedera testnet)**.

- **Claude decides.** Each tick, the agent reads the live HBAR/USD price from the Chainlink oracle on Hedera, computes momentum and volatility, and asks Claude for a structured decision.
- **Deterministic guardrails gate.**
  - Small trades execute automatically.
  - Large or low-confidence trades are **held for human approval**.
  - A daily cap, a cooldown and a gas reserve always apply.
- **Everything is public.** Every decision is written to an **HCS topic**: inputs, reasoning, guard verdict and swap tx. That makes a tamper-proof audit trail that only the agent's key can write to.
- **The identity is portable and verifiable.** It is an **ENS name on Sepolia** whose text records publish:
  - the agent's limits (ENSIP-26 `agent-context`)
  - its Hedera account and HCS log
  - a two-way verified link to its **ERC-8004 registration on Hedera testnet** (ENSIP-25)
- **The dashboard takes only an ENS name.** It discovers everything else from ENS and streams the decision trail from the Hedera mirror node.

Prize tracks: **Hedera, "Smartest DeFi Agent"** and **ENS, "Best Integration of AI Agents with ENSv2"**.

| | |
|---|---|
| Live dashboard | `https://<your-deployment>.vercel.app/?name=<ens-name>` *(fill in)* |
| ENS name | `<vigil.yourname.eth>` *(fill in)* |
| Treasury account | [`0.0.11764514`](https://hashscan.io/testnet/account/0.0.11764514) (EVM `0xE3C906c29F7dfD420dE3d3e2356031d0Bf4844A3`, ECDSA) |
| HCS decision log | [`0.0.11764758`](https://hashscan.io/testnet/topic/0.0.11764758) (submit key = agent key) |
| ERC-8004 agent | agentId **621** in IdentityRegistry [`0x8004A818…BD9e`](https://hashscan.io/testnet/contract/0x8004A818BFB912233c491871b3d84c89A494BD9e) (0.0.7919997), [registration tx](https://hashscan.io/testnet/transaction/0x2b80316426bde466999e585e602af0ba254f9feaf82284f2629a503d12d85773) |
| First swaps | [5 HBAR→USDC, auto](https://hashscan.io/testnet/transaction/0x1d239f778c1f500047bc51c52db52d66a6948b2722f9f82d3631534def49d568) · [10 HBAR→USDC, held then human-approved](https://hashscan.io/testnet/transaction/0xfc0bae3adab4c5a4f1bdf24a1304ace97737c7286ea7ec4359df674c8d295239) · [USDC→HBAR](https://hashscan.io/testnet/transaction/0x19e41a4f1c7482f29954281c48a5689b095a80fdc90ffb12fd7b763616d34a42) |
| Demo video | *(fill in, ≤ 5 min)* |

---

## Architecture

```
                       ┌──────────────────────── Ethereum Sepolia ────────────────────────┐
                       │  ENS name: vigil.<name>.eth                                      │
                       │   agent-context        JSON: strategy, limits, hedera ids, 8004  │
                       │   agent-endpoint[web]  https://<dashboard>/?name=…               │
                       │   hedera-account / hedera-evm / hedera-hcs-topic                 │
                       │   agent-registration[<ERC-7930 registry>][<agentId>] = 1         │
                       └──────────────────────────────▲───────────────────────────────────┘
                                                      │ viem getEnsText (read only)
┌──────────── agent/ (Node, runs locally) ───────────┐│     ┌──────── web/ (static, Vercel) ────────┐
│ every LOOP_MINUTES:                                ││     │ input: ENS name only                  │
│  1 price.ts  Chainlink HBAR/USD (CoinGecko backup) │└─────│ resolve records → account, topic, 8004│
│  2 state.ts  balances (mirror) + SaucerSwap quote  │      │ verify ownerOf(agentId) == hedera-evm │
│  3 brain.ts  Claude → Zod-validated JSON decision  │      │ stream HCS messages (mirror node)     │
│  4 guard.ts  EXECUTE | HOLD_FOR_APPROVAL | REJECT  │      │ timeline + HashScan links, 10s refresh│
│  5 swap.ts   SaucerSwap V1 router (viem → Hashio)  │      └───────────────────┬───────────────────┘
│  6 audit.ts  HCS TopicMessageSubmit (@hashgraph)   │                          │ REST
│ approve.ts   human executes HELD decisions         │      ┌───────────────────▼───────────────────┐
└───────────────────────┬────────────────────────────┘      │ Hedera Testnet (chain 296)            │
                        └──────────────────────────────────►│ SaucerSwap V1 · HCS topic · ERC-8004  │
                                                            │ Chainlink HBAR/USD feed               │
                                                            └───────────────────────────────────────┘
```

**Design rule:** the LLM only *decides*. It returns structured JSON validated by Zod, and has no swap tool. Deterministic code ([guard.ts](agent/src/guard.ts)) checks the policy, and only then does [swap.ts](agent/src/swap.ts) execute. The guardrail always sits between the decision and the money.

## How the agent makes decisions

**Inputs** (one JSON snapshot per tick, built in [loop.ts](agent/src/loop.ts)):
- **Market**, from [price.ts](agent/src/price.ts):
  - the HBAR/USD price and its source
  - momentum: % change against about an hour ago, from a rolling window of 20 readings
  - volatility: standard deviation of the returns
  - a staleness flag
- **Treasury**, from [state.ts](agent/src/state.ts):
  - HBAR and USDC balances from the mirror node
  - the live SaucerSwap pool quote
  - the current HBAR share of the treasury, valued at the price it can actually trade at
- **Limits:** target allocation, per-trade limit, daily cap, cooldown, gas reserve.
- **Memory:** the last 5 decisions and their outcomes.

**Brain** ([brain.ts](agent/src/brain.ts)) uses `claude-opus-5-5` through the Anthropic TS SDK's `messages.parse` with a Zod output schema `{action, amount_hbar, confidence, reasoning, risk_flags}`, at `effort: "low"`. The strategy rules in the system prompt:
1. Rebalance toward `TARGET_HBAR_PCT`.
2. Size trades smaller when volatility is high.
3. Rotate into USDC on sharp downward momentum (capital protection).
4. Prefer HOLD when the signal is weak or the data is unreliable.
5. Always cite the numbers used in the reasoning.

**Free alternative:** without an Anthropic key, the same prompt and output schema run on Google Gemini (free AI Studio key, `GEMINI_API_KEY`), validated by the same Zod schema.

**Fallback:** if the LLM is unavailable, refuses, or returns unparseable output, a rule-based brain with the same output shape takes over. The `brain` field on HCS records which one decided, so the loop never dies and the source of each decision is visible.

**Guardrail policy** ([guard.ts](agent/src/guard.ts)) is a pure function:

| Condition | Verdict |
|---|---|
| HOLD or amount 0 | `NO_ACTION` |
| amount > balance − gas reserve (5 HBAR), not enough USDC, or USDC not associated | `REJECT` |
| today's volume + amount > `DAILY_CAP_HBAR` | `REJECT` |
| amount > `MAX_TRADE_HBAR`, or confidence < 0.5 | `HOLD_FOR_APPROVAL` (stored in `agent/data/state.json`, id printed) |
| an auto trade inside `COOLDOWN_MIN` of the last trade | `REJECT` |
| otherwise | `EXECUTE` |

A human `npm run approve <id>` overrides only the per-trade limit, the confidence floor and the cooldown. It never overrides the balance, gas reserve or daily cap. Approvals and rejections are logged to HCS as new entries that reference the original decision id.

## Where Hedera is used

| Service | What it does | Code |
|---|---|---|
| **SaucerSwap V1 router** (`0.0.19264`) | The DeFi action: `swapExactETHForTokens` / `swapExactTokensForETH` on the WHBAR/USDC pool, quoted first with `getAmountsOut`, with 3% slippage protection | [swap.ts](agent/src/swap.ts) |
| **HCS** | Authenticated public decision log; the topic's submit key is the agent's key | [audit.ts](agent/src/audit.ts), [setup-hcs.ts](agent/scripts/setup-hcs.ts) |
| **HTS** | USDC `0.0.5449` association | [associate-usdc.ts](agent/scripts/associate-usdc.ts) |
| **ERC-8004 IdentityRegistry on chain 296** | On-chain agent identity (`register(agentURI)`) | [register-8004.ts](agent/scripts/register-8004.ts) |
| **Chainlink HBAR/USD on Hedera** | Live oracle input, with a staleness check | [price.ts](agent/src/price.ts) |
| **Mirror node** | Balances (agent); decision stream and `ownerOf` verification (dashboard) | [state.ts](agent/src/state.ts), [web/index.html](web/index.html) |

## Where ENS is used, and why it matters

ENS is the **only input** the dashboard takes. Without it you cannot find the agent's account, its log or its registry entry.

| Record | Why |
|---|---|
| `agent-context` (ENSIP-26) | Machine-readable profile: what the agent does, its guardrail limits, Hedera ids and ERC-8004 pointer |
| `agent-endpoint[web]` | Where to watch the agent live |
| `hedera-account`, `hedera-evm`, `hedera-hcs-topic` | Cross-chain discovery: the Sepolia name points to the Hedera treasury and its audit log |
| `agent-registration[0x00010000020128148004a818…bd9e][<agentId>] = 1` (ENSIP-25) | The name attests to the ERC-8004 entry (ERC-7930 encoding of chain 296 plus the registry). The dashboard then checks `ownerOf(agentId) == hedera-evm` on Hedera, so the link is **verified both ways** |

The records are generated from `.env` by [ens-records.ts](agent/scripts/ens-records.ts), and resolution happens in [web/index.html](web/index.html).

## Setup

You need Node 20+ and a Hedera testnet **ECDSA** account. A step-by-step guide covering wallets, faucets and ENS is in [SETUP.md](SETUP.md).

```bash
cp .env.example .env                 # fill HEDERA_PRIVATE_KEY, ANTHROPIC_API_KEY, ENS_NAME
cd agent && npm install
npm run doctor                       # checks everything and tells you what to fix
npm run setup:usdc                   # associate USDC 0.0.5449
npm run setup:hcs                    # → HCS_TOPIC_ID into .env
npm run setup:8004                   # → AGENT_ID into .env
npm run ens:records                  # prints records (paste in ENS app) or add -- --write
npm run once                         # one decision tick
npm run agent                        # loop every LOOP_MINUTES
npm run once -- --force-large        # demo: trade 2x the limit → HELD
npm run pending                      # list held decisions
npm run approve <id>                 # human approves → executes → APPROVED on HCS
```

Dashboard: `npm run web` serves `web/` locally. Deploy `web/` to Vercel with `npx vercel deploy web --prod`.

## What is mocked or off-chain

- The agent loop runs locally (Node). Pending approvals and the cooldown state live in `agent/data/state.json`, and every state change is mirrored to HCS.
- Testnet only. The SaucerSwap testnet pool price is not the real market price, so the treasury is valued at the pool quote and signals come from the oracle.
- `--force-large` and `--force-action` are demo overrides. They are recorded as `forced` in the HCS entry and shown on the dashboard.

## Known limitations

- Hashio (the public JSON-RPC) is rate-limited. Calls retry once.
- The Chainlink testnet feed can be stale. Past 1h the agent falls back to CoinGecko, then to the last cached reading, and logs the source.
- Single-agent. Multiple agents and x402 payments are not implemented.
- Human approval is a local CLI (an operator key). An on-chain multisig or schedule service would be the next step.
