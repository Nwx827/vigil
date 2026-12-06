import { TopicMessageSubmitTransaction } from "@hashgraph/sdk";
import { cfg } from "./config.js";
import { sdkClient } from "./hedera.js";

export type AuditEntry = {
  v: 1;
  id: string;
  ts: string;
  status: "EXECUTED" | "HELD" | "REJECTED" | "APPROVED" | "NO_ACTION" | "FAILED";
  price?: number;
  source?: string;
  momentum?: number;
  volatility?: number;
  hbarPct?: number;
  action?: string;
  amount?: number;
  confidence?: number;
  brain?: string;
  reasoning?: string;
  flags?: string[];
  verdict?: string;
  reason?: string;
  tx?: string;
  out?: string;
  ref?: string; // original decision id (for APPROVED entries)
  forced?: string; // demo override, logged for transparency
};

const MAX = 1000; // HCS chunk limit is 1024 bytes; stay under it so the mirror node returns one message

function fit(e: AuditEntry): string {
  let s = JSON.stringify(e);
  let r = e.reasoning ?? "";
  while (Buffer.byteLength(s) > MAX && r.length > 20) {
    r = r.slice(0, Math.floor(r.length * 0.8)) + "…";
    s = JSON.stringify({ ...e, reasoning: r });
  }
  return s;
}

/** Writes one decision to the public HCS topic. Returns the HCS sequence number. */
export async function audit(e: AuditEntry): Promise<string | undefined> {
  if (!cfg.hcsTopicId) {
    console.warn("[audit] HCS_TOPIC_ID not set; run `npm run setup:hcs`. Entry only printed locally.");
    return;
  }
  const client = await sdkClient();
  const tx = await new TopicMessageSubmitTransaction({ topicId: cfg.hcsTopicId, message: fit(e) }).execute(client);
  const rcpt = await tx.getReceipt(client);
  return rcpt.topicSequenceNumber?.toString();
}
