// One-shot end-to-end readiness check. Run: npm run doctor
import { createPublicClient, http } from "viem";
import { sepolia } from "viem/chains";
import { normalize } from "viem/ens";
import { cfg, ensip25Key, HEDERA } from "../src/config.js";
import { accountId, evmAccount, mirror } from "../src/hedera.js";
import { readMarket } from "../src/price.js";
import { readBalances } from "../src/state.js";

let fails = 0;
const ok = (m: string) => console.log(`  OK   ${m}`);
const warn = (m: string) => console.log(`  WARN ${m}`);
function fail(m: string, fix: string) {
  fails++;
  console.log(`  FAIL ${m}\n       -> ${fix}`);
}

console.log("Vigil doctor\n\n[Hedera]");
if (!cfg.hederaKey) {
  fail("HEDERA_PRIVATE_KEY not set", "copy the HEX ECDSA private key from portal.hedera.com into .env, or run `npm run keygen`");
} else {
  const evm = evmAccount().address;
  ok(`key loaded, EVM address ${evm}`);
  if (cfg.hederaEvm && cfg.hederaEvm.toLowerCase() !== evm.toLowerCase()) warn(`HEDERA_EVM_ADDRESS in .env (${cfg.hederaEvm}) differs from the key's address; the key's address is what signs.`);
  try {
    const id = await accountId();
    ok(`account ${id}  ${HEDERA.hashscan}/account/${id}`);
    const acct = await mirror<any>(`/accounts/${id}`);
    if (acct.key?._type && acct.key._type !== "ECDSA_SECP256K1") fail(`account key type is ${acct.key._type}`, "create an ECDSA account; ED25519 cannot sign EVM transactions");
    const b = await readBalances();
    if (b.hbar >= 20) ok(`${b.hbar.toFixed(2)} HBAR, ${b.usdc.toFixed(4)} USDC (${b.hbarPct.toFixed(1)}% HBAR)`);
    else fail(`only ${b.hbar.toFixed(2)} HBAR`, "top up at https://portal.hedera.com/faucet");
    if (b.usdcAssociated) ok(`USDC ${HEDERA.usdcTokenId} associated`);
    else fail(`USDC ${HEDERA.usdcTokenId} NOT associated`, "run `npm run setup:usdc`");
    ok(`SaucerSwap V1 pool quote: 1 HBAR = ${b.dexUsdcPerHbar.toFixed(4)} USDC`);
  } catch (e) {
    fail(`account lookup failed: ${(e as Error).message}`, "fund the EVM address at portal.hedera.com/faucet (creates the account), or set HEDERA_ACCOUNT_ID");
  }
}
try {
  const m = await readMarket();
  ok(`price $${m.price} from ${m.source}${m.staleOracle ? " (chainlink stale, fell back)" : ""}`);
} catch (e) {
  fail(`price read failed: ${(e as Error).message}`, "check internet / Hashio");
}
if (cfg.hcsTopicId) {
  try {
    const t = await mirror<any>(`/topics/${cfg.hcsTopicId}`);
    ok(`HCS topic ${cfg.hcsTopicId} (${t.memo})  ${HEDERA.hashscan}/topic/${cfg.hcsTopicId}`);
  } catch {
    fail(`HCS topic ${cfg.hcsTopicId} not found on mirror node`, "run `npm run setup:hcs` and copy the id into .env");
  }
} else fail("HCS_TOPIC_ID not set", "run `npm run setup:hcs`");
if (cfg.agentId) ok(`ERC-8004 AGENT_ID ${cfg.agentId}`);
else fail("ERC-8004 AGENT_ID not set", "run `npm run setup:8004`");

console.log("\n[Brain]");
if (cfg.hasClaude) ok(`Claude credentials present, model ${cfg.model}`);
else if (cfg.geminiKey) ok(`Gemini key present (free tier), model ${cfg.geminiModel || "gemini-3.5-flash-lite"}`);
else warn("no ANTHROPIC_API_KEY or GEMINI_API_KEY: the agent uses its rule-based fallback brain");

console.log("\n[ENS / Sepolia]");
if (!cfg.ensName) fail("ENS_NAME not set", "register a name on https://sepolia.app.ens.domains and put it in .env");
else {
  try {
    const pc = createPublicClient({ chain: sepolia, transport: http(cfg.sepoliaRpc) });
    const name = normalize(cfg.ensName);
    const resolver = await pc.getEnsResolver({ name }).catch(() => null);
    if (resolver) ok(`${name} resolver ${resolver}`);
    else fail(`${name} has no resolver`, "set a resolver in the ENS app (or `ens resolver set`)");
    const keys = ["agent-context", "hedera-account", "hedera-hcs-topic", "agent-endpoint[web]"];
    if (cfg.agentId) keys.push(ensip25Key(cfg.agentId));
    for (const key of keys) {
      const v = await pc.getEnsText({ name, key }).catch(() => null);
      if (v) ok(`${key} = ${v.length > 70 ? v.slice(0, 70) + "..." : v}`);
      else fail(`${key} not set`, "run `npm run ens:records` and paste them in the ENS app (or add --write)");
    }
  } catch (e) {
    fail(`ENS lookup failed: ${(e as Error).message.split("\n")[0]}`, "check SEPOLIA_RPC_URL and the name");
  }
}
console.log(fails ? `\n${fails} item(s) to fix.` : "\nAll green. Run: npm run once");
process.exit(0);
