# [WIP] feat: Same-asset range presets with fair 1:1 and market price

## Context

For same-asset pairs (SPCX/SPCXx, SOL/LSTs, wrapped BTC, same-fiat stables), the market price often sits away from the theoretical 1:1 fair price due to issuer differences, different mint/redeem paths, and friction. 

**Problem**: Owner's Byreal SPCX/SPCXx position went out of range because:
- Both tokens represent 1 share (multiplier 1), so fair price = 1.0000
- Market consistently prices at ~1.00054 (5.4 bps premium)
- Pool fees (0.5-1 bps) are smaller than the premium
- Current narrow presets center on market price only, excluding 1.0000
- When market price drifts, narrow ranges go out of range quickly

## Solution

This PR adds infrastructure for same-asset range presets that show BOTH fair 1:1 and market price, with three preset strategies:

1. **Market-centered** (existing behavior): narrow range around current market price
2. **1:1-centered**: centered on fair value (for mean-reversion strategies)
3. **Cover both**: spans both 1.0000 and market price plus buffer

The UI displays: `Market 1.00054 · 1:1 · premium +5.4 bps`

## What's Implemented ✓

### Core Module (`src/lib/range-apr/same-asset-presets.ts`)
- `computeFairPriceBPerA`: Fair 1:1 price from token multipliers
- `computePremiumBps`: Premium/discount calculation
- `buildSameAssetContext`: Build context from pool state
- `computeCenteredRange`: Range centered on price with half-width
- `computeCoverBothRange`: Range spanning fair and market
- `generateSameAssetPresets`: Generate all three strategies
- `defaultSameAssetStrategy`: Smart default based on premium size
- `formatPremiumBps`: Display formatting "+5.4 bps"

### Tests (`src/lib/range-apr/same-asset-presets.test.ts`)
- 23 unit tests covering all functions
- Test cases for SPCX/SPCXx, SOL/LST scenarios
- Tick alignment verification
- Edge cases (zero premium, large premium, orientation)

### I18n (`src/lib/open-copy.ts`)
- English strings for same-asset price display
- Chinese translations (zh-hans)
- Strategy explanations for each preset option

## What Remains (TODO)

### UI Integration
- [ ] Modify `RangePresetPicker` to detect same-asset pairs
- [ ] Show "Market X · 1:1 · premium Y bps" display
- [ ] Add strategy selection UI (market/fair/cover-both)
- [ ] Show explanation tooltip for each strategy

### Venue Parity
Must work identically on:
- [ ] Raydium CLMM
- [ ] Meteora DLMM
- [ ] Orca Whirlpool
- [ ] Byreal CLMM

### Data Flow
- [ ] Pass same-asset metadata (wrapKind, wrappedSide) to preset picker
- [ ] Get multipliers from token metadata
- [ ] Compute fair price at quote time
- [ ] Store selected strategy in quote/prepare payload

### Testing & Screenshots
Before merging:
- [ ] Desktop 1280px screenshots of SPCX/SPCXx range picker on each venue
- [ ] Mobile 375px screenshots of SPCX/SPCXx range picker on each venue
- [ ] Test compound-all multi-position flow (dry-run)
- [ ] Component tests for preset picker with same-asset context

## Default Strategy

Implemented logic (can be tuned):
- Premium < 5 bps → **market-centered** (fair ≈ market, little difference)
- Premium 5-50 bps → **cover-both** (span both to capture reversion trades)
- Premium > 50 bps → **market-centered** (follow where volume is)

For SPCX/SPCXx with 5.4 bps premium, default is **cover-both**.

## Technical Details

### Fair Price Calculation
```typescript
fairPriceBPerA = multiplierA / multiplierB
```
- Stock pairs (SPCX/SPCXx): 1 / 1 = 1.0000
- SOL/hSOL: 1 / hsolRate (e.g. 1 / 1.05 ≈ 0.952)

### Premium Calculation
```typescript
premiumBps = (marketPrice - fairPrice) / fairPrice × 10,000
```
- Positive = premium (market above fair)
- Negative = discount (market below fair)

### Range Computation
All ranges:
1. Compute target price (market, fair, or midpoint)
2. Apply half-width in bps
3. Convert prices to ticks
4. Align to tickSpacing
5. Clamp to usable bounds

Cover-both special case: `[min(fair,market) - buffer, max(fair,market) + buffer]`

## Brand Copy Compliance

✓ No prohibited words: backtest, earn, yield, APY, guaranteed, open source, auto-rebalance
✓ Chinese equivalents also avoided

## Commits

1. `8e363916` - Core module, tests, i18n strings
2. `7d7d9056` - Implementation TODO document

## Next Steps

1. UI integration in RangePresetPicker component
2. Roll out to all four venues
3. Screenshots and final testing
4. Ready for PM review

---

**Status**: 🚧 Work in Progress  
**Blocked on**: UI integration (next session)  
**Expected completion**: After UI hookup and venue testing
