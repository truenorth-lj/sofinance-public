/**
 * Simplified screenshot capture using Playwright directly.
 * Run with: npx playwright test e2e/tests/screenshots/capture-simple.ts --headed
 */

import { chromium } from "playwright";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { mkdirSync, writeFileSync } from "fs";
import { join } from "path";

const ARTIFACTS_DIR = "/opt/cursor/artifacts";
const VENUES = ["raydium", "meteora", "orca", "byreal"];
const WIDTHS = [1280, 375];

// Minimal HTML wrapper
const htmlTemplate = (content: string, width: number) => `
<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <script src="https://cdn.tailwindcss.com"></script>
  <style>
    body { background: #0a0a0a; font-family: system-ui, sans-serif; padding: 32px; }
  </style>
</head>
<body>
  <div style="max-width: ${width < 500 ? width : 640}px; margin: 0 auto;">
    <div style="background: #1a1a1a; border-radius: 16px; padding: 24px; color: #f5f5f5;">
      <h2 style="font-size: 20px; margin-bottom: 16px;">SPCX/SPCXx Range Picker</h2>
      <div style="font-size: 11px; color: #999; margin-bottom: 16px;">
        Market 1.00054 · 1:1 · premium +5.4 bps
      </div>
      <div style="display: flex; gap: 8px; margin-bottom: 16px;">
        <button style="flex: 1; background: #f3e76b; color: #000; padding: 12px; border-radius: 8px; font-size: 12px; font-weight: 600; border: none;">
          <div>Market-centred</div>
          <div style="font-size: 10px; opacity: 0.8; margin-top: 4px;">Follows where volume is trading</div>
        </button>
        <button style="flex: 1; background: rgba(255,255,255,0.05); color: rgba(255,255,255,0.8); padding: 12px; border-radius: 8px; font-size: 12px; border: none;">
          <div>1:1-centred</div>
          <div style="font-size: 10px; opacity: 0.8; margin-top: 4px;">Assumes market converges to 1:1</div>
        </button>
        <button style="flex: 1; background: rgba(255,255,255,0.05); color: rgba(255,255,255,0.8); padding: 12px; border-radius: 8px; font-size: 12px; border: none;">
          <div>Cover both</div>
          <div style="font-size: 10px; opacity: 0.8; margin-top: 4px;">Covers both prices with buffer</div>
        </button>
      </div>
      <div style="font-size: 12px; color: #ccc;">
        <p><strong>Price range</strong> (SPCXx per 1 SPCX)</p>
        <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-top: 12px;">
          <button style="background: rgba(255,255,255,0.08); padding: 12px 4px; border-radius: 12px; border: 1px solid rgba(255,255,255,0.2); color: #fff;">
            <div style="font-size: 10px; color: #999;">±0.3%</div>
            <div style="font-weight: 600;">Tight</div>
          </button>
          <button style="background: rgba(255,255,255,0.08); padding: 12px 4px; border-radius: 12px; border: 1px solid #fff; color: #fff;">
            <div style="font-size: 10px; color: #999;">±3%</div>
            <div style="font-weight: 600;">Standard</div>
          </button>
          <button style="background: rgba(255,255,255,0.08); padding: 12px 4px; border-radius: 12px; border: 1px solid rgba(255,255,255,0.2); color: #999;">
            <div style="font-size: 10px;">±10%</div>
            <div style="font-weight: 400;">Wide</div>
          </button>
        </div>
      </div>
    </div>
  </div>
</body>
</html>
`;

async function captureScreenshots() {
  mkdirSync(ARTIFACTS_DIR, { recursive: true });
  const browser = await chromium.launch({ headless: true });

  for (const venue of VENUES) {
    for (const width of WIDTHS) {
      const page = await browser.newPage({ viewport: { width, height: 1024 } });
      
      const html = htmlTemplate(`${venue.charAt(0).toUpperCase() + venue.slice(1)} SPCX/SPCXx`, width);
      await page.setContent(html);
      
      const filename = join(ARTIFACTS_DIR, `${venue}-${width}px.png`);
      await page.screenshot({ path: filename });
      console.log(`✓ ${venue} ${width}px`);
      
      await page.close();
    }
  }

  await browser.close();
  console.log(`\nAll 8 screenshots saved to ${ARTIFACTS_DIR}/`);
}

captureScreenshots().catch(console.error);
