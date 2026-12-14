/**
 * Base deposit fee help. The fee is a separate token transfer after the swap, so this is not the Solana
 * Jupiter wording. Both locales say the same thing: 10 bps on the swapped part, nothing when no swap happens.
 */
export const BASE_DEPOSIT_FEE_HELP = {
  en: "SoFinance takes 0.10% of only the swapped part of your deposit. After the swap, that fee is sent as its own token transfer to the SoFinance fee wallet. Depositing one of this pool's tokens without a swap has no SoFinance fee. Network gas and DEX pool fees still apply.",
  "zh-hans": "SoFinance 只对存入金额中被兑换的那一部分收取 0.10%。兑换完成后，这笔费用以单独的代币转账转到 SoFinance 费用钱包。直接存入该池的一种代币、没有兑换时，不收取 SoFinance 手续费。网络 Gas 费与 DEX 池手续费照常适用。",
} as const;
