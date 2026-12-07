import { chromium } from "playwright";
import { join } from "path";

async function takeScreenshots() {
  const browser = await chromium.launch({ headless: true });
  
  // Desktop screenshot (1280px wide)
  const desktopContext = await browser.newContext({
    viewport: { width: 1280, height: 1200 },
    recordVideo: undefined,
  });
  const desktopPage = await desktopContext.newPage();
  
  console.log("Navigating to portfolio page (desktop)...");
  await desktopPage.goto("http://localhost:3000/en?view=portfolio", { 
    waitUntil: "networkidle",
    timeout: 60000 
  });
  
  // Wait for portfolio content to load
  await desktopPage.waitForTimeout(3000);
  
  // Wait for content to load
  await desktopPage.waitForTimeout(2000);
  
  // Take desktop screenshot
  const desktopPath = join(process.cwd(), "portfolio-desktop-1280.png");
  await desktopPage.screenshot({ 
    path: desktopPath,
    fullPage: false,
  });
  console.log(`Desktop screenshot saved: ${desktopPath}`);
  
  await desktopContext.close();
  
  // Mobile screenshot (375px wide)
  const mobileContext = await browser.newContext({
    viewport: { width: 375, height: 812 },
    recordVideo: undefined,
  });
  const mobilePage = await mobileContext.newPage();
  
  console.log("Navigating to portfolio page (mobile)...");
  await mobilePage.goto("http://localhost:3000/en?view=portfolio", { 
    waitUntil: "networkidle",
    timeout: 60000 
  });
  
  // Wait for portfolio content to load
  await mobilePage.waitForTimeout(3000);
  
  // Wait for content to load
  await mobilePage.waitForTimeout(2000);
  
  // Take mobile screenshot
  const mobilePath = join(process.cwd(), "portfolio-mobile-375.png");
  await mobilePage.screenshot({ 
    path: mobilePath,
    fullPage: false,
  });
  console.log(`Mobile screenshot saved: ${mobilePath}`);
  
  await mobileContext.close();
  await browser.close();
  
  console.log("\nScreenshots complete!");
  console.log(`Desktop: ${desktopPath}`);
  console.log(`Mobile: ${mobilePath}`);
}

takeScreenshots().catch(console.error);
