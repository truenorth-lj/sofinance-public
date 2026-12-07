import { chromium } from "playwright";
import { writeFileSync } from "fs";

const POOLS = [
  { venue: "raydium", id: "DUzBLHZ5RZdftPuWVijsvjupndogRM1adGJpsR7YTJro", name: "Raydium SPCX/SPCXx" },
  { venue: "meteora", id: "5pw5tNUaZJpUCnYjZ1V3gd7XkLbrb4zA9pir4LFph2mj", name: "Meteora SPCX/SPCXx" },
  { venue: "orca", id: "F4nKWCptpuhXPhCaFFyWsiqNsUvVd6xVaE4HKpxmUADm", name: "Orca SPCX/SPCXx" },
  { venue: "byreal", id: "7u3Sxhz2dpBTk7P9fgsnTeHA1rv2Es5R5rewaW7iNJnN", name: "Byreal SPCX/SPCXx" },
];

const WIDTHS = [1280, 375];

async function captureScreenshots() {
  const browser = await chromium.launch({ headless: true });
  
  for (const { venue, id, name } of POOLS) {
    for (const width of WIDTHS) {
      const context = await browser.newContext({
        viewport: { width, height: 1024 },
      });
      const page = await context.newPage();
      
      try {
        // Navigate to pool page
        const url = `http://localhost:3000/app/pools/${id}`;
        console.log(`Capturing ${name} at ${width}px...`);
        await page.goto(url, { waitUntil: "networkidle", timeout: 30000 });
        
        // Wait for and click "Create position" button
        await page.click('button:has-text("Create position")', { timeout: 10000 });
        
        // Wait for modal to open and range picker to load
        await page.waitForSelector('[data-testid="open-position-modal"]', { timeout: 10000 });
        await page.waitForTimeout(2000);
        
        // Take screenshot
        const filename = `/opt/cursor/artifacts/${venue}-${width}px.png`;
        await page.screenshot({ path: filename, fullPage: false });
        console.log(`✓ Saved ${filename}`);
      } catch (error) {
        console.error(`✗ Failed ${name} at ${width}px:`, error.message);
      } finally {
        await context.close();
      }
    }
  }
  
  await browser.close();
}

captureScreenshots().catch(console.error);
