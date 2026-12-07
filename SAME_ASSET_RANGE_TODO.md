# Same-Asset Range Presets Implementation TODO

## Completed ✓
- [x] Create `same-asset-presets.ts` module with core computation logic
- [x] Add unit tests (23 passing tests)
- [x] Add i18n strings (EN and ZH) for same-asset price display
- [x] Add strategy explanations

## Remaining Work

### 1. UI Integration
- [ ] Update `RangePresetPicker` component to show same-asset pricing info
  - Display: "Market 1.00054 · 1:1 · premium +5.4 bps"
  - Show explanation for each strategy
  - Location: `src/components/range-apr/range-preset-picker.tsx`

- [ ] Modify preset options for same-asset pairs
  - Add buttons/options for: Market-centered, 1:1-centered, Cover-both
  - Each with tight/standard/wide variants
  - Replace or augment existing preset buttons when same-asset is detected

### 2. Venue-Specific Integration
Need to ensure consistent behavior across all venues:

#### Raydium
- [ ] Update `src/components/open-position-modal.tsx`
- [ ] Integrate same-asset context into range picker
- [ ] Pass multipliers and pair metadata to preset computation

#### Meteora
- [ ] Find Meteora open position modal
- [ ] Add same-asset context
- [ ] Ensure bin-based ranges work with same-asset presets

#### Orca
- [ ] Find Orca open position modal  
- [ ] Add same-asset context
- [ ] Ensure whirlpool ticks work with same-asset presets

#### Byreal
- [ ] Find Byreal open position modal
- [ ] Add same-asset context
- [ ] Ensure CLMM compatibility

### 3. Data Flow
- [ ] Detect same-asset pairs at quote/prepare time
- [ ] Pass wrapKind, wrappedSide, multipliers through the stack
- [ ] Compute fair price from multipliers
- [ ] Display premium/discount in UI

### 4. Testing
- [ ] Add component tests for range picker with same-asset pairs
- [ ] Test all three preset strategies
- [ ] Verify tick alignment
- [ ] Test across all venues

### 5. Screenshots & Documentation
Before opening PR:
- [ ] Screenshot add-liquidity UI on SPCX/SPCXx for each venue (desktop 1280px)
- [ ] Screenshot add-liquidity UI on SPCX/SPCXx for each venue (mobile 375px)
- [ ] Test "compound all" multi-position flow (dry-run)
- [ ] Document UX decisions in PR description
- [ ] Include test results

### 6. Optional Enhancement
- [ ] Show hint on out-of-range positions with current market price vs range

## Technical Notes

### Key Files
- Core logic: `src/lib/range-apr/same-asset-presets.ts`
- Tests: `src/lib/range-apr/same-asset-presets.test.ts`
- I18n: `src/lib/open-copy.ts`
- Preset picker: `src/components/range-apr/range-preset-picker.tsx`

### Same-Asset Detection
Already exists in codebase:
- `src/lib/rwa-pairing.ts` - `matchWrapPairShape`
- `src/lib/pool-metrics/solana-registry.ts` - `matchSameAssetPair`
- Position reads already set `sameAssetWrap` boolean

### Multiplier Sources
- Stock pairs: multiplier = 1 for both (from ScaledUiAmount)
- SOL/LST: multiplier from stake pool rate
- Located in `@sofinance/engine/valuation/multiplier-sources/`

## Default Strategy Decision
Implemented in `defaultSameAssetStrategy`:
- Premium < 5 bps → market-centered (fair ≈ market)
- Premium 5-50 bps → cover-both (span both prices)
- Premium > 50 bps → market-centered (trade where action is)

Rationale: For the user's SPCX/SPCXx case with ~5 bps premium, cover-both captures trades in both directions while staying reasonably narrow.
