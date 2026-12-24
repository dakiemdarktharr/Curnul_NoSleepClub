import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

test.use({
  trace: "off",
  screenshot: "off",
  video: "off",
  locale: "en-US",
  viewport: { width: 375, height: 812 },
});

test("Pilot unlock needs a fresh independent approval, even from a stale tab", async ({
  page,
  browser,
}) => {
  const origin = "http://127.0.0.1:43175";
  const review = await browser.newPage({
    locale: "en-US",
    viewport: { width: 320, height: 900 },
  });
  const post = async (p: Page, data: object) => {
    const resp = await p.request.post(origin + "/api/workspace", {
      headers: { Origin: origin },
      data,
      maxRedirects: 0,
    });
    expect(resp.ok()).toBe(true);
    return resp.json();
  };
  const button = (p: Page, name: string) =>
    p.getByRole("button", { name, exact: true });
  async function accept(p: Page, name: string) {
    p.once("dialog", (d) => d.accept());
    await button(p, name).click();
  }
  const open = async (p: Page) => p.goto(origin + "/#workspace");
  try {
    const { workspace: w } = await post(page, {
      action: "register",
      organization: "Pilot example",
      name: "Sample owner",
      password: randomUUID(),
    });
    const { invite } = await post(page, {
      action: "invite",
      role: "reviewer",
      actorId: w.actor.id,
      sessionTag: w.sessionTag,
    });
    const { workspace: reviewer } = await post(review, {
      action: "join",
      invite,
      name: "Sample reviewer",
      password: randomUUID(),
    });
    await open(page);
    await button(page, "Members").click();
    const reviewerContext = {
      actorId: reviewer.actor.id,
      sessionTag: reviewer.sessionTag,
    };
    const {
      workspace: { assessment },
    } = await post(review, { ...reviewerContext, action: "assessment" });
    const vote = await post(review, {
      ...reviewerContext,
      action: "labelCase",
      caseRevision: assessment.caseRevision,
      id: assessment.cases[0].id,
      decision: "same",
      clause: 1,
    });
    expect(vote.workspace.reviewImpact).toBeUndefined();
    const person = page
      .locator(".member-access")
      .filter({ hasText: "Sample reviewer" });
    const remove = person.getByRole("button", { name: "Remove", exact: true });
    const stale = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/workspace") &&
        r.request().postDataJSON()?.action === "remove",
    );
    page.once("dialog", (d) => d.accept());
    await remove.click();
    const response = await stale;
    expect(response.status()).toBe(409);
    expect((await response.json()).error).toBe("STALE_VERSION");
    const totals = page.locator(".team-review-activity");
    await expect(totals.locator("dd")).toHaveText(["1", "0"]);
    await expect(person.locator(".team-review-activity")).toHaveCount(0);
    await expect(totals).not.toContainText("Sample reviewer");
    await expect(
      page.getByText(/Membership or review activity changed/),
    ).toBeVisible();
    await accept(page, "Lock sharing and downloads");
    await expect(button(page, "Request unlock")).toBeVisible();
    await expect(button(page, "Unlock sharing and downloads")).toHaveCount(0);
    await accept(page, "Request unlock");
    await expect(button(page, "Cancel request")).toBeVisible();
    let warning = "";
    page.once("dialog", async (d) => {
      warning = d.message();
      await d.dismiss();
    });
    await remove.click();
    expect(warning).toContain("unlocked votes");
    expect(warning).toContain("cancels the pending unlock request");
    expect(warning).toContain("last eligible approver");
    await expect(button(page, "Cancel request")).toBeVisible();
    await review.clock.setFixedTime(new Date(Date.now() + 2 * 86400000));
    await open(review);
    await expect(button(review, "Approve unlock")).toBeVisible();
    expect(
      await review.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await accept(page, "Cancel request");
    await expect(button(page, "Request unlock")).toBeVisible();
    const attempt = review.waitForResponse(
      (r) =>
        r.url().endsWith("/api/workspace") &&
        r.request().postDataJSON()?.action === "pilotDecision",
    );
    await accept(review, "Approve unlock");
    expect((await (await attempt).json()).error).toBe("STALE_VERSION");
    await expect(button(review, "Approve unlock")).toHaveCount(0);
    await expect(review.locator("[data-pilot]")).toBeVisible();
    await accept(page, "Request unlock");
    await expect(button(page, "Cancel request")).toBeVisible();
    await review.reload();
    await accept(review, "Keep locked");
    await expect(button(review, "Approve unlock")).toHaveCount(0);
    await expect(review.locator("[data-pilot]")).toBeVisible();
    await page.reload();
    await button(page, "Members").click();
    await accept(page, "Request unlock");
    await expect(button(page, "Cancel request")).toBeVisible();
    await review.reload();
    await accept(review, "Approve unlock");
    await expect(review.locator("[data-pilot]")).toHaveCount(0);
    await page.reload();
    await button(page, "Members").click();
    await expect(button(page, "Lock sharing and downloads")).toBeVisible();
    await button(page, "Audit log").click();
    for (const label of [
      "Unlock cancelled",
      "Unlock declined",
      "Unlock approved",
      "Revision 7",
    ]) {
      await expect(page.locator(".audit-grid")).toContainText(label);
    }
  } finally {
    await review.close();
  }
});
