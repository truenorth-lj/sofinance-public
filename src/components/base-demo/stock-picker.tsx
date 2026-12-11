export function StockPicker({
  tokens,
  selectedToken,
  onToken,
}: {
  tokens: string[];
  selectedToken: string;
  onToken: (token: string) => void;
}) {
  return (
    <label className="flex max-w-xs flex-col gap-2 text-sm text-cream/80">
      Stock
      <select
        className="rounded-xl border border-white/15 bg-char px-3 py-2 text-cream"
        value={selectedToken}
        onChange={(event) => onToken(event.target.value)}
        data-testid="stock-picker"
      >
        {tokens.map((token) => <option key={token} value={token}>{token}</option>)}
      </select>
    </label>
  );
}
