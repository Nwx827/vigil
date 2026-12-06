# Vigil setup and end-to-end test (about 25 min)

**How wallets work in this project:**
- **The agent has its own key.** It signs Hedera transactions itself (swaps, HCS, ERC-8004) with `HEDERA_PRIVATE_KEY` from `.env`. No wallet popup is needed, because an autonomous agent cannot click "Confirm".
- **MetaMask is only needed once**, to register the ENS name on Sepolia.
- **The dashboard is read-only.** No wallet connection is needed: anyone can verify the agent from its ENS name.

**Tip:** use the **same ECDSA key** for both. Import the Hedera key into MetaMask, and the ENS name is then owned by the agent's own address. `npm run ens:records -- --write` can then set the records without clicking.

Testnet keys only. Never put a key with real funds in `.env`.

---

## 1. Hedera testnet account (5 min)

**Option A, the portal (recommended):**
1. Go to https://portal.hedera.com, sign in, choose **Testnet**, and create an account with key type **ECDSA**. ED25519 accounts cannot sign EVM transactions.
2. Copy the **HEX-encoded private key** (`0x…`), the **Account ID** (`0.0.x`) and the **EVM address**.

**Option B, a generated key:**
1. Run this from `vigil/agent`:
   ```powershell
   npm run keygen
   ```
   It writes a new key into `.env` and prints its EVM address.
2. Go to https://portal.hedera.com/faucet, paste that **EVM address**, and request HBAR. Hedera auto-creates the account. The account id is looked up automatically.

You need at least **50 testnet HBAR**: each swap costs about 1–2 HBAR in gas and trades up to 10 HBAR.

## 2. Fill in `.env` (2 min)

```powershell
cd "C:\Users\Wan Xin\Desktop\agentic agents\vigil"
Copy-Item .env.example .env
notepad .env
```

| Variable | Value |
|---|---|
| `HEDERA_PRIVATE_KEY` | `0x…` (required) |
| `HEDERA_ACCOUNT_ID` | `0.0.x` (optional) |
| `ANTHROPIC_API_KEY` | From https://console.anthropic.com. Or run `ant auth login` and leave it empty. Without it, the agent uses its rule-based brain. |
| `ENS_NAME` | Fill in after step 4 |

## 3. Install and check (2 min)

```powershell
cd "C:\Users\Wan Xin\Desktop\agentic agents\vigil\agent"
npm install
npm run doctor
```

`doctor` prints OK, WARN or FAIL for every piece, with the exact fix.

## 4. ENS name on Sepolia (10 min, start early)

1. **MetaMask:** use *Add account → Import account* and paste the same Hedera hex private key. Switch the network to **Sepolia**.
2. Get Sepolia ETH from any faucet, for example https://cloud.google.com/application/web3/faucet/ethereum/sepolia.
3. Open https://sepolia.app.ens.domains and connect MetaMask.
4. Search a name of 5+ characters and register it.
   - The fee is paid in test USDC. The app shows how to mint it.
   - Registration is commit, wait 60s, then confirm.
5. Optional: create the subname `vigil.<name>.eth`. If there is no subname UI, use the parent name.
6. Put the name in `.env` as `ENS_NAME=…`.

## 5. Put the agent on Hedera (3 min)

```powershell
npm run setup:usdc
```

```powershell
npm run setup:hcs
```

Copy the printed `HCS_TOPIC_ID=0.0.x` into `.env`, then:

```powershell
npm run setup:8004
```

Copy the printed `AGENT_ID=N` into `.env`.

## 6. Deploy the dashboard (3 min)

```powershell
cd "C:\Users\Wan Xin\Desktop\agentic agents\vigil"
npx vercel deploy web --prod
```

Log in when asked, then put the URL in `.env` as `WEB_URL=https://….vercel.app`.

To test locally instead, run `npm run web` and open `http://localhost:5173/?name=<your-ens-name>`.

## 7. Publish the ENS records (2 min)

```powershell
cd agent
npm run ens:records
```

Then either:
- paste each printed key and value into the ENS app (your name → **Records** → **Edit**), or
- if MetaMask owns the name with the same key, run:
  ```powershell
  npm run ens:records -- --write
  ```

Run `npm run doctor` again. It should be all OK.

## 8. End-to-end test, which is also the demo script

```powershell
npm run once
```

The agent:
1. reads the price
2. Claude explains its decision
3. a small swap executes on SaucerSwap
4. the entry is logged to HCS

Click the printed HashScan links.

```powershell
npm run once -- --force-large
```

The trade is twice the limit, so the guard returns **HELD**. The dashboard shows "awaiting approval".

```powershell
npm run approve <id>
```

The human approves, the swap executes, and an **APPROVED** entry is written to HCS.

Open `https://<dashboard>/?name=<ens-name>` in an incognito window. The profile, the "✓ verified both ways" ERC-8004 badge, balances and the full decision trail all load from ENS alone.

To force a guaranteed swap regardless of what Claude decides (for the video), run:

```powershell
npm run once -- --force-action SWAP_HBAR_TO_USDC --amount 2
```

The override is logged on HCS as `forced`.

## 9. Push to GitHub (public repo)

```powershell
cd "C:\Users\Wan Xin\Desktop\agentic agents\vigil"
git remote add origin https://github.com/<you>/vigil.git
git push -u origin main
```

`.env` is gitignored. Check with `git status` before pushing.
