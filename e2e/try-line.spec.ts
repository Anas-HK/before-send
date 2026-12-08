// "Try a line of your own": any line, checked against the same graph and
// rules as the quote's lines, with its evidence in the right-hand pane.
import { test, expect } from "@playwright/test";

test.beforeEach(async ({ page, request }) => {
  const r = await request.post("/api/reset", { headers: { "x-before-send": "1" } });
  expect(r.ok()).toBe(true);
  await page.goto("/");
  await expect(page.getByTestId("verdict-1")).toBeVisible();
});

test("the Design v4 example is NO CHARGE, decided by the July promise", async ({ page }) => {
  await page.getByRole("button", { name: "Spacing fixes on the Design v4 screens" }).click();
  await expect(page.getByTestId("verdict-try")).toHaveText("NO CHARGE");
  await page.getByTestId("try-result").click();
  const evidence = page.getByTestId("evidence");
  await expect(evidence).toContainText('The line uses the name "Design v4", which the project history links to Clinic dashboard.');
  await expect(evidence.locator("mark").first()).toHaveText("Once it's live, tweaks to the final design are on us");
  await expect(evidence).toContainText("What-if works on the quote's own lines");
  await expect(page.getByTestId("try-result")).toBeInViewport();
  await expect(evidence).toHaveAttribute("aria-label", "Evidence for your line");
});

test("a typed line no name in the history matches is ASK, with the question", async ({ page }) => {
  await page.getByTestId("try-text").fill("Online booking page");
  await page.getByTestId("try-kind").selectOption("new_feature");
  await page.getByTestId("try-check").click();
  await expect(page.getByTestId("verdict-try")).toHaveText("ASK");
  await expect(page.getByTestId("try-result")).toContainText("Nothing in the project history names it");
});

test("more listing editing cannot be billed twice on the approval line 2 already uses", async ({ page }) => {
  await page.getByRole("button", { name: "Let staff edit the Google listing hours" }).click();
  await expect(page.getByTestId("try-touches")).toBeChecked();
  await expect(page.getByTestId("verdict-try")).toHaveText("ASK");
  await expect(page.getByTestId("try-result")).toContainText("already covers line 2 of this quote");
  await page.getByTestId("try-result").click();
  await expect(page.getByTestId("approval-misfit")).toContainText("one approval pays once");
});

test("a line of your own follows the timeline", async ({ page }) => {
  await page.getByRole("button", { name: "Spacing fixes on the Design v4 screens" }).click();
  await expect(page.getByTestId("verdict-try")).toHaveText("NO CHARGE");
  await page.getByTestId("moment-2026-07-10").click();
  await expect(page.getByTestId("verdict-try")).toHaveText("ASK");
  await page.getByTestId("as-of-quote-date").click();
  await expect(page.getByTestId("verdict-try")).toHaveText("NO CHARGE");
});

test("other work on the listing is not charged on the editing approval: ASK, with the approval shown", async ({ page }) => {
  await page.getByTestId("try-text").fill("Permanently delete the Google listing");
  await page.getByTestId("try-kind").selectOption("new_feature");
  await page.getByTestId("try-touches").check();
  await page.getByTestId("try-check").click();
  await expect(page.getByTestId("verdict-try")).toHaveText("ASK");
  await page.getByTestId("try-result").click();
  const misfit = page.getByTestId("approval-misfit");
  await expect(misfit).toContainText("Approved, go ahead with the listing editing for USD 250.");
  await expect(misfit).toContainText('This approval is for "listing editing", not for this line\'s work.');
});

test("the approved work at another price is a question, not a charge", async ({ page }) => {
  await page.getByTestId("try-text").fill("Publish edits to the Google listing for USD 2500");
  await page.getByTestId("try-kind").selectOption("new_feature");
  await page.getByTestId("try-touches").check();
  await page.getByTestId("try-check").click();
  await expect(page.getByTestId("verdict-try")).toHaveText("ASK");
  await expect(page.getByTestId("try-result")).toContainText("but this line says USD 2500. Which price stands?");
});

test("Reset demo also clears the line of your own", async ({ page }) => {
  await page.getByRole("button", { name: "Online booking page" }).click();
  await expect(page.getByTestId("verdict-try")).toHaveText("ASK");
  await page.getByTestId("reset").click();
  await expect(page.getByTestId("try-text")).toHaveValue("");
  await expect(page.getByTestId("try-result")).toHaveCount(0);
});

test("a line that bundles new work with promised work is ASK, asking to split it, and says how it was checked", async ({ page }) => {
  await page.getByTestId("try-text").fill("Adjust Design v4 spacing and build a new booking system");
  await page.getByTestId("try-check").click();
  await expect(page.getByTestId("verdict-try")).toHaveText("ASK");
  await expect(page.getByTestId("try-result")).toContainText("This line holds more than one piece of work");
  await expect(page.getByTestId("try-checked-as")).toHaveText("your line, checked as design tweak (as you chose)");
  await page.getByTestId("try-result").click();
  await expect(page.getByTestId("evidence")).toContainText("The line holds more than one piece of work");
});
