// The core page scenarios: the three verdicts, the evidence behind a verdict,
// the what-if on line 1, and reset.
import { test, expect } from "@playwright/test";

test.beforeEach(async ({ page, request }) => {
  const r = await request.post("/api/reset", { headers: { "x-before-send": "1" } });
  expect(r.ok()).toBe(true);
  await page.goto("/");
  await expect(page.getByTestId("verdict-1")).toBeVisible();
});

test("the quote says what is at stake before it is sent", async ({ page }) => {
  await expect(page.getByTestId("stakes")).toHaveText(
    "Of 19 hours on this quote: 6 were promised free, 10 can be charged, 3 need an answer first.",
  );
  await page.getByTestId("remove-NAMES-new-dashboard").click();
  await expect(page.getByTestId("stakes")).toHaveText(
    "Of 19 hours on this quote: 10 can be charged, 9 need an answer first.",
  );
});

test("the quote shows the three verdicts", async ({ page }) => {
  await expect(page.getByTestId("verdict-1")).toHaveText("NO CHARGE");
  await expect(page.getByTestId("verdict-2")).toHaveText("CHARGE");
  await expect(page.getByTestId("verdict-3")).toHaveText("ASK");
  await expect(page.getByTestId("line-3")).toContainText("Has the client approved the SMS quote (Q-3)?");
});

test("the evidence pane shows the exact sentence that decides line 1, highlighted", async ({ page }) => {
  const evidence = page.getByTestId("evidence");
  await expect(evidence.locator("mark").first()).toHaveText("Once it's live, tweaks to the final design are on us");
  await expect(evidence).toContainText("M-0712");
  await expect(evidence).toContainText("Internal notes never decide a line");
  await expect(evidence).toContainText("Sam Ortiz, internal note, 22 Sep 2026");
  await expect(evidence).not.toContainText("internal, internal note");
  await expect(page.getByTestId("evidence-graph").locator("canvas").first()).toBeVisible();
});

test("line 2 shows the accepted clause and the price approval", async ({ page }) => {
  await page.getByTestId("line-2").click();
  const evidence = page.getByTestId("evidence");
  await expect(evidence.locator("mark").first()).toHaveText("Editing the listing is not included.");
  await expect(evidence).toContainText("Approved, go ahead with the listing editing for USD 250.");
  await expect(evidence).toContainText("This draft was never sent, so it promises nothing.");
});

test("removing the 'new dashboard' name link turns line 1 into ASK, and Restore brings it back", async ({ page }) => {
  await page.getByTestId("remove-NAMES-new-dashboard").click();
  const result = page.getByTestId("what-if-result");
  await expect(result).toContainText("Without that link this line is ASK");
  await expect(result).toContainText('"new dashboard" no longer leads to Clinic dashboard');
  await expect(page.getByTestId("verdict-1")).toContainText("ASK");
  await expect(page.getByTestId("line-1")).toContainText('Is "new dashboard" the same item as Clinic dashboard?');
  // The other lines are re-checked too and do not change.
  await expect(page.getByTestId("verdict-2")).toHaveText("CHARGE");
  await page.getByRole("button", { name: "Restore" }).click();
  await expect(page.getByTestId("verdict-1")).toHaveText("NO CHARGE");
});

test("Reset demo returns the page to the starting answers", async ({ page }) => {
  await page.getByTestId("line-2").click();
  await page.getByTestId("remove-ACCEPTED-SA-1").click();
  await expect(page.getByTestId("verdict-2")).toContainText("ASK");
  await page.getByTestId("reset").click();
  await expect(page.getByTestId("verdict-2")).toHaveText("CHARGE");
  await expect(page.getByTestId("verdict-1")).toHaveText("NO CHARGE");
});

test("during a what-if the evidence pane shows the line as it stands without the link", async ({ page }) => {
  await page.getByTestId("line-2").click();
  const evidence = page.getByTestId("evidence");
  await expect(evidence).toContainText("accepted by Mara Quinn");
  await page.getByTestId("remove-ACCEPTED-SA-1").click();
  await expect(page.getByTestId("what-if-banner")).toContainText(
    '"Service agreement, phase one" was accepted by the client in M-0610',
  );
  await expect(evidence).not.toContainText("accepted by Mara Quinn");
  await expect(evidence).toContainText("sent but not accepted");
  await page.getByRole("button", { name: "Restore" }).click();
  await expect(page.getByTestId("what-if-banner")).toHaveCount(0);
  await expect(evidence).toContainText("accepted by Mara Quinn");
});

test("without the name link, the pane no longer claims the name leads to the item", async ({ page }) => {
  const evidence = page.getByTestId("evidence");
  await expect(evidence).toContainText("which the project history links to Clinic dashboard");
  await page.getByTestId("remove-NAMES-new-dashboard").click();
  await expect(evidence).toContainText('The line uses the name "new dashboard", but nothing links that name to a deliverable.');
  await expect(evidence).not.toContainText("which the project history links to Clinic dashboard");
  await expect(page.getByTestId("what-if-result")).toBeInViewport();
});

test("on a short screen the pinned quote never runs past the window", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.getByTestId("remove-NAMES-new-dashboard").click();
  await expect(page.getByTestId("what-if-result")).toBeVisible();
  const sheet = await page.getByRole("region", { name: "Draft quote Q-DEMO" }).boundingBox();
  expect(sheet!.height).toBeLessThanOrEqual(720 - 16);
  await page.getByTestId("line-3").scrollIntoViewIfNeeded();
  await expect(page.getByTestId("verdict-3")).toBeInViewport();
});

test("line 3's question shows where the conversation stands: the client has not replied", async ({ page }) => {
  await page.getByTestId("line-3").click();
  const stands = page.getByTestId("where-it-stands");
  await expect(stands).toContainText("Sam Ortiz wrote last, on 1 Oct 2026; no reply from the client yet.");
  await expect(stands).toContainText("Still thinking about Q-3.");
  await expect(stands).toContainText("Just checking in on Q-3.");
  // Stepping back on the timeline shortens the thread to what had been said by then.
  await page.getByTestId("moment-2026-09-20").click();
  await expect(page.getByTestId("where-it-stands")).toContainText("The client wrote last: Mara Quinn, on 9 Sep 2026.");
});
