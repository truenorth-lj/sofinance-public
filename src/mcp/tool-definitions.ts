// Discovery metadata only. Surface differences are retained as wire contracts.
import type { Tool } from "@modelcontextprotocol/sdk/types.js";
const TOOL_DEFINITIONS = {
    lp_withdraw_prepare: { name: "lp_withdraw_prepare", description: "Prepare a fully simulated position withdrawal with a sign link. Default receive USDC; original keeps position tokens. Supply percent (1–100) OR targetUSDC. Impact above 5% requires confirmHighImpact. For two transactions, finalize the first then call again with stage=swap, tx1Signature and previous (the complete first result).", inputSchema: { type: "object" as const, properties: { wallet: { type: "string" }, positionMint: { type: "string" }, percent: { type: "number", minimum: 1, maximum: 100 }, targetUSDC: { type: "number" }, receive: { type: "string", enum: ["usdc", "token", "original"] }, outputMint: { type: "string" }, confirmHighImpact: { type: "boolean" }, stage: { type: "string", enum: ["swap"] }, tx1Signature: { type: "string" }, previous: { type: "object" } }, oneOf: [{ required: ["percent"] }, { required: ["targetUSDC"] }], required: ["wallet", "positionMint"] } },
    lp_withdraw_submit: { name: "lp_withdraw_submit", description: "Submit a wallet signed withdrawal. Verifies its HMAC permit and signature, checks expiry, and re-simulates before broadcast. Supply the unchanged summary and permit from lp_withdraw_prepare. If the wallet appended extra instructions (e.g. Phantom Lighthouse), also pass unsignedTransaction from lp_withdraw_prepare. High impact requires confirmHighImpact=true.", inputSchema: { type: "object" as const, properties: { wallet: { type: "string" }, signedTransaction: { type: "string" }, unsignedTransaction: { type: "string" }, permit: { type: "string" }, summary: { type: "object" }, confirmHighImpact: { type: "boolean" } }, required: ["wallet", "signedTransaction", "permit", "summary"] } },
    position_get_performance: {
        name: "position_get_performance",
        description: "Compute holding-period return and realized fee APR for a Raydium CLMM position NFT from finalized history and current on-chain state (not Raydium pool 24h feeApr). Prefer token-native metrics: for same-asset RWA wrap pairs (e.g. SPCXx/SPCX) report TE in the plain/base ticker using current tick mid (1.0001^tick×10^(decA−decB)), plus raw A/B inventory, holdingDays, feeOnlyAprPct and annualizedReturnPct (HPR×365/days; feeOnlyAprPct = feesEarned ÷ time-weighted average capital (Σ capital×days) × 365, the running net principal between on-chain events, so a later add counts only from its own time). USD is optional/secondary (Jupiter Price v3 / Raydium stable-leg, labeled current — not historical). metrics.usdPerRawUnitA/B (alias metrics.priceUsdA/B, same values) and pricing.usdPerRawUnitA/B are USD per (raw / 10^decimals) token unit, ScaledUiAmount multiplier already applied; pricing.sharePriceUsdA/B is the per-share price and pricing.guard the cross-check against the pool price. Discovers open/increase/decrease txs via personal-position signatures + Anchor events + current equity. After submitting a position transaction, use refreshHistory=true and historyAfterSignatures to require its finalized history. Read-only. No token needed: wallet is optional (public on-chain data). Limited to 12 position reads per minute per IP.",
        inputSchema: {
            type: "object",
            properties: {
                positionMint: {
                    type: "string",
                    description: "Position NFT mint address (from positions_list)",
                },
                wallet: {
                    type: "string",
                    description: "Optional wallet to verify NFT ownership (does not change math)",
                },
                maxSignatures: {
                    type: "number",
                    description: "Max personal-position signatures to scan (1-500, default 100)",
                    default: 100,
                },
                refreshHistory: { type: "boolean", description: "Force a fresh history read after a transaction" },
                historyAfterSignatures: { type: "array", maxItems: 8, items: { type: "string", pattern: "^[1-9A-HJ-NP-Za-km-z]{64,88}$" } },
                skipPricing: {
                    type: "boolean",
                    description: "If true, skip Jupiter/Raydium USD pricing (token-native / TE metrics still computed)",
                    default: false,
                },
            },
            required: ["positionMint"],
        },
    },
    position_get_range_status: {
        name: "position_get_range_status",
        description: "Compute live in-range / out-of-range status for a Raydium CLMM position from the current on-chain pool price versus tickLower/tickUpper (B per 1 A). Flags when price approaches a range edge. Read-only. No token needed: wallet is optional (public on-chain data). Limited to 12 position reads per minute per IP.",
        inputSchema: {
            type: "object",
            properties: {
                positionMint: {
                    type: "string",
                    description: "Position NFT mint address",
                },
                wallet: {
                    type: "string",
                    description: "Optional wallet; when set it must match the Bearer token",
                },
                poolId: {
                    type: "string",
                    description: "Optional pool override (defaults to the position's pool)",
                },
            },
            required: ["positionMint"],
        },
    },
    pools_list: {
        name: "pools_list",
        description: "List the same-stock Solana pools on the SoFinance pools page (https://sofinancelab.xyz/pools): Raydium CLMM and Meteora DLMM pools, told apart by each pool's protocol field, where both sides are the same stock from two issuers (e.g. TSLA/TSLAx, SPCX/SPCXx), plus the USDC/USDT pool. Served from the site's saved pools snapshot, the same list the page shows. Each pool has protocol, symbols, fee tier, TVL, 24h volume, apr7d (the highest 7-day range fee APR estimate and which of the 4 range presets it comes from: Micro, Tight, Standard, Wide), and an openPositionUrl. Filter with symbol (e.g. \"TSLA\"). Default order: 7-day APR, high to low. estimatedFeeAprPct / estimatedFeeAprLabel are the older pool-level 24-hour figure (last 24h fees / TVL, annualized), not a 7-day estimate; small pools can show very large values, and a pool without a 7-day estimate carries a warning. Estimates from past trading, not a promise of future fees. Fees not guaranteed. For the 4 presets of one pool call pool_get_range_apr. No wallet or token needed. Opening a position through MCP (lp_open_quote / lp_open_prepare) supports Raydium CLMM only and requires a wallet token; open Meteora pools on the website.",
        inputSchema: {
            type: "object",
            properties: {
                symbol: {
                    type: "string",
                    description: "Optional ticker filter, e.g. TSLA or TSLAx (case-insensitive; matches either token or the base ticker)",
                },
                minTvl: {
                    type: "number",
                    description: "Minimum pool TVL in USD (default 0)",
                    default: 0,
                },
                sortBy: {
                    type: "string",
                    enum: ["apr7d", "estimatedFeeApr", "tvl", "volume24h"],
                    description: "Sort key (default apr7d, the 7-day estimate the site ranks by). estimatedFeeApr is the older pool-level 24h figure.",
                    default: "apr7d",
                },
                maxPages: {
                    type: "number",
                    description: "Deprecated, ignored: the list comes from the saved snapshot.",
                },
            },
            required: [],
        },
    },
    pool_get_range_apr: {
        name: "pool_get_range_apr",
        description: "Estimated 7-day fee APR of one listed pool (poolAddress from pools_list, Raydium or Meteora) for each of the 4 range presets the site prices: Micro (±2 price steps), Tight (±0.05%), Standard (±0.3%), Wide (±1%). Per preset: price bounds (B per 1 A), APR %, share of the window's volume that traded inside the range, and fees per day at the site's $1,000 card basis. Also the highest-APR preset, the sample window (up to 7 complete UTC days), data freshness and confidence. Same saved snapshot as the pool cards on https://sofinancelab.xyz/pools. A pool with fewer than 7 complete UTC days is estimated from the days it has (labelled as such). A pool with no complete day, and a missing snapshot, return a status with a reason and no APR. Estimates from past trading, not a promise of future fees. Fees not guaranteed. No wallet or token needed.",
        inputSchema: {
            type: "object",
            properties: {
                poolId: { type: "string", description: "Pool address (poolAddress from pools_list)" },
            },
            required: ["poolId"],
        },
    },
    positions_list: {
        name: "positions_list",
        description: "List all Raydium CLMM positions and wallet assets. Returns position NFTs (with pool, ticks, liquidity) and eligible input assets (SOL, tokens) with balances. Read-only, no private keys required. Use this first to discover available positions and assets. No token needed: pass any wallet address (public on-chain data). Limited to 12 position reads per minute per IP.",
        inputSchema: {
            type: "object",
            properties: {
                wallet: {
                    type: "string",
                    description: "Solana wallet public key (base58, 32-44 chars)",
                },
            },
            required: ["wallet"],
        },
    },
    lp_add_quote: {
        name: "lp_add_quote",
        description: "Get a quote for adding liquidity to a position. Estimates swap routes (Jupiter), price impact, output amounts, and immediate resale gap. Verifies NFT ownership, pool state, and balance. Read-only. Quotes expire quickly (configured TTL). Failure modes: insufficient balance, high price impact (>5%), resale floor breach, quote expiration, pool state changes.",
        inputSchema: {
            type: "object",
            properties: {
                wallet: {
                    type: "string",
                    description: "Wallet public key",
                },
                positionMint: {
                    type: "string",
                    description: "Position NFT mint address (from positions_list)",
                },
                inputMint: {
                    type: "string",
                    description: "Input asset mint address (from positions_list assets)",
                },
                inputKind: {
                    type: "string",
                    enum: ["native", "token"],
                    description: "Asset kind: 'native' for SOL, 'token' for SPL tokens",
                },
                amount: {
                    type: "string",
                    description: "Amount in token units (e.g. '1.5' for 1.5 SOL)",
                },
                resaleFloorBps: {
                    type: "number",
                    description: "Minimum resale ratio in basis points (9500-10000, default 9900 = 1% max loss). Conservative immediate-resale protection.",
                    default: 9900,
                },
                slippageToleranceBps: {
                    type: "number",
                    description: "Add-liquidity price tolerance in basis points (0-500, multiple of 10, default 100 = 1%). Liquidity is sized so the pool price may drift this much before execution; the unused reserve stays in the wallet. Jupiter swap slippage stays fixed at 0.5%.",
                    default: 100,
                },
            },
            required: ["wallet", "positionMint", "inputMint", "inputKind", "amount"],
        },
    },
    lp_add_prepare: {
        name: "lp_add_prepare",
        description: "Prepare an unsigned, fully-simulated transaction for adding liquidity. Returns base64-encoded transaction for signing, HMAC permit, and summary. The server NEVER holds private keys. Transaction must be signed by the user/agent wallet. Includes: full simulation, 1232-byte limit check, Jupiter swap + Raydium increase_liquidity_v2, short-lived permit. Failure modes: same as lp_add_quote, plus simulation failure, size limit, blockhash expiry. After signing, use lp_add_submit.",
        inputSchema: {
            type: "object",
            properties: {
                wallet: {
                    type: "string",
                    description: "Wallet public key",
                },
                positionMint: {
                    type: "string",
                    description: "Position NFT mint address",
                },
                inputMint: {
                    type: "string",
                    description: "Input asset mint address",
                },
                inputKind: {
                    type: "string",
                    enum: ["native", "token"],
                    description: "Asset kind: 'native' or 'token'",
                },
                amount: {
                    type: "string",
                    description: "Amount in token units",
                },
                resaleFloorBps: {
                    type: "number",
                    description: "Resale floor in basis points (9500-10000, default 9900)",
                    default: 9900,
                },
                slippageToleranceBps: {
                    type: "number",
                    description: "Add-liquidity price tolerance in basis points (0-500, multiple of 10, default 100)",
                    default: 100,
                },
            },
            required: ["wallet", "positionMint", "inputMint", "inputKind", "amount"],
        },
    },
    lp_compound_quote: {
        name: "lp_compound_quote",
        description: "Get a quote for compounding a position (harvest fees/rewards, swap to ratio, reinvest). Returns expected liquidity increase, swap plan, simulation results. Verifies position eligibility. Read-only. Phase one: rejects third reward tokens (no verifiable swap path). Failure modes: ineligible position, third reward token, insufficient harvested fees for minimum liquidity unit, swap plan failure.",
        inputSchema: {
            type: "object",
            properties: {
                wallet: {
                    type: "string",
                    description: "Wallet public key",
                },
                positionMint: {
                    type: "string",
                    description: "Position NFT mint address",
                },
                sourceSignatures: {
                    type: "array",
                    items: { type: "string" },
                    description: "Optional: prior harvest transaction signatures to merge (max 3)",
                    maxItems: 3,
                },
            },
            required: ["wallet", "positionMint"],
        },
    },
    lp_compound_prepare: {
        name: "lp_compound_prepare",
        description: "Prepare an unsigned compound transaction. Returns base64 transaction, permit, and summary. Same safety as lp_add_prepare: full simulation, HMAC permit, no private keys. After signing, use lp_compound_submit.",
        inputSchema: {
            type: "object",
            properties: {
                wallet: {
                    type: "string",
                    description: "Wallet public key",
                },
                positionMint: {
                    type: "string",
                    description: "Position NFT mint address",
                },
                sourceSignatures: {
                    type: "array",
                    items: { type: "string" },
                    description: "Optional: prior harvest signatures (max 3)",
                    maxItems: 3,
                },
            },
            required: ["wallet", "positionMint"],
        },
    },
    lp_add_submit: {
        name: "lp_add_submit",
        description: "Submit a signed add-liquidity transaction. Re-verifies HMAC permit, re-reads on-chain state, re-simulates, then broadcasts. Pass signedTransaction plus every field of submitArgs from the lp_add_prepare response, unchanged. Failure modes: permit mismatch, state changed (liquidity, balance, NFT), expired (time or blockhash), simulation failure. Returns transaction signature on success.",
        inputSchema: {
            type: "object",
            properties: {
                signedTransaction: {
                    type: "string",
                    description: "Base64-encoded signed transaction",
                },
                unsignedTransaction: {
                    type: "string",
                    description: "Base64 prepared transaction from lp_add_prepare. Pass this when the wallet rewrote the message (Phantom Lighthouse / ComputeBudget).",
                },
                permit: {
                    type: "string",
                    description: "HMAC permit from lp_add_prepare",
                },
                wallet: {
                    type: "string",
                    description: "Wallet public key",
                },
                selection: {
                    type: "object",
                    properties: {
                        positionMint: { type: "string" },
                        inputMint: { type: "string" },
                        inputKind: { type: "string", enum: ["native", "token"] },
                    },
                    required: ["positionMint", "inputMint", "inputKind"],
                },
                requested: {
                    type: "string",
                    description: "Requested amount from summary",
                },
                expectedLiquidity: {
                    type: "string",
                    description: "Expected liquidity from summary",
                },
                startingLiquidity: {
                    type: "string",
                    description: "Starting liquidity from summary",
                },
                floorBps: {
                    type: "number",
                    description: "Resale floor basis points",
                },
                expiresAt: {
                    type: "number",
                    description: "Expiry timestamp (ms) from summary",
                },
                lastValidBlockHeight: {
                    type: "number",
                    description: "Block height from summary",
                },
                rangeSide: {
                    type: "string",
                    enum: ["below", "inside", "above"],
                    description: "Position range side from summary",
                },
                startingBalances: {
                    type: "object",
                    properties: {
                        input: { type: "string" },
                        a: { type: "string" },
                        b: { type: "string" },
                    },
                    required: ["input", "a", "b"],
                },
            },
            required: [
                "signedTransaction",
                "permit",
                "wallet",
                "selection",
                "requested",
                "expectedLiquidity",
                "startingLiquidity",
                "floorBps",
                "expiresAt",
                "lastValidBlockHeight",
                "rangeSide",
                "startingBalances",
            ],
        },
    },
    lp_compound_submit: {
        name: "lp_compound_submit",
        description: "Submit a signed compound transaction. Re-verifies permit and summary, then broadcasts. Returns signature on success. Same safety as lp_add_submit.",
        inputSchema: {
            type: "object",
            properties: {
                signedTransaction: {
                    type: "string",
                    description: "Base64-encoded signed transaction",
                },
                unsignedTransaction: {
                    type: "string",
                    description: "Base64 prepared transaction from lp_compound_prepare. Pass this when the wallet rewrote the message (Phantom Lighthouse / ComputeBudget).",
                },
                permit: {
                    type: "string",
                    description: "HMAC permit from lp_compound_prepare",
                },
                wallet: {
                    type: "string",
                    description: "Wallet public key",
                },
                summary: {
                    type: "object",
                    description: "Complete summary object from lp_compound_prepare response, unchanged (bound by the permit)",
                },
            },
            required: ["signedTransaction", "permit", "wallet", "summary"],
        },
    },
    lp_open_quote: {
        name: "lp_open_quote",
        description: "Quote opening a NEW Raydium CLMM position in a pool (no existing NFT). Input SOL/USDC/pool token, amount, and a price range (presets tight ±0.05% / standard ±0.3% / wide ±1%, or custom minPrice/maxPrice in B per 1 A). Returns expected A/B after Jupiter swap-to-ratio, tick-aligned range, in/out-of-range, price impact, refundable vs non-refundable SOL rent (NFT + tick arrays), and Token-2022/freeze flags. Fails clearly on insufficient balance, >5% impact, transfer-fee/freeze, or unfunded tick arrays the wallet cannot pay. Read-only.",
        inputSchema: {
            type: "object",
            properties: {
                wallet: { type: "string", description: "Wallet public key" },
                poolId: { type: "string", description: "Raydium CLMM pool id (from pools_list)" },
                inputMint: { type: "string", description: "\"SOL\" or \"USDC\" (resolved to So11111111111111111111111111111111111111112 / EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v), or a mint address in the pool" },
                inputKind: { type: "string", enum: ["native", "token"], description: "'native' for SOL, 'token' otherwise" },
                amount: { type: "string", description: "Amount in token units (e.g. '1.5')" },
                rangePreset: {
                    type: "string",
                    enum: ["tight", "standard", "wide", "custom"],
                    description: "Default standard (±0.3% around current B-per-A price)",
                    default: "standard",
                },
                minPrice: { type: "string", description: "Custom range min price (B per 1 A), required if rangePreset=custom" },
                maxPrice: { type: "string", description: "Custom range max price (B per 1 A), required if rangePreset=custom" },
                resaleFloorBps: {
                    type: "number",
                    description: "Minimum resale ratio in basis points (9500-10000, default 9900)",
                    default: 9900,
                },
                slippageToleranceBps: {
                    type: "number",
                    description: "Open-position price tolerance in basis points (0-500, default 100). Jupiter swap slippage stays 0.5%.",
                    default: 100,
                },
            },
            required: ["wallet", "poolId", "inputMint", "inputKind", "amount"],
        },
    },
    lp_open_prepare: {
        name: "lp_open_prepare",
        description: "Prepare an unsigned, fully-simulated transaction that opens a new CLMM position. Prefer passing nftMint from an agent-held Keypair so the server never signs: wallet signs first, then add the mint signature on the wallet-returned tx and call lp_open_submit. Without nftMint, open signUrl: the sign page generates the mint in the browser, re-prepares, wallet signs first, then the mint (the returned tx is a preview only). HMAC permit, summary, signUrl. 1232-byte limit, fresh blockhash, full simulation. Not lp_add_submit — this tx has two required signers.",
        inputSchema: {
            type: "object",
            properties: {
                wallet: { type: "string", description: "Wallet public key" },
                poolId: { type: "string", description: "Raydium CLMM pool id" },
                inputMint: { type: "string", description: "Input asset mint, or \"SOL\" / \"USDC\"" },
                inputKind: { type: "string", enum: ["native", "token"] },
                amount: { type: "string", description: "Amount in token units" },
                rangePreset: {
                    type: "string",
                    enum: ["tight", "standard", "wide", "custom"],
                    default: "standard",
                },
                minPrice: { type: "string" },
                maxPrice: { type: "string" },
                resaleFloorBps: { type: "number", default: 9900 },
                slippageToleranceBps: { type: "number", default: 100 },
                nftMint: {
                    type: "string",
                    description: "Client-generated position NFT mint public key. Prefer this so the server never signs. Omit only for the MCP signUrl fallback.",
                },
            },
            required: ["wallet", "poolId", "inputMint", "inputKind", "amount"],
        },
    },
    lp_open_submit: {
        name: "lp_open_submit",
        description: "Submit a signed open-position transaction. Re-verifies HMAC permit, re-reads pool/balances, re-simulates (sigVerify true, including the NFT-mint partial signature), then broadcasts. Pass signedTransaction plus permit, wallet, and the complete summary from lp_open_prepare, unchanged. If the wallet rewrote the message (Phantom Lighthouse / ComputeBudget), also pass unsignedTransaction from prepare. Returns signature and the new positionMint.",
        inputSchema: {
            type: "object",
            properties: {
                signedTransaction: { type: "string", description: "Base64-encoded signed transaction" },
                unsignedTransaction: { type: "string", description: "Base64 prepared transaction from lp_open_prepare. Pass this when the wallet rewrote the message (Phantom Lighthouse / ComputeBudget)." },
                permit: { type: "string", description: "HMAC permit from lp_open_prepare" },
                wallet: { type: "string", description: "Wallet public key" },
                summary: {
                    type: "object",
                    description: "Complete summary object from lp_open_prepare, unchanged (bound by the permit)",
                },
            },
            required: ["signedTransaction", "permit", "wallet", "summary"],
        },
    },
    tx_status: {
        name: "tx_status",
        description: "Finality of one Solana transaction signature. No token needed. Use it after a wallet that broadcasts by itself (e.g. Phantom MCP solana_send) sends a transaction prepared here, instead of a submit_* tool. status: finalized | confirmed | failed (landed, but failed on-chain) | pending (ask again in a few seconds) | expired (never landed and its blockhash expired: safe to prepare again) | unknown (not seen yet and no lastValidBlockHeight given). One status lookup per call; poll no faster than every 2 seconds. Read-only.",
        inputSchema: {
            type: "object",
            properties: {
                signature: { type: "string", description: "Base58 transaction signature (64 bytes) returned by the wallet" },
                lastValidBlockHeight: { type: "number", description: "lastValidBlockHeight from the prepare result (summary). With it, a signature Solana never saw is reported as pending until the blockhash expires, then expired." },
                commitment: { type: "string", enum: ["confirmed", "finalized"], default: "confirmed", description: "confirmed (default) reports a landed transaction as soon as the cluster confirms it; finalized waits for finalization." },
            },
            required: ["signature"],
        },
    },
    list_base_stock_pools: {
        name: "list_base_stock_pools",
        description: "List Coinbase tokenized-stock pools on Base mainnet (Aerodrome Slipstream and Uniswap v4) quoted in USDC, USDT, WETH, ETH or cbBTC. Each row has the token, venue, pool id, on-chain fee tier, TVL and 24h volume (labelled 24h). A moving Aerodrome fee is labelled current fee, and a Uniswap v4 LP fee is labelled current. A pool is included only when GeckoTerminal's coingecko id is a Coinbase tokenized stock and, when the Base read succeeds, the on-chain symbol matches. Fees not guaranteed. Read-only. No wallet or token needed.",
        inputSchema: {
            type: "object",
            properties: {
                token: { type: "string", description: "Optional ticker filter, e.g. NVDAc or wdcc. Case-insensitive, including BRK.Bc" },
                minTvlUsd: { type: "number", description: "Minimum TVL in USD. Default 1000" },
            },
            required: [],
        },
    },
    suggest_range: {
        name: "suggest_range",
        description: "Suggest a price range for one verified Base stock pool from cached hourly closes. Tight, Standard and Wide cover 50%, 80% and 95% of US-session closes over 7d (default) or 30d. The label reads \"In range X% of the past 7 days\" (or 30 days). US market off-hours and stale Chainlink NAV hours are excluded and counted. Optional priceMin and priceMax return that custom range's coverage. Pass a pool id or a ticker such as wdcc. Fees not guaranteed. Read-only. No wallet or token needed. A range from past closes, not a promise of future fees. as_of is the ISO time the hourly candles were fetched. When live candles miss, last-good closes may still produce status ready: stale is true, degraded and reason explain that the figures may be out of date, and as_of is that last fetch. status unavailable means no series could be served; reason and degraded say why.",
        inputSchema: {
            type: "object",
            properties: {
                poolId: { type: "string", description: "Pool address, 32-byte Uniswap v4 pool id, or a stock ticker such as NVDAc" },
                window: { type: "string", enum: ["7d", "30d"], default: "7d", description: "Hourly-close window. Default 7d" },
                priceMin: { type: "number", description: "Custom range lower price, quote per 1 base. Set with priceMax" },
                priceMax: { type: "number", description: "Custom range upper price, quote per 1 base. Set with priceMin" },
            },
            required: ["poolId"],
        },
    },
    build_add_liquidity_tx: {
        name: "build_add_liquidity_tx",
        description: "Prepare an unsigned Uniswap v4 PositionManager add-liquidity transaction (MINT_POSITION and SETTLE_PAIR via modifyLiquidities, plus Permit2 approval steps) for a Base stock pool or the Base Sepolia Stock Hours Hook pool. Returns to, data, value, chainId and a summary. Nothing is signed or broadcast. Base mainnet (8453) is refused. Base Sepolia (84532) can be signed by the caller's own wallet. When sqrtPriceX96 is omitted, the current price is read from the pool's slot0. Refuses when the request country is US. Fees not guaranteed.",
        inputSchema: {
            type: "object",
            properties: {
                chainId: { type: "number", enum: [8453, 84532], description: "84532 Base Sepolia, the chain a wallet may sign. 8453 is refused." },
                poolId: { type: "string", description: "32-byte Uniswap v4 pool id" },
                recipient: { type: "string", description: "Address that receives the position" },
                amount0: { type: "string", description: "token0 maximum in base units. 0 is allowed when amount1 is positive." },
                amount1: { type: "string", description: "token1 maximum in base units. 0 is allowed when amount0 is positive." },
                tickLower: { type: "number", description: "Range lower tick. Set with tickUpper, or pass prices instead." },
                tickUpper: { type: "number", description: "Range upper tick. Set with tickLower." },
                priceLower: { type: "number", description: "Range lower price, token1 per 1 token0. Set with priceUpper." },
                priceUpper: { type: "number", description: "Range upper price, token1 per 1 token0. Set with priceLower." },
                sqrtPriceX96: { type: "string", description: "Current sqrt price as Q64.96. When omitted, the server reads the pool's slot0." },
                slippageBps: { type: "number", description: "Price band in basis points for amount0Max and amount1Max. Default is 50." },
                deadline: { type: "number", description: "Unix deadline. Default is one hour from now." },
                currency0: { type: "string", description: "Pool key currency0. Required unless poolId is the Stock Hours Hook pool." },
                currency1: { type: "string" },
                fee: { type: "number", description: "Uniswap fee as uint24, or 8388608 for a dynamic fee." },
                tickSpacing: { type: "number" },
                hooks: { type: "string" },
            },
            required: ["chainId", "poolId", "recipient", "amount0", "amount1"],
        },
    },
} satisfies Record<string, Tool>;
export type ToolName = keyof typeof TOOL_DEFINITIONS;
type ToolAnnotations = NonNullable<Tool["annotations"]>;
/** Reads saved SoFinance pool snapshots only: no wallet, no chain call on the hosted server. */
const SNAPSHOT_READ: ToolAnnotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
/** Reads chain state / quotes routes; changes nothing. */
const CHAIN_READ: ToolAnnotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };
/** Builds and simulates an unsigned transaction and a sign link; nothing moves until the wallet signs. */
const PREPARE: ToolAnnotations = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };
/** Broadcasts a wallet-signed transaction: funds move and it cannot be undone. */
const SUBMIT: ToolAnnotations = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true };
/** MCP tool annotations (hints for clients and directories; never a security boundary). */
const TOOL_ANNOTATIONS = {
    pools_list: SNAPSHOT_READ,
    pool_get_range_apr: SNAPSHOT_READ,
    positions_list: CHAIN_READ,
    position_get_range_status: CHAIN_READ,
    position_get_performance: CHAIN_READ,
    lp_add_quote: CHAIN_READ,
    lp_compound_quote: CHAIN_READ,
    lp_open_quote: CHAIN_READ,
    lp_add_prepare: PREPARE,
    lp_compound_prepare: PREPARE,
    lp_open_prepare: PREPARE,
    lp_withdraw_prepare: PREPARE,
    lp_add_submit: SUBMIT,
    lp_compound_submit: SUBMIT,
    lp_open_submit: SUBMIT,
    lp_withdraw_submit: SUBMIT,
    tx_status: CHAIN_READ,
    list_base_stock_pools: CHAIN_READ,
    suggest_range: CHAIN_READ,
    build_add_liquidity_tx: PREPARE,
} as const satisfies Record<ToolName, ToolAnnotations>;
/** Read-only tools over the site's saved pool snapshot (no wallet, no chain call). */
export const SNAPSHOT_TOOL_NAMES = ["pools_list", "pool_get_range_apr"] as const satisfies readonly ToolName[];
/** Tools the remote server answers without a bearer token. Mirrors dispatch `access`. */
/** Chain reads by wallet address or position mint: public on-chain data, like the site's portfolio. */
export const POSITION_READ_TOOL_NAMES = ["positions_list", "position_get_range_status", "position_get_performance"] as const satisfies readonly ToolName[];
export const PUBLIC_TOOL_NAMES = [...SNAPSHOT_TOOL_NAMES, ...POSITION_READ_TOOL_NAMES, "tx_status", "list_base_stock_pools", "suggest_range", "build_add_liquidity_tx"] as const satisfies readonly ToolName[];
/** "a", "a and b", "a, b and c". */
export function formatToolNames(names: readonly string[]): string {
    return names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}
