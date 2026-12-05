import { describe, expect, it } from "vitest";
import { GECKOTERMINAL_ATTRIBUTION } from "@sofinance/engine/protocols/uniswap-v4/market-data";
import { chromeMessages } from "@/i18n/chrome";
import { GECKO_TERMINAL_ATTRIBUTION_URL, isGeckoTerminalAprState, isGeckoTerminalVolume, dailySeriesUsesGeckoTerminal } from "./gecko-attribution";

describe("GeckoTerminal attribution", () => {
  it("matches the univ4 payload object (one wording, one link)", () => {
    expect(GECKOTERMINAL_ATTRIBUTION).toEqual({
      text: `${chromeMessages("en").attribution.onChainProvidedBy} GeckoTerminal`,
      url: GECKO_TERMINAL_ATTRIBUTION_URL,
    });
  });

  it("credits GeckoTerminal candle volume only", () => {
    expect(isGeckoTerminalVolume("geckoterminal-daily")).toBe(true);
    expect(isGeckoTerminalVolume("meteora-datapi-daily")).toBe(false);
    expect(isGeckoTerminalVolume("protocol-7d")).toBe(false);
    expect(isGeckoTerminalVolume("raydium-7d")).toBe(false);
    expect(isGeckoTerminalVolume(undefined)).toBe(false);
    expect(isGeckoTerminalAprState({ status: "ready", volumeSource: "geckoterminal-daily" })).toBe(true);
    expect(isGeckoTerminalAprState({ status: "ready", volumeSource: "meteora-datapi-daily" })).toBe(false);
    expect(isGeckoTerminalAprState({ status: "ready" })).toBe(false);
    expect(isGeckoTerminalAprState({ status: "missing" })).toBe(false);
    expect(dailySeriesUsesGeckoTerminal(["https://api.geckoterminal.com/api/v2/networks/solana/pools/{pool}/ohlcv/day (USD volume)"])).toBe(true);
    expect(dailySeriesUsesGeckoTerminal(["https://api-v3.raydium.io/pools/info/ids"])).toBe(false);
    expect(dailySeriesUsesGeckoTerminal([])).toBe(false);
  });
});
