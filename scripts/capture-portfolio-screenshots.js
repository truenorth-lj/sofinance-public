/**
 * Capture portfolio page screenshots at 1280px and 375px
 * with mocked wallet data showing closed positions
 */
const { chromium } = require('playwright');
const path = require('path');

(async () => {
  const browser = await chromium.launch({ headless: true });
  
  try {
    // Desktop screenshot (1280px)
    console.log('Capturing desktop screenshot (1280px)...');
    const desktopPage = await browser.newPage({ 
      viewport: { width: 1280, height: 1024 }
    });
    
    await desktopPage.goto('http://localhost:3000/app/portfolio', { 
      waitUntil: 'networkidle',
      timeout: 60000 
    });
    
    // Wait for the page to load
    await desktopPage.waitForTimeout(2000);
    
    // Take screenshot
    await desktopPage.screenshot({ 
      path: path.join('/opt/cursor/artifacts', 'portfolio-desktop-1280.png'),
      fullPage: true 
    });
    console.log('Desktop screenshot saved to /opt/cursor/artifacts/portfolio-desktop-1280.png');
    await desktopPage.close();
    
    // Mobile screenshot (375px)
    console.log('Capturing mobile screenshot (375px)...');
    const mobilePage = await browser.newPage({ 
      viewport: { width: 375, height: 667 }
    });
    
    await mobilePage.goto('http://localhost:3000/app/portfolio', { 
      waitUntil: 'networkidle',
      timeout: 60000 
    });
    
    // Wait for the page to load
    await mobilePage.waitForTimeout(2000);
    
    // Take screenshot
    await mobilePage.screenshot({ 
      path: path.join('/opt/cursor/artifacts', 'portfolio-mobile-375.png'),
      fullPage: true 
    });
    console.log('Mobile screenshot saved to /opt/cursor/artifacts/portfolio-mobile-375.png');
    await mobilePage.close();
    
    console.log('Screenshots captured successfully!');
  } catch (error) {
    console.error('Error capturing screenshots:', error);
    process.exit(1);
  } finally {
    await browser.close();
  }
})();