/** Human-readable `title` for each tool (MCP 2025-06-18 Tool.title; clients and directories show it). */
const TOOL_TITLES = {
    pools_list: "List same-stock pools",
    pool_get_range_apr: "7-day range APR for a pool",
    positions_list: "List wallet positions",
    position_get_range_status: "Position range status",
    position_get_performance: "Position performance",
    lp_open_quote: "Quote new position",
    lp_open_prepare: "Prepare new position",
    lp_open_submit: "Submit new position",
    lp_add_quote: "Quote add liquidity",
    lp_add_prepare: "Prepare add liquidity",
    lp_add_submit: "Submit add liquidity",
    lp_compound_quote: "Quote fee compound",
    lp_compound_prepare: "Prepare fee compound",
    lp_compound_submit: "Submit fee compound",
    lp_withdraw_prepare: "Prepare withdrawal",
    lp_withdraw_submit: "Submit withdrawal",
    tx_status: "Transaction status",
    list_base_stock_pools: "List Base stock pools",
    suggest_range: "Suggest a stock range",
    build_add_liquidity_tx: "Prepare a Base add",
} as const satisfies Record<ToolName, string>;
/**
 * Pre-0.3 names (PR-5 rename). Still callable as hidden aliases: not in tools/list, resolved to the new tool by
 * dispatch, logged as `alias_used: true` in `mcp_tool_called`. Kept until after ETHGlobal (12/7); removed only after
 * 14 consecutive days of alias_used = 0 (PM raises it).
 */
