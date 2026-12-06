// Generates a fresh ECDSA (secp256k1) key for a NEW testnet treasury account and appends it to ../.env.
// Fund it at https://portal.hedera.com/faucet by pasting the EVM address: Hedera auto-creates the account.
import fs from "node:fs";
import path from "node:path";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { REPO_DIR } from "../src/config.js";

const envPath = path.join(REPO_DIR, ".env");
const existing = fs.existsSync(envPath) ? fs.readFileSync(envPath, "utf8") : "";
if (/^HEDERA_PRIVATE_KEY=0x[0-9a-fA-F]{64}/m.test(existing)) {
  console.log("HEDERA_PRIVATE_KEY already set in .env; not overwriting.");
  process.exit(0);
}
const pk = generatePrivateKey();
const addr = privateKeyToAccount(pk).address;
const base = existing || fs.readFileSync(path.join(REPO_DIR, ".env.example"), "utf8");
const next = base
  .replace(/^HEDERA_PRIVATE_KEY=.*$/m, `HEDERA_PRIVATE_KEY=${pk}`)
  .replace(/^HEDERA_EVM_ADDRESS=.*$/m, `HEDERA_EVM_ADDRESS=${addr}`);
fs.writeFileSync(envPath, next);
console.log(`New testnet key written to .env (never commit it).\nEVM address: ${addr}\n\nNext: open https://portal.hedera.com/faucet , paste ${addr}, receive testnet HBAR.\nThen run: npm run doctor   (it looks up your 0.0.x account id automatically)`);
