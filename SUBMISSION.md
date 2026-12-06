# ETHGlobal submission: copy-paste

**Project name:** Vigil

**Short description (one line):**
A named, guarded AI treasury agent on Hedera. It trades on SaucerSwap, logs every decision to HCS, and is discovered and verified through its ENS name.

**Description:**
Vigil is an AI DeFi treasury agent on Hedera testnet.

- **It decides.** Every tick it reads the live HBAR/USD price from the Chainlink oracle on Hedera, computes momentum and volatility, and asks an LLM for a structured, schema-validated decision: rebalance HBAR↔USDC toward a target allocation, or hold.
- **Guardrails gate.** The LLM only decides. Deterministic code then checks the guardrails:
  - Small trades execute automatically on SaucerSwap.
  - Large or low-confidence trades are held until a human approves.
  - A daily cap, a cooldown and a gas reserve always apply.
- **It is auditable.** Every decision is written to an HCS topic that only the agent's key can write to: inputs, reasoning, verdict and swap tx.
- **It is discoverable.** Its identity is the ENS name vigilagent.eth on Sepolia. Its text records publish:
  - the agent's limits (ENSIP-26 agent-context)
  - its Hedera account and HCS log
  - an ENSIP-25 link to its ERC-8004 registration (agent #621) on Hedera testnet
- **The dashboard takes only an ENS name.** It resolves everything else from ENS, verifies on Hedera that the agent's address owns registry entry #621, and streams the decision trail from the mirror node.

**How it's made:**
- TypeScript / Node agent:
  - @hashgraph/sdk for HCS and HTS
  - viem for SaucerSwap V1 router swaps over Hashio, the Chainlink read and the ERC-8004 `register`
  - Zod-validated structured LLM output: Claude via the Anthropic SDK, or Gemini via the free tier; a rule-based fallback keeps the loop alive
- Static dashboard: viem `getEnsText` on Sepolia plus the Hedera mirror node REST API, including `contracts/call` for `ownerOf`.
- No hard-coded accounts: everything is discovered from ENS.

**Prize tracks:** Hedera, "Smartest DeFi Agent" (DeFi action plus live oracle data, guardrails with human approval, HCS audit trail, ERC-8004 identity); ENS, "Best Integration of AI Agents with ENSv2".

**Links:**
- GitHub: `https://github.com/<you>/vigil` *(push first)*
- Live demo: `https://<your-vercel>.vercel.app/?name=vigilagent.eth`
- Video: `demo/vigil-demo.mp4` (upload to YouTube or Drive and paste the link)
- ENS name: `vigilagent.eth` (Sepolia)
- HCS log: https://hashscan.io/testnet/topic/0.0.11764758
- ERC-8004 registration: https://hashscan.io/testnet/transaction/0x2b80316426bde466999e585e602af0ba254f9feaf82284f2629a503d12d85773
- Treasury: https://hashscan.io/testnet/account/0.0.11764514
