import fs from "node:fs";
import path from "node:path";
import { parseAbi } from "viem";
import { DATA_DIR, HEDERA } from "./config.js";
import { publicClient, retry } from "./hedera.js";

const feedAbi = parseAbi([
  "function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)",
  "function decimals() view returns (uint8)",
]);

export type PriceReading = { ts: number; price: number; source: string; oracleUpdatedAt?: number };
export type Market = PriceReading & {
  momentumPct: number; // % change vs ~1h ago (or oldest reading in window)
  volatilityPct: number; // std-dev of per-reading returns, in %
  samples: number;
  staleOracle: boolean;
};

const WINDOW = 20;
const STALE_SEC = 60 * 60;
const FILE = path.join(DATA_DIR, "prices.json");

async function chainlink(): Promise<PriceReading & { stale: boolean }> {
  const [round, decimals] = await retry(() =>
    Promise.all([
      publicClient.readContract({ address: HEDERA.chainlinkHbarUsd, abi: feedAbi, functionName: "latestRoundData" }),
      publicClient.readContract({ address: HEDERA.chainlinkHbarUsd, abi: feedAbi, functionName: "decimals" }),
    ]),
  );
  const [, answer, , updatedAt] = round;
  const price = Number(answer) / 10 ** decimals;
  const age = Date.now() / 1000 - Number(updatedAt);
  return { ts: Date.now(), price, source: "chainlink:hedera-testnet", oracleUpdatedAt: Number(updatedAt), stale: age > STALE_SEC };
}

async function coingecko(): Promise<PriceReading> {
  const r = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=hedera-hashgraph&vs_currencies=usd");
  if (!r.ok) throw new Error(`coingecko ${r.status}`);
  const j = (await r.json()) as any;
  return { ts: Date.now(), price: Number(j["hedera-hashgraph"].usd), source: "coingecko" };
}

function load(): PriceReading[] {
  try {
    return JSON.parse(fs.readFileSync(FILE, "utf8"));
  } catch {
    return [];
  }
}

export async function readMarket(): Promise<Market> {
  let reading: PriceReading;
  let staleOracle = false;
  try {
    const c = await chainlink();
    staleOracle = c.stale;
    if (c.stale || !(c.price > 0)) throw new Error("chainlink stale");
    reading = c;
  } catch {
    try {
      reading = await coingecko();
    } catch {
      // last resort: last known reading, so the loop never dies
      const prev = load().at(-1);
      if (!prev) throw new Error("no price source available (chainlink + coingecko both failed)");
      reading = { ...prev, ts: Date.now(), source: prev.source + ":cached" };
    }
  }

  const hist = [...load(), reading].slice(-WINDOW);
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(hist, null, 1));

  const hourAgo = Date.now() - 60 * 60 * 1000;
  const ref = hist.find((h) => h.ts >= hourAgo) ?? hist[0];
  const momentumPct = ref && ref !== reading ? ((reading.price - ref.price) / ref.price) * 100 : 0;
  const rets: number[] = [];
  for (let i = 1; i < hist.length; i++) rets.push((hist[i].price - hist[i - 1].price) / hist[i - 1].price);
  const mean = rets.reduce((a, b) => a + b, 0) / (rets.length || 1);
  const volatilityPct = rets.length > 1 ? Math.sqrt(rets.reduce((a, r) => a + (r - mean) ** 2, 0) / (rets.length - 1)) * 100 : 0;

  return { ...reading, momentumPct, volatilityPct, samples: hist.length, staleOracle };
}
