import { parseAbi, parseEther, parseUnits, type Hex } from "viem";
import { cfg, HEDERA } from "./config.js";
import { evmAccount, publicClient, retry, txLink, walletClient } from "./hedera.js";

// SaucerSwap V1 router = Uniswap-V2 style (HBAR is "ETH", WHBAR is the wrapped token)
const routerAbi = parseAbi([
  "function getAmountsOut(uint256 amountIn, address[] path) view returns (uint256[] amounts)",
  "function swapExactETHForTokens(uint256 amountOutMin, address[] path, address to, uint256 deadline) payable returns (uint256[] amounts)",
  "function swapExactTokensForETH(uint256 amountIn, uint256 amountOutMin, address[] path, address to, uint256 deadline) returns (uint256[] amounts)",
]);
const erc20Abi = parseAbi([
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
]);

export type SwapResult = { txHash: Hex; link: string; amountIn: string; amountOut: string; pathLabel: string };

async function gasFor(req: Parameters<typeof publicClient.estimateContractGas>[0], fallback: bigint): Promise<bigint> {
  try {
    const g = await publicClient.estimateContractGas(req);
    return (g * 13n) / 10n;
  } catch {
    return fallback;
  }
}

async function send(req: any, fallbackGas: bigint): Promise<Hex> {
  const wc = walletClient();
  const gas = await gasFor({ ...req, account: wc.account }, fallbackGas);
  const hash = await wc.writeContract({ ...req, gas });
  const rcpt = await retry(() => publicClient.waitForTransactionReceipt({ hash, timeout: 60_000 }), 2);
  if (rcpt.status !== "success") throw new Error(`tx reverted: ${txLink(hash)}`);
  return hash;
}

const minOut = (q: bigint) => (q * BigInt(Math.round((100 - cfg.slippagePct) * 100))) / 10000n;
const deadline = () => BigInt(Math.floor(Date.now() / 1000) + 600);

/** HBAR -> USDC. amountHbar in whole HBAR. */
export async function swapHbarToUsdc(amountHbar: number): Promise<SwapResult> {
  const me = evmAccount().address;
  const path = [HEDERA.whbarToken, HEDERA.usdcToken] as const;
  const tinybars = parseUnits(amountHbar.toFixed(8), 8); // contracts see msg.value in tinybars
  const amounts = await publicClient.readContract({ address: HEDERA.saucerV1Router, abi: routerAbi, functionName: "getAmountsOut", args: [tinybars, [...path]] });
  const quote = amounts[1];
  const hash = await send(
    {
      address: HEDERA.saucerV1Router,
      abi: routerAbi,
      functionName: "swapExactETHForTokens",
      args: [minOut(quote), [...path], me, deadline()],
      value: parseEther(amountHbar.toFixed(8)), // JSON-RPC value uses 18 decimals (weibars)
    },
    2_000_000n,
  );
  return { txHash: hash, link: txLink(hash), amountIn: `${amountHbar} HBAR`, amountOut: `~${(Number(quote) / 1e6).toFixed(4)} USDC`, pathLabel: "HBAR→USDC (SaucerSwap V1)" };
}

/** USDC -> HBAR. Size given in HBAR terms; converted to USDC with the live pool quote. */
export async function swapUsdcToHbar(amountHbar: number, dexUsdcPerHbar: number, usdcBalance: number): Promise<SwapResult> {
  const me = evmAccount().address;
  const path = [HEDERA.usdcToken, HEDERA.whbarToken] as const;
  const usdc = Math.min(amountHbar * dexUsdcPerHbar, usdcBalance);
  const amountIn = parseUnits(usdc.toFixed(6), 6);
  if (amountIn <= 0n) throw new Error("USDC amount rounds to zero");
  const allowance = await publicClient.readContract({ address: HEDERA.usdcToken, abi: erc20Abi, functionName: "allowance", args: [me, HEDERA.saucerV1Router] });
  if (allowance < amountIn) {
    await send({ address: HEDERA.usdcToken, abi: erc20Abi, functionName: "approve", args: [HEDERA.saucerV1Router, amountIn * 100n] }, 1_000_000n);
  }
  const amounts = await publicClient.readContract({ address: HEDERA.saucerV1Router, abi: routerAbi, functionName: "getAmountsOut", args: [amountIn, [...path]] });
  const quote = amounts[1];
  const hash = await send(
    { address: HEDERA.saucerV1Router, abi: routerAbi, functionName: "swapExactTokensForETH", args: [amountIn, minOut(quote), [...path], me, deadline()] },
    2_000_000n,
  );
  return { txHash: hash, link: txLink(hash), amountIn: `${usdc.toFixed(6)} USDC`, amountOut: `~${(Number(quote) / 1e8).toFixed(4)} HBAR`, pathLabel: "USDC→HBAR (SaucerSwap V1)" };
}

export async function execute(action: string, amountHbar: number, dexUsdcPerHbar: number, usdcBalance: number): Promise<SwapResult> {
  if (action === "SWAP_HBAR_TO_USDC") return swapHbarToUsdc(amountHbar);
  if (action === "SWAP_USDC_TO_HBAR") return swapUsdcToHbar(amountHbar, dexUsdcPerHbar, usdcBalance);
  throw new Error(`nothing to execute for ${action}`);
}
