// Mints free MOCK USDC on Sepolia (the token the Sepolia ENS app charges registration fees in). Test token, no value.
// Usage: npm run ens:usdc [-- --token 0x...]
import { createPublicClient, createWalletClient, formatUnits, http, parseAbi } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { cfg } from "../src/config.js";

const i = process.argv.indexOf("--token");
const token = (i >= 0 ? process.argv[i + 1] : "0x240b0316df57887dbbe58b586508b19e633a14aa") as `0x${string}`;
const abi = parseAbi([
  "function mint(address to, uint256 amount)",
  "function decimals() view returns (uint8)",
  "function symbol() view returns (string)",
  "function balanceOf(address) view returns (uint256)",
]);
const account = privateKeyToAccount(cfg.sepoliaKey ?? cfg.hederaKey!);
const pc = createPublicClient({ chain: sepolia, transport: http(cfg.sepoliaRpc) });
const wc = createWalletClient({ chain: sepolia, transport: http(cfg.sepoliaRpc), account });

const [dec, sym] = await Promise.all([pc.readContract({ address: token, abi, functionName: "decimals" }), pc.readContract({ address: token, abi, functionName: "symbol" })]);
const amount = 1000n * 10n ** BigInt(dec);
const { request } = await pc.simulateContract({ address: token, abi, functionName: "mint", args: [account.address, amount], account });
const hash = await wc.writeContract(request);
await pc.waitForTransactionReceipt({ hash });
const bal = await pc.readContract({ address: token, abi, functionName: "balanceOf", args: [account.address] });
console.log(`Minted 1000 test ${sym} to ${account.address}\n  balance: ${formatUnits(bal, dec)} ${sym}\n  tx: https://sepolia.etherscan.io/tx/${hash}`);
process.exit(0);
