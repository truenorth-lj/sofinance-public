import "@/lib/engine-host";
import "server-only";
import { decodeRaydiumPersonalPosition } from "@sofinance/engine/protocols/raydium/position-snapshot";
import { verifiedTokenAmount } from "@sofinance/engine/protocols/raydium/flows/lp-exit-verification";
import { PublicKey, VersionedTransaction } from "@solana/web3.js";
import bs58 from "bs58";
import { rpcConnection, resetRpcCache } from "@sofinance/engine/rpc";
import { invalidatePositionHistoryCache } from "@/lib/position-history-cache";
import { getSigningSecrets } from "@sofinance/engine/config/server-env";
import { withdrawPermit } from "@sofinance/engine/withdraw/permit";
import { landedTransactionMatchesPrepared } from "@sofinance/engine/wallet-returned-tx";
import type { ReadWithdrawalStatus, WithdrawalStatusResult } from "../withdraw-status";
/** Confirm a landed withdrawal against the permit-bound prepared intent (Phantom-tolerant). */
export const readRaydiumWithdrawalStatus: ReadWithdrawalStatus = async (input) => {
    if (bs58.decode(input.signature).length !== 64)
        throw new Error("Invalid signature");
    const { summary, permit, unsignedTransaction } = input.prepared;
    const successful = (): WithdrawalStatusResult => {
        invalidatePositionHistoryCache(summary.positionMint);
        resetRpcCache();
        return { status: "success", signature: input.signature, stage: summary.stage };
    };
    const expected = VersionedTransaction.deserialize(Buffer.from(unsignedTransaction, "base64"));
    const permitInput = { wallet: summary.wallet, message: Buffer.from(expected.message.serialize()).toString("base64"), summary };
    if (!getSigningSecrets().some(secret => withdrawPermit.verify(secret, permitInput, permit)))
        throw new Error("Invalid withdrawal authorization");
    const connection = rpcConnection();
    const observed = (await connection.getSignatureStatuses([input.signature], { searchTransactionHistory: true })).value[0];
    if (observed?.err)
        return { status: "failed", signature: input.signature };
    if (observed?.confirmationStatus !== "finalized") {
        if (observed || await connection.getBlockHeight("confirmed") <= summary.lastValidBlockHeight)
            return { status: "pending", signature: input.signature };
        const historical = await connection.getTransaction(input.signature, { commitment: "finalized", maxSupportedTransactionVersion: 0 });
        if (historical && historical.transaction.signatures?.[0] !== input.signature)
            return { status: "manual-review", signature: input.signature };
        if (landedTransactionMatchesPrepared(expected, historical, summary.wallet))
            return successful();
        // An absent signature is not enough to declare an attempted withdrawal safe to retry.
        const keys = [...summary.assets.map(a => new PublicKey(a.account)), new PublicKey(summary.positionAccount)];
        const balances = await connection.getMultipleAccountsInfo(keys, "finalized");
        const unchanged = summary.assets.every((a, i) => {
            const info = balances[i];
            return (info ? verifiedTokenAmount(info.data.toString("base64"), new PublicKey(summary.wallet), new PublicKey(a.mint), info.owner.toBase58()) : 0n) === BigInt(a.starting);
        }) && (summary.stage === "swap" || !!balances.at(-1) && decodeRaydiumPersonalPosition(balances.at(-1)!.data).liquidity === summary.startingLiquidity);
        return { status: unchanged ? "expired" : "manual-review", signature: input.signature };
    }
    const receipt = await connection.getTransaction(input.signature, { commitment: "finalized", maxSupportedTransactionVersion: 0 });
    if (!receipt)
        return { status: "pending", signature: input.signature };
    if (receipt.transaction.signatures?.[0] !== input.signature)
        return { status: "manual-review", signature: input.signature, stage: summary.stage };
    if (!receipt.meta)
        return { status: "manual-review", signature: input.signature };
    if (receipt.meta.err)
        return { status: "failed", signature: input.signature };
    if (landedTransactionMatchesPrepared(expected, receipt, summary.wallet)) return successful();
    return { status: "manual-review", signature: input.signature, stage: summary.stage };
};
