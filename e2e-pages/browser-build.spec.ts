// The browser build: the engine runs in the tab on Relate compiled to
// WebAssembly. Same answers as the server build, and no request ever goes to
// a server API.
import { test, expect, type Page } from "@playwright/test";

let apiCalls: string[] = [];
let graphLoads = 0;

test.beforeEach(async ({ page }) => {
  apiCalls = [];
  graphLoads = 0;
  page.on("request", (r) => {
    const path = new URL(r.url()).pathname;
    if (/\/(api|mcp)\b/.test(path)) apiCalls.push(r.url());
    if (path.endsWith("/store.json")) graphLoads += 1;
  });
  await page.goto("./");
  await expect(page.getByTestId("verdict-1")).toHaveText("NO CHARGE", { timeout: 45_000 });
});

test.afterEach(() => {
  expect(apiCalls).toEqual([]);
});

async function verdicts(page: Page) {
  return [await page.getByTestId("verdict-1").innerText(), await page.getByTestId("verdict-2").innerText(), await page.getByTestId("verdict-3").innerText()];
}

test("loads the project graph once", async ({ page }) => {
  await expect(page.getByTestId("timeline")).toBeVisible();
  expect(graphLoads).toBe(1);
});

test("checks the quote in the tab, on the committed graph", async ({ page }) => {
  expect(await verdicts(page)).toEqual(["NO CHARGE", "CHARGE", "ASK"]);
  await expect(page.getByTestId("footer")).toContainText("the graph it loaded has the committed store's hash");
  await expect(page.getByTestId("evidence").locator("mark").first()).toHaveText("Once it's live, tweaks to the final design are on us");
});

test("a what-if removes a link, re-checks, and Restore brings the answer back", async ({ page }) => {
  await page.getByTestId("remove-NAMES-new-dashboard").click();
  await expect(page.getByTestId("what-if-result")).toContainText("Without that link this line is ASK");
  await expect(page.getByTestId("verdict-2")).toHaveText("CHARGE");
  await page.getByRole("button", { name: "Restore" }).click();
  await expect(page.getByTestId("verdict-1")).toHaveText("NO CHARGE");
});

test("the timeline replays the project in the tab", async ({ page }) => {
  await page.getByTestId("moment-2026-08-14").click();
  await expect(page.getByTestId("verdict-1")).toHaveText("ASK");
  await expect(page.getByTestId("line-3")).toContainText("Has the client approved the SMS quote (Q-3)?");
  await page.getByTestId("as-of-quote-date").click();
  await expect(page.getByTestId("verdict-1")).toHaveText("NO CHARGE");
  await expect(page.getByTestId("verdict-2")).toHaveText("CHARGE");
  await expect(page.getByTestId("verdict-3")).toHaveText("ASK");
});

test("Reset demo reloads the graph and the starting answers", async ({ page }) => {
  await page.getByTestId("line-2").click();
  await page.getByTestId("remove-ACCEPTED-SA-1").click();
  await expect(page.getByTestId("verdict-2")).toContainText("ASK");
  await page.getByTestId("reset").click();
  await expect(page.getByTestId("verdict-2")).toHaveText("CHARGE");
  await expect(page.getByTestId("footer")).toContainText("the graph it loaded has the committed store's hash");
});

test("a line of your own is checked in the tab", async ({ page }) => {
  await page.getByRole("button", { name: "Let staff edit the Google listing hours" }).click();
  await expect(page.getByTestId("verdict-try")).toHaveText("ASK");
  await page.getByTestId("try-text").fill("Online booking page");
  await page.getByTestId("try-kind").selectOption("new_feature");
  await page.getByTestId("try-touches").uncheck();
  await page.getByTestId("try-check").click();
  await expect(page.getByTestId("verdict-try")).toHaveText("ASK");
});

test("the hosted build never charges other work on the listing-editing approval", async ({ page }) => {
  for (const text of ["Permanently delete the Google listing", "Publish edits to the Google listing for USD 2500"]) {
    await page.getByTestId("try-text").fill(text);
    await page.getByTestId("try-kind").selectOption("new_feature");
    await page.getByTestId("try-touches").check();
    await page.getByTestId("try-check").click();
    await expect(page.getByTestId("try-result")).toContainText(text);
    await expect(page.getByTestId("verdict-try")).toHaveText("ASK");
  }
});

test("the hosted build asks to split a line that bundles new work with promised work", async ({ page }) => {
  await page.getByTestId("try-text").fill("Adjust Design v4 spacing and build a new booking system");
  await page.getByTestId("try-check").click();
  await expect(page.getByTestId("verdict-try")).toHaveText("ASK");
  await expect(page.getByTestId("try-result")).toContainText("This line holds more than one piece of work");
});
