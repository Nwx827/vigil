import { TokenAssociateTransaction, TokenId } from "@hashgraph/sdk";
import { HEDERA } from "../src/config.js";
import { accountId, sdkClient } from "../src/hedera.js";

const client = await sdkClient();
const id = await accountId();
try {
  const tx = await new TokenAssociateTransaction().setAccountId(id).setTokenIds([TokenId.fromString(HEDERA.usdcTokenId)]).execute(client);
  const r = await tx.getReceipt(client);
  console.log(`USDC ${HEDERA.usdcTokenId} associated with ${id}: ${r.status.toString()}`);
} catch (e) {
  const m = (e as Error).message;
  if (m.includes("TOKEN_ALREADY_ASSOCIATED")) console.log(`USDC ${HEDERA.usdcTokenId} already associated with ${id}.`);
  else throw e;
}
process.exit(0);
