import { config as loadEnv } from "dotenv";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
export const AGENT_DIR = path.resolve(here, "..");
export const REPO_DIR = path.resolve(AGENT_DIR, "..");
export const DATA_DIR = path.join(AGENT_DIR, "data");

// .env may live at repo root (preferred) or in agent/
loadEnv({ path: path.join(REPO_DIR, ".env"), quiet: true });
loadEnv({ path: path.join(AGENT_DIR, ".env"), quiet: true });

const num = (k: string, d: number) => {
  const v = process.env[k];
  return v === undefined || v === "" ? d : Number(v);
};

function normKey(k?: string): `0x${string}` | undefined {
  if (!k) return undefined;
  let s = k.trim();
  // accept DER-encoded ECDSA (302e0201...0420<32 bytes>...) by taking the raw 32 bytes after the 0420 marker
  if (/^(0x)?3030020100300706052b8104000a04220420/i.test(s)) s = s.replace(/^0x/, "").slice(-64);
  if (!s.startsWith("0x")) s = "0x" + s;
  return s as `0x${string}`;
}

export const cfg = {
  hederaAccountId: process.env.HEDERA_ACCOUNT_ID?.trim() || "",
  hederaKey: normKey(process.env.HEDERA_PRIVATE_KEY),
  hederaEvm: (process.env.HEDERA_EVM_ADDRESS?.trim() || "") as `0x${string}` | "",
  hcsTopicId: process.env.HCS_TOPIC_ID?.trim() || "",
  agentId: process.env.AGENT_ID?.trim() || "",
  ensName: process.env.ENS_NAME?.trim() || "",
  sepoliaRpc: process.env.SEPOLIA_RPC_URL?.trim() || "https://ethereum-sepolia-rpc.publicnode.com",
  sepoliaKey: normKey(process.env.SEPOLIA_PRIVATE_KEY),
  webUrl: (process.env.WEB_URL?.trim() || "").replace(/\/$/, ""),
  hasClaude: !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_PROFILE),
  model: process.env.CLAUDE_MODEL?.trim() || "claude-opus-5-5",
  geminiKey: process.env.GEMINI_API_KEY?.trim() || "",
  geminiModel: process.env.GEMINI_MODEL?.trim() || "",

  maxTradeHbar: num("MAX_TRADE_HBAR", 5),
  dailyCapHbar: num("DAILY_CAP_HBAR", 20),
  cooldownMin: num("COOLDOWN_MIN", 3),
  targetHbarPct: num("TARGET_HBAR_PCT", 70),
  gasReserveHbar: num("GAS_RESERVE_HBAR", 5),
  minConfidence: num("MIN_CONFIDENCE", 0.5),
  loopMinutes: num("LOOP_MINUTES", 5),
  slippagePct: num("SLIPPAGE_PCT", 3),
};

// Hedera testnet constants (all verified on the mirror node, see README "Deployed addresses")
export const HEDERA = {
  chainId: 296,
  rpc: process.env.HEDERA_RPC_URL?.trim() || "https://testnet.hashio.io/api",
  mirror: "https://testnet.mirrornode.hedera.com/api/v1",
  hashscan: "https://hashscan.io/testnet",
  saucerV1Router: "0x0000000000000000000000000000000000004b40" as const, // 0.0.19264
  whbarToken: "0x0000000000000000000000000000000000003ad2" as const, // 0.0.15058
  usdcToken: "0x0000000000000000000000000000000000001549" as const, // 0.0.5449 (SaucerSwap testnet USDC)
  usdcTokenId: "0.0.5449",
  chainlinkHbarUsd: "0x59bC155EB6c6C415fE43255aF66EcF0523c92B4a" as const,
  erc8004Identity: "0x8004A818BFB912233c491871b3d84c89A494BD9e" as const, // 0.0.7919997
};

// ENSIP-25 key: ERC-7930 interop address of (eip155:296, IdentityRegistry)
export const ERC7930_REGISTRY = "0x00010000020128148004a818bfb912233c491871b3d84c89a494bd9e";
export const ensip25Key = (agentId: string | number) => `agent-registration[${ERC7930_REGISTRY}][${agentId}]`;

export function requireKey(): `0x${string}` {
  if (!cfg.hederaKey) throw new Error("HEDERA_PRIVATE_KEY missing in .env (ECDSA hex). Run `npm run keygen` or copy it from portal.hedera.com");
  return cfg.hederaKey;
}
