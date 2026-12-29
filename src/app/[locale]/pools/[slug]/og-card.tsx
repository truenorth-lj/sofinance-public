import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { publicPoolOgCard, PUBLIC_POOL_OG_SIZE } from "@/lib/public-pool-og";
import type { PublicPoolRecord } from "@/lib/public-pools";

const CANVAS = "#0b0b0b";
const CHAR = "#151514";
const CREAM = "#f4f0e6";
const SMOKE = "#98948b";
const LEMON = "#f3e76b";
const MINT = "#84e9c5";

const fontDir = join(process.cwd(), "src/lib/og-fonts");

async function ogFonts() {
  const [hostRegular, hostSemi, geistRegular, geistMedium] = await Promise.all([
    readFile(join(fontDir, "HostGrotesk-Regular.ttf")),
    readFile(join(fontDir, "HostGrotesk-SemiBold.ttf")),
    readFile(join(fontDir, "GeistMono-Regular.ttf")),
    readFile(join(fontDir, "GeistMono-Medium.ttf")),
  ]);
  return [
    { name: "Host Grotesk", data: hostRegular, style: "normal" as const, weight: 400 as const },
    { name: "Host Grotesk", data: hostSemi, style: "normal" as const, weight: 600 as const },
    { name: "Geist Mono", data: geistRegular, style: "normal" as const, weight: 400 as const },
    { name: "Geist Mono", data: geistMedium, style: "normal" as const, weight: 500 as const },
  ];
}

export async function renderPublicPoolOgImage(record: PublicPoolRecord): Promise<ImageResponse> {
  const card = publicPoolOgCard(record);
  const fonts = await ogFonts();
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          background: CANVAS,
          color: CREAM,
          fontFamily: "Host Grotesk",
          padding: 48,
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            width: "100%",
            height: "100%",
            background: CHAR,
            borderRadius: 28,
            padding: "48px 56px",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div style={{ display: "flex", fontSize: 28, fontWeight: 600, letterSpacing: -0.4 }}>SoFinance</div>
            <div style={{ display: "flex", color: SMOKE, fontSize: 22 }}>{card.chainVenue}</div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            <div style={{ display: "flex", fontSize: 64, fontWeight: 600, letterSpacing: -1.4, lineHeight: 1.05 }}>{card.pair}</div>
            {card.aprValue ? (
              <div style={{ display: "flex", alignItems: "flex-end", gap: 20 }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <div style={{ display: "flex", color: LEMON, fontSize: 22, fontWeight: 600 }}>{card.aprLabel}</div>
                  <div style={{ display: "flex", fontFamily: "Geist Mono", fontSize: 84, fontWeight: 500, color: MINT, lineHeight: 1 }}>
                    {card.aprValue}
                  </div>
                  <div style={{ display: "flex", color: SMOKE, fontSize: 22 }}>{card.aprBasis}</div>
                </div>
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ display: "flex", color: SMOKE, fontSize: 22 }}>{card.fallbackLabel}</div>
                <div style={{ display: "flex", fontFamily: "Geist Mono", fontSize: 48, color: CREAM }}>{card.fallbackValue}</div>
              </div>
            )}
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ display: "flex", color: SMOKE, fontSize: 20 }}>TVL</div>
              <div style={{ display: "flex", fontFamily: "Geist Mono", fontSize: 32 }}>{card.tvl}</div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 8 }}>
              <div style={{ display: "flex", color: CREAM, fontSize: 22 }}>{card.performanceFee}</div>
              <div style={{ display: "flex", color: SMOKE, fontSize: 22 }}>{card.disclaimer}</div>
            </div>
          </div>
        </div>
      </div>
    ),
    { ...PUBLIC_POOL_OG_SIZE, fonts },
  );
}
