import { TopicCreateTransaction, PrivateKey } from "@hashgraph/sdk";
import { requireKey } from "../src/config.js";
import { accountId, sdkClient, topicLink } from "../src/hedera.js";

const client = await sdkClient();
const key = PrivateKey.fromStringECDSA(requireKey().slice(2));
const tx = await new TopicCreateTransaction()
  .setTopicMemo(`vigil decision log (${await accountId()})`)
  .setSubmitKey(key.publicKey) // only the agent can write: the log is authenticated
  .setAdminKey(key.publicKey)
  .execute(client);
const r = await tx.getReceipt(client);
const id = r.topicId!.toString();
console.log(`HCS topic created: ${id}\n${topicLink(id)}\n\nPut this in .env:\nHCS_TOPIC_ID=${id}`);
process.exit(0);
