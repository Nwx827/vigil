// Prints (and with --write, sets) Vigil's ENS text records on Sepolia.
// Records are derived from .env so nothing is hand-typed. Writing needs SEPOLIA_PRIVATE_KEY (the ENS name's owner/manager);
// if unset, the Hedera ECDSA key is used (works when you registered the ENS name with that same key in MetaMask).
import { createPublicClient, createWalletClient, encodeFunctionData, http, namehash, parseAbi } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { normalize } from "viem/ens";
import { cfg, ensip25Key } from "../src/config.js";
import { accountId, evmAccount } from "../src/hedera.js";

if (!cfg.ensName) throw new Error("ENS_NAME missing in .env");
const name = normalize(cfg.ensName);
const hederaAccount = await accountId();
const evm = evmAccount().address;
const web = cfg.webUrl ? `${cfg.webUrl}/?name=${name}` : "";

const context = {
  name: "Vigil",
  does: "guarded HBAR/USDC treasury rebalancer on Hedera (Claude decides, guardrails gate, HCS logs)",
  chain: "hedera-testnet",
  limits: { maxTradeHbar: cfg.maxTradeHbar, dailyCapHbar: cfg.dailyCapHbar, cooldownMin: cfg.cooldownMin, targetHbarPct: cfg.targetHbarPct },
  hederaAccount,
  hederaEvm: evm,
  hcsTopic: cfg.hcsTopicId || undefined,
  erc8004: cfg.agentId ? { agentId: Number(cfg.agentId), registry: "eip155:296:0x8004A818BFB912233c491871b3d84c89A494BD9e" } : undefined,
};

const records: [string, string][] = [["agent-context", JSON.stringify(context)], ["hedera-account", hederaAccount], ["hedera-evm", evm]];
if (cfg.hcsTopicId) records.push(["hedera-hcs-topic", cfg.hcsTopicId]);
if (web) records.push(["agent-endpoint[web]", web], ["url", web]);
if (cfg.agentId) records.push([ensip25Key(cfg.agentId), "1"]);
records.push(["description", "Vigil: a guarded DeFi treasury agent on Hedera. Every decision is public on HCS."]);

console.log(`ENS text records for ${name}:\n`);
for (const [k, v] of records) console.log(`${k}\n    ${v}\n`);
const missing = [!cfg.hcsTopicId && "HCS_TOPIC_ID", !cfg.agentId && "AGENT_ID", !cfg.webUrl && "WEB_URL"].filter(Boolean);
if (missing.length) console.log(`(not yet included because .env lacks: ${missing.join(", ")})\n`);

if (!process.argv.includes("--write")) {
  console.log("Paste these in https://sepolia.app.ens.domains -> your name -> Records -> Edit, or run `npm run ens:records -- --write`.");
  process.exit(0);
}

const key = cfg.sepoliaKey ?? cfg.hederaKey!;
const account = privateKeyToAccount(key);
const pc = createPublicClient({ chain: sepolia, transport: http(cfg.sepoliaRpc) });
const wc = createWalletClient({ chain: sepolia, transport: http(cfg.sepoliaRpc), account });
const resolver = await pc.getEnsResolver({ name });
console.log(`resolver ${resolver}, signer ${account.address}`);
const abi = parseAbi(["function setText(bytes32 node, string key, string value)", "function multicall(bytes[] data) returns (bytes[] results)"]);
const node = namehash(name);
const calls = records.map(([k, v]) => encodeFunctionData({ abi, functionName: "setText", args: [node, k, v] }));
try {
  const hash = await wc.writeContract({ address: resolver, abi, functionName: "multicall", args: [calls] });
  await pc.waitForTransactionReceipt({ hash });
  console.log(`all records set in one tx: https://sepolia.etherscan.io/tx/${hash}`);
} catch (e) {
  console.warn("multicall failed, setting one by one:", (e as Error).message.split("\n")[0]);
  for (const [k, v] of records) {
    const hash = await wc.writeContract({ address: resolver, abi, functionName: "setText", args: [node, k, v] });
    await pc.waitForTransactionReceipt({ hash });
    console.log(`set ${k}: https://sepolia.etherscan.io/tx/${hash}`);
  }
}
const verify = await pc.getEnsText({ name, key: "hedera-account" });
console.log(`verify: getEnsText(${name}, hedera-account) = ${verify}`);
process.exit(0);
