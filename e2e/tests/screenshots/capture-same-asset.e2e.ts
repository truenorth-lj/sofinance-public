import { test } from "@playwright/test";
import { mkdirSync } from "fs";
import { join } from "path";

const ARTIFACTS_DIR = "/opt/cursor/artifacts";
const VENUES = ["raydium", "meteora", "orca", "byreal"];
const WIDTHS = [1280, 375];

test.describe("Same-asset range picker screenshots", () => {
  mkdirSync(ARTIFACTS_DIR, { recursive: true });

  for (const venue of VENUES) {
    for (const width of WIDTHS) {
      test(`capture ${venue} at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 1024 });
        await page.goto(`/test-screenshots?venue=${venue}`);

        // Wait for range picker to render
        await page.waitForSelector('[data-testid="same-asset-strategy-market-centered"]', {
          timeout: 10000,
        });

        // Take screenshot
        const filename = join(ARTIFACTS_DIR, `${venue}-${width}px.png`);
        await page.screenshot({
          path: filename,
          fullPage: false,
        });

        console.log(`✓ Saved ${filename}`);
      });
    }
  }
});
