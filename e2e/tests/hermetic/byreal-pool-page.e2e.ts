// Opens the Byreal SPCX/SPCXx pool page from the hermetic fixtures (no RPC, no indexer).
import { mkdirSync, readFileSync } from "node:fs";
import { expect, test } from "../fixtures";
import { installLayoutMocks } from "../../support/layout-mocks";

const RANGE_APR = JSON.parse(readFileSync(new URL("../../support/fixtures/pool-range-apr.json", import.meta.url), "utf8")) as Record<string, unknown>;

const BYREAL_POOL = "7u3Sxhz2dpBTk7P9fgsnTeHA1rv2Es5R5rewaW7iNJnN";
const BYREAL_CARD = `[data-pool="solana:${BYREAL_POOL}"]`;
const SHOTS = "/opt/cursor/artifacts";

test.describe("Byreal pool page", () => {
  const unmocked = new Set<string>();
  test.beforeEach(async ({ context, wallet }) => {
    unmocked.clear();
    // Client navigation to /pools preloads a stylesheet that Next then drops. The load still returns 200, and the
    // dropped link rejects with the error Event (same class of rejection as the blocked font import in j10).
    await context.addInitScript(() => {
      window.addEventListener("unhandledrejection", (event) => {
        const reason = event.reason;
        const target = reason instanceof Event ? reason.target : null;
        if (target instanceof HTMLLinkElement) event.preventDefault();
      });
    });
    await installLayoutMocks(context, wallet.address, unmocked);
    // Cards on /pools ask every venue for a range estimate. One captured payload stands in for each, so a
    // venue without a saved series still answers instead of a 503.
    await context.route("**/api/protocol-pools/range-apr**", async (route) => {
      const url = new URL(route.request().url());
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ...RANGE_APR, poolId: url.searchParams.get("poolId") }),
      });
    });
  });
  test.afterEach(() => {
    expect([...unmocked], "API reads with no hermetic answer").toEqual([]);
  });

  test("opens /pools/spcx-spcxx-byreal with Calculate, Open, and the deposit inputs", async ({ page }) => {
    mkdirSync(SHOTS, { recursive: true });
    await page.setViewportSize({ width: 1280, height: 900 });

    // Homepage top pools and the /pools list both include this pool (over the $5k floor, its own protocol).
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const homeCard = page.getByTestId("top-pools").locator(BYREAL_CARD);
    await expect(homeCard).toBeVisible({ timeout: 20_000 });
    await expect(homeCard).toContainText("Byreal");
    await expect(homeCard).toContainText("SPCXx/SPCX");

    await page.goto("/pools", { waitUntil: "domcontentloaded" });
    const listCard = page.getByTestId("pools-cards").locator(BYREAL_CARD);
    await listCard.scrollIntoViewIfNeeded();
    await expect(listCard).toBeVisible();
    await expect(listCard).toContainText("Byreal");
    await expect(listCard).toContainText("SPCXx/SPCX");

    await page.goto("/pools/spcx-spcxx-byreal", { waitUntil: "domcontentloaded" });
    const heading = page.getByRole("heading", { level: 1 });
    await expect(heading).toContainText("Byreal");
    await expect(heading).toContainText("SPCXx / SPCX");
    await expect(page.getByRole("link", { name: "Open position in SPCXx / SPCX" })).toBeVisible();
    await expect(page.getByRole("link", { name: /Calculate for SPCXx \/ SPCX/ })).toBeVisible();
    await expect(page.getByText("7d APR")).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/byreal-pool-page-1280.png`, fullPage: true });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `${SHOTS}/byreal-pool-page-390.png`, fullPage: true });

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.getByRole("link", { name: /Calculate for SPCXx \/ SPCX/ }).click();
    const dialog = page.getByTestId("pool-page-plan-dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(/%/);
    await page.getByRole("dialog", { name: /Fee estimate/ }).getByRole("button", { name: "Close" }).click();
    await expect(dialog).toHaveCount(0);

    await page.getByRole("link", { name: "Open position in SPCXx / SPCX" }).click();
    await expect(page).toHaveURL(new RegExp(`openPool=${BYREAL_POOL}`));
    // Same Create position sheet the other registry venues use (OpenPositionForm + the registry deposit fields).
    const modal = page.getByRole("dialog", { name: /Create position/ });
    await expect(modal).toBeVisible();
    await expect(modal).toContainText("Byreal");
    await expect(modal.locator("#registry-open-amount")).toBeVisible();
    const options = modal.locator("#registry-open-token option");
    await expect(options).toHaveCount(5);
    const symbols = (await options.allTextContents()).map((label) => label.split("·")[0]!.trim());
    expect(symbols).toEqual(expect.arrayContaining(["SPCX", "SPCXx", "USDC", "USDT", "SOL"]));
  });
});