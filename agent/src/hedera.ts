import { createPublicClient, createWalletClient, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { hederaTestnet } from "viem/chains";
import { AccountId, Client, PrivateKey } from "@hashgraph/sdk";
import { cfg, HEDERA, requireKey } from "./config.js";

export async function retry<T>(fn: () => Promise<T>, tries = 2, waitMs = 1500): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      if (i < tries - 1) await new Promise((r) => setTimeout(r, waitMs));
    }
  }
  throw last;
}

export const publicClient = createPublicClient({ chain: hederaTestnet, transport: http(HEDERA.rpc, { retryCount: 2 }) });

export function evmAccount() {
  return privateKeyToAccount(requireKey());
}

export function walletClient() {
  return createWalletClient({ chain: hederaTestnet, transport: http(HEDERA.rpc, { retryCount: 1 }), account: evmAccount() });
}

export async function mirror<T = any>(p: string): Promise<T> {
  return retry(async () => {
    const r = await fetch(`${HEDERA.mirror}${p}`);
    if (!r.ok) throw new Error(`mirror ${p} -> ${r.status}`);
    return (await r.json()) as T;
  });
}

/** Resolve 0.0.x account id (from .env, or from the EVM address via the mirror node). */
let cachedId = "";
export async function accountId(): Promise<string> {
  if (cachedId) return cachedId;
  if (cfg.hederaAccountId) return (cachedId = cfg.hederaAccountId);
  const evm = evmAccount().address;
  const a = await mirror<{ account: string }>(`/accounts/${evm}`);
  return (cachedId = a.account);
}

let sdk: Client | undefined;
export async function sdkClient(): Promise<Client> {
  if (sdk) return sdk;
  const id = await accountId();
  sdk = Client.forTestnet().setOperator(AccountId.fromString(id), PrivateKey.fromStringECDSA(requireKey().slice(2)));
  return sdk;
}

export const txLink = (hash: string) => `${HEDERA.hashscan}/transaction/${hash}`;
export const topicLink = (id: string) => `${HEDERA.hashscan}/topic/${id}`;
export const accountLink = (id: string) => `${HEDERA.hashscan}/account/${id}`;
