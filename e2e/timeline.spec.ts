// The timeline replays the project: the quote checked as of each moment a fact
// took effect, with that fact named, and a way back to the quote's own date.
import { test, expect } from "@playwright/test";

test.beforeEach(async ({ page, request }) => {
  const r = await request.post("/api/reset", { headers: { "x-before-send": "1" } });
  expect(r.ok()).toBe(true);
  await page.goto("/");
  await expect(page.getByTestId("verdict-1")).toBeVisible();
});

test("the timeline shows one moment per fact and starts on the quote's date", async ({ page }) => {
  const timeline = page.getByTestId("timeline");
  await expect(timeline).toBeVisible();
  await expect(timeline.getByRole("button", { name: /^2 Oct 2026:/ })).toBeVisible();
  await expect(page.getByTestId("as-of")).toContainText("5 Oct 2026");
});

test("stepping back to 14 Aug shows the answers as they stood then, and why", async ({ page }) => {
  await page.getByTestId("moment-2026-08-14").click();
  await expect(page.getByTestId("as-of")).toContainText("14 Aug 2026");
  await expect(page.getByTestId("moment-fact")).toContainText(
    'Sam Ortiz tells the client: "If you approve the SMS quote (Q-3) we\'ll do the WhatsApp template tweak free."',
  );
  await expect(page.getByTestId("verdict-1")).toHaveText("ASK");
  // Nobody had used the name "new dashboard" yet: the checker does not know it.
  await expect(page.getByTestId("line-1")).toContainText("Closest: Clinic dashboard.");
  await expect(page.getByTestId("verdict-2")).toHaveText("ASK");
  await expect(page.getByTestId("verdict-3")).toHaveText("ASK");
  await expect(page.getByTestId("line-3")).toContainText("Has the client approved the SMS quote (Q-3)?");
});

test("the moment the dashboard got its new name, line 1 becomes NO CHARGE", async ({ page }) => {
  await page.getByTestId("moment-2026-09-20").click();
  await expect(page.getByTestId("moment-fact")).toContainText('"new dashboard" becomes a name for Clinic dashboard');
  await expect(page.getByTestId("moment-fact")).toContainText("Line 1: ASK to NO CHARGE");
  await expect(page.getByTestId("verdict-1")).toHaveText("NO CHARGE");
  await page.getByRole("button", { name: "Earlier" }).click();
  await expect(page.getByTestId("verdict-1")).toHaveText("ASK");
  await page.getByRole("button", { name: "Later" }).click();
  await expect(page.getByTestId("verdict-1")).toHaveText("NO CHARGE");
});

test("back to the quote's date restores today's answers", async ({ page }) => {
  await page.getByTestId("moment-2026-06-10").click();
  await expect(page.getByTestId("verdict-2")).toHaveText("ASK");
  await page.getByTestId("as-of-quote-date").click();
  await expect(page.getByTestId("as-of")).toContainText("5 Oct 2026");
  await expect(page.getByTestId("verdict-1")).toHaveText("NO CHARGE");
  await expect(page.getByTestId("verdict-2")).toHaveText("CHARGE");
  await expect(page.getByTestId("verdict-3")).toHaveText("ASK");
});

test("a what-if runs as of the chosen moment", async ({ page }) => {
  await page.getByTestId("moment-2026-10-02").click();
  await page.getByTestId("line-2").click();
  await page.getByTestId("remove-ACCEPTED-SA-1").click();
  await expect(page.getByTestId("what-if-result")).toContainText("Without that link this line is ASK");
  await expect(page.getByTestId("verdict-2")).toContainText("ASK");
});

test("on a phone-width screen nothing runs past the right edge", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByTestId("verdict-1")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(390);
  await expect(page.getByTestId("as-of-quote-date")).toBeInViewport();
});

test("narrowing a desktop window to phone width leaves nothing past the right edge, and the graph refits", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(page.getByTestId("verdict-1")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator('[data-testid="evidence-graph"] canvas').first()).toBeAttached();
  for (const width of [600, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    // The drawing is resized to its box, not left at the wider size.
    await expect
      .poll(() =>
        page.evaluate(() => {
          const box = document.querySelector('[data-testid="evidence-graph"]')!;
          const canvas = box.querySelector("canvas")!;
          return canvas.getBoundingClientRect().width <= box.getBoundingClientRect().width + 1;
        }),
      )
      .toBe(true);
  }
});
