import { chromium } from "@playwright/test";
import { mkdirSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const htmlPath = "/opt/cursor/artifacts/capture-screenshots.html";
const outputDir = "/opt/cursor/artifacts";

const VENUES = ["raydium", "meteora", "orca", "byreal"];
const WIDTHS = [1280, 375];

async function main() {
  mkdirSync(outputDir, { recursive: true });
  const browser = await chromium.launch({ headless: true });

  for (const venue of VENUES) {
    for (const width of WIDTHS) {
      const page = await browser.newPage({ viewport: { width, height: 1024 } });
      await page.goto(`file://${htmlPath}?venue=${venue}`);
      
      const filename = join(outputDir, `${venue}-${width}px.png`);
      await page.screenshot({ path: filename, fullPage: false });
      console.log(`✓ ${venue} ${width}px`);
      
      await page.close();
    }
  }

  await browser.close();
  console.log(`\n✓ All 8 screenshots saved to ${outputDir}/`);
}

main().catch(console.error);
