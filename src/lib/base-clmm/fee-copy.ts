/**
 * Base deposit fee help. The fee is a separate token transfer after the swap, so this is not the Solana
 * Jupiter wording. Both locales say the same thing: 10 bps on the swapped part, nothing when no swap happens.
 */
export const BASE_DEPOSIT_FEE_HELP = {
  en: "SoFinance takes 0.10% of the part of your deposit that is swapped. After the swap, that fee is sent as its own token transfer to the SoFinance fee wallet. Depositing one of this pool's tokens without a swap is not charged.",
  "zh-hans": "SoFinance 对存入金额里被兑换的那一部分收取 0.10%。兑换完成后，这笔费用以单独的代币转账转到 SoFinance 费用钱包。直接存入该池的一种代币、且没有兑换时，不收取这笔费用。",
} as const;