export const TOOL_ALIASES = {
    list_rwa_pairs: "pools_list",
    get_pool_range_apr: "pool_get_range_apr",
    list_positions: "positions_list",
    get_position_range_status: "position_get_range_status",
    get_position_performance: "position_get_performance",
    quote_open_position: "lp_open_quote",
    prepare_open_position: "lp_open_prepare",
    submit_open_position: "lp_open_submit",
    quote_add_liquidity: "lp_add_quote",
    prepare_transaction: "lp_add_prepare",
    submit_signed_transaction: "lp_add_submit",
    quote_compound: "lp_compound_quote",
    prepare_compound_transaction: "lp_compound_prepare",
    submit_compound_transaction: "lp_compound_submit",
    prepare_withdraw: "lp_withdraw_prepare",
    submit_withdraw: "lp_withdraw_submit",
} as const satisfies Record<string, ToolName>;
export type McpSurface = "http" | "stdio";
const HTTP_ORDER = ["lp_withdraw_prepare", "lp_withdraw_submit", "position_get_performance", "position_get_range_status", "pools_list", "pool_get_range_apr", "positions_list", "lp_add_quote", "lp_add_prepare", "lp_compound_quote", "lp_compound_prepare", "lp_add_submit", "lp_compound_submit", "lp_open_quote", "lp_open_prepare", "lp_open_submit", "tx_status", "list_base_stock_pools", "suggest_range", "build_add_liquidity_tx"] as const satisfies readonly ToolName[];
const STDIO_ORDER: readonly ToolName[] = [
    ...HTTP_ORDER.filter(name => name !== "lp_compound_submit"),
    "lp_compound_submit",
];
// Preserve the existing stdio wording; changing discovery text is a separate contract change.
const STDIO_OPEN_DEFINITION = {
    ...TOOL_DEFINITIONS.lp_open_quote,
    inputSchema: {
        ...TOOL_DEFINITIONS.lp_open_quote.inputSchema,
        properties: {
            ...TOOL_DEFINITIONS.lp_open_quote.inputSchema.properties,
            resaleFloorBps: {
                ...TOOL_DEFINITIONS.lp_open_quote.inputSchema.properties.resaleFloorBps,
                description: "Minimum conservative immediate-resale ratio in basis points (9500-10000, default 9900). Agents must pass this explicitly to override the default floor.",
            },
        },
    },
} satisfies Tool;
/** Annotations of a known tool (analytics reads readOnlyHint/destructiveHint); undefined for an unknown name. */
export function toolAnnotations(name: string): ToolAnnotations | undefined {
    return Object.hasOwn(TOOL_ANNOTATIONS, name) ? TOOL_ANNOTATIONS[name as keyof typeof TOOL_ANNOTATIONS] : undefined;
}
/** Return detached metadata so callers cannot mutate another transport's definitions. */
export function listToolDefinitions(surface: McpSurface): Tool[] {
    const order = surface === "http" ? HTTP_ORDER : STDIO_ORDER;
    return order.map(name => structuredClone({
        ...(surface === "stdio" && name === "lp_open_quote" ? STDIO_OPEN_DEFINITION : TOOL_DEFINITIONS[name]),
        title: TOOL_TITLES[name],
        annotations: TOOL_ANNOTATIONS[name],
    }));
}
