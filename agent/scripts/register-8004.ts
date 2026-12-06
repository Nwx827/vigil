// Registers Vigil in the ERC-8004 IdentityRegistry on Hedera testnet (chain 296).
// agentURI = WEB_URL/agent.json if WEB_URL is set, otherwise an inline data: URI (no hosting needed).
// Re-run with --update <agentId> to point an existing registration at a new URI (setAgentURI).
import fs from "node:fs";
import path from "node:path";
import { parseAbi, parseEventLogs } from "viem";
import { cfg, ensip25Key, HEDERA, REPO_DIR } from "../src/config.js";
import { evmAccount, publicClient, txLink, walletClient } from "../src/hedera.js";

const abi = parseAbi([
  "function register(string agentURI) returns (uint256 agentId)",
  "function setAgentURI(uint256 agentId, string newURI)",
  "function ownerOf(uint256 tokenId) view returns (address)",
  "event Registered(uint256 indexed agentId, string agentURI, address indexed owner)",
]);

const registration = {
  type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
  name: "Vigil",
  description: "Guarded DeFi treasury agent on Hedera: Claude decides HBAR/USDC rebalances on SaucerSwap, deterministic guardrails gate execution, every decision is logged to HCS.",
  services: [
    ...(cfg.webUrl ? [{ name: "web", endpoint: `${cfg.webUrl}/?name=${cfg.ensName}` }] : []),
    ...(cfg.ensName ? [{ name: "ENS", endpoint: cfg.ensName }] : []),
    ...(cfg.hcsTopicId ? [{ name: "hcs-audit-log", endpoint: `hedera:testnet:topic:${cfg.hcsTopicId}` }] : []),
  ],
  supportedTrust: ["reputation"],
};
const uri = cfg.webUrl
  ? `${cfg.webUrl}/agent.json`
  : `data:application/json;base64,${Buffer.from(JSON.stringify(registration)).toString("base64")}`;

const wc = walletClient();
const upd = process.argv.indexOf("--update");
if (upd >= 0) {
  const agentId = BigInt(process.argv[upd + 1]);
  const hash = await wc.writeContract({ address: HEDERA.erc8004Identity, abi, functionName: "setAgentURI", args: [agentId, uri], gas: 800_000n });
  await publicClient.waitForTransactionReceipt({ hash });
  console.log(`agentURI updated for #${agentId}: ${uri.slice(0, 80)}\n${txLink(hash)}`);
  process.exit(0);
}

console.log(`Registering ${evmAccount().address} with agentURI ${uri.slice(0, 80)}${uri.length > 80 ? "…" : ""}`);
const hash = await wc.writeContract({ address: HEDERA.erc8004Identity, abi, functionName: "register", args: [uri], gas: 1_500_000n });
const rcpt = await publicClient.waitForTransactionReceipt({ hash });
if (rcpt.status !== "success") throw new Error(`register reverted: ${txLink(hash)}`);
const ev = parseEventLogs({ abi, logs: rcpt.logs, eventName: "Registered" })[0];
const agentId = ev?.args.agentId?.toString() ?? "(check HashScan logs)";
console.log(`\nERC-8004 agent registered on Hedera testnet\n  agentId: ${agentId}\n  tx: ${txLink(hash)}\n  registry: ${HEDERA.hashscan}/contract/${HEDERA.erc8004Identity}`);
console.log(`\nPut this in .env:\nAGENT_ID=${agentId}\n\nENSIP-25 text record to set on ${cfg.ensName || "your ENS name"}:\n  ${ensip25Key(agentId)} = 1`);
// write web/agent.json too so the hosted copy matches
const out = { ...registration, registrations: [{ agentId: Number(agentId), agentRegistry: `eip155:296:${HEDERA.erc8004Identity}` }] };
fs.writeFileSync(path.join(REPO_DIR, "web", "agent.json"), JSON.stringify(out, null, 2));
console.log("web/agent.json updated.");
process.exit(0);
