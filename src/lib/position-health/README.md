# Position Health Check

A modular system for assessing the health of liquidity positions and suggesting rebalancing actions.

## Architecture

The position health check system consists of three layers:

### 1. Core Assessment (`assess.ts`)

Pure, venue-agnostic health assessment logic that takes position and pool data and returns findings.

**Key types:**
- `HealthFinding`: A single health issue with severity (critical/warning/info), reason, suggested action, and optional suggested range
- `PoolMetrics`: Pool data needed for assessment (price, TVL, fees, etc.)
- `HealthConfig`: Configurable thresholds for health checks

**Health checks performed:**
- **Out of range** (critical): Position is above/below its range, earning nothing
- **Near edge** (warning): Price is within N bps of going out of range
- **Narrow coverage** (warning): Range only covered X% of recent price history
- **Dead pool** (info): Very low TVL or trading fees
- **Better pool** (info): Another pool for the same pair has significantly higher fee activity

**Same-asset integration:**
When a position is out of range on a same-asset pair (e.g. SPCX/SPCXx), the module uses the existing `same-asset-presets.ts` logic to suggest a rebalanced range centered on the current market price, accounting for the premium/discount.

### 2. Integration Layer (`integration.ts`)

Convenience wrappers that convert `UnifiedPosition` data into the format needed for health assessment.

**Key functions:**
- `assessUnifiedPosition()`: Main entry point for unified positions
- `getMostCriticalFinding()`: Get the highest-severity finding
- `hasCriticalIssues()`, `hasWarnings()`: Quick checks

### 3. UI Component (`position-health-hint.tsx`)

A compact React component that displays health findings with appropriate severity styling and optional action buttons.

**Features:**
- Severity-based styling (critical=red, warning=amber, info=blue)
- Compact mode for inline display
- Action button support for rebalancing flows
- Price formatting with appropriate precision

## Data Flow

```
Position data + Pool data
        ↓
assessUnifiedPosition()
        ↓
assessPosition() [core logic]
        ↓
HealthFinding[]
        ↓
<PositionHealthHint finding={...} />
```

## Usage Example

```typescript
import { assessUnifiedPosition } from "@/lib/position-health/integration";
import { PositionHealthHint } from "@/components/position-health-hint";

// In a positions list component:
const findings = assessUnifiedPosition(position, {
  currentPrice: pool.price,
  tvlUsd: pool.tvl,
  fees24hUsd: pool.fees24h,
  feeTierBps: pool.feeTier,
  symbolA: pool.symbolA,
  symbolB: pool.symbolB,
});

const criticalFinding = getMostCriticalFinding(findings);

if (criticalFinding) {
  return <PositionHealthHint finding={criticalFinding} compact />;
}
```

## Configuration

Default thresholds (can be overridden):

```typescript
{
  nearEdgeBps: 30,          // Within 0.3% of edge
  minCoveragePct: 0.5,      // Cover at least 50% of recent prices
  minTvlUsd: 1000,          // Pool TVL below $1k is considered dead
  minFees24hUsd: 0.5,       // Fees below $0.50/day is considered dead
  minUnclaimedFeesUsd: 0.5, // Minimum fees to show claim reminder
  betterPoolThreshold: 2.0, // Alternative must be 2x better
}
```

## Testing

The module has comprehensive unit tests covering:

- Out of range detection (above/below)
- Near-edge warnings (both bounds)
- Coverage estimation from price history
- Dead pool detection (low TVL and fees)
- Better pool recommendations
- Same-asset range suggestions
- Edge cases (closed positions, missing data, null prices)
- Multiple findings and severity sorting

Run tests:
```bash
pnpm test src/lib/position-health/
```

## Deferred Features

The following features are deferred for future iterations:

1. **Price history integration**: Currently accepts optional history for coverage checks, but actual price data fetching is not wired up
2. **Alternative pool discovery**: Better pool suggestions require external pool data (from `/api/rwa-pairs` or similar)
3. **Rebalance flow prefill**: UI integration with the existing rebalance/open flow to prefill suggested ranges
4. **Per-venue specific checks**: Bin-step validation for Meteora, fee tier optimization, etc.
5. **Historical coverage visualization**: Charts showing how much of recent price action the range captured
6. **Fee collection reminders**: Reminding users when unclaimed fees are worth collecting
7. **Automated health monitoring**: Background service that checks positions periodically and sends notifications

## Copy Guidelines

All user-facing strings follow these rules:

- **Never use**: backtest, earn, yield, APY, guaranteed, open source, auto-rebalance
- **Never use (Chinese)**: 收益率, 保证, 自動管理, 免费, 零费用, 免手续费
- **Always label estimates**: "Estimated", "May cover", "Suggested range" (not "Optimal range")
- **Be honest**: "Low activity" not "Dead pool", "Consider rebalancing" not "You must rebalance"
- **Provide context**: Show the actual numbers (TVL, fees, price) so users can decide for themselves

## Integration Points

To add health hints to a positions page:

1. Import the assessment function and UI component
2. Gather pool metrics for each position
3. Call `assessUnifiedPosition()` for each position
4. Render the most critical finding with `<PositionHealthHint />`
5. Optional: Wire action buttons to open rebalance flow with prefilled ranges

Example integration point in portfolio rows:

```tsx
const findings = assessUnifiedPosition(position, poolMetrics);
const critical = getMostCriticalFinding(findings);

return (
  <li>
    {/* existing position row content */}
    {critical && (
      <PositionHealthHint
        finding={critical}
        compact
        onAction={() => openRebalanceFlow(position, critical.suggestedRange)}
      />
    )}
  </li>
);
```
