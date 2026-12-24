import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";

test.use({
  baseURL: "http://127.0.0.1:4175",
  trace: "off",
  screenshot: "off",
  viewport: { width: 375, height: 800 },
});
test("Planner distinguishes interrupted search from proven coverage without booking", async ({
  page,
  baseURL,
}) => {
  expect(baseURL).toBe("http://127.0.0.1:4175");
  const call = async (data: object) => {
    const r = await page.request.post("/api/workspace", {
      data,
      headers: { Origin: baseURL! },
    });
    expect(r.ok()).toBeTruthy();
    return r.json();
  };
  const { workspace: w } = await call({
    action: "register",
    organization: "Synthetic matching",
    name: "Demo Planner",
    password: randomUUID(),
  });
  const snapshot = await call({
    action: "create",
    actorId: w.actor.id,
    sessionTag: w.sessionTag,
    title: "Sample review",
    role: "write",
    source: "Demo source",
    evidence: "Demo evidence",
  });
  const ws = snapshot.workspace;
  const rows = Array.from({ length: 10 }, (_, i) => i);
  ws.items = rows.map((i) => ({
    ...ws.items[0],
    id: "item" + i,
    title: "Sample " + i,
  }));
  ws.members.push(
    ...[...rows, 10, 11].map((i) => ({
      id: "peer" + i,
      name: "Peer " + i,
      role: "reviewer",
    })),
  );
  ws.members.push({
    id: "suspended",
    name: "Paused reviewer",
    role: "reviewer",
  });
  ws.suspendedReviewerIds = ["suspended"];
  const start = (Math.floor(Date.now() / 1800000) + 3) * 1800000;
  ws.members.push({
    id: "calendar",
    name: "Calendar reviewer",
    role: "reviewer",
  });
  ws.items.push({
    ...ws.items[0],
    id: "reserved",
    title: "Direct booking",
    assignedReviewer: "calendar",
  });
  ws.availability = [
    {
      uid: "calendar",
      revision: 1,
      checkedAt: Date.now(),
      starts: [start, start + 1800000],
    },
  ];
  let writes = 0;
  await page.route("**/api/workspace", async (route) => {
    if (route.request().postDataJSON()?.action === "state")
      return route.fulfill({ json: snapshot });
    writes++;
    return route.abort();
  });
  await page.goto("/#workspace");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await expect(
    page.getByRole("option", { name: "Paused reviewer" }),
  ).toHaveCount(0);
  await page.getByText("Book a reviewer", { exact: true }).click();
  const direct = page.locator('select[name="start"]');
  await direct.selectOption(String(start));
  ws.availability[0].starts.shift();
  ws.availability[0].revision++;
  await button("Refresh").click();
  await expect(direct.locator("option")).toHaveCount(2);
  await expect(direct).toHaveValue("");
  expect(
    await direct.evaluate((el: HTMLSelectElement) => el.validity.valueMissing),
  ).toBe(true);
  await button("Plan reviews").click();
  await expect(page.getByLabel("Available Paused reviewer")).toHaveCount(0);
  const windowChoice = page.getByLabel("Review window", { exact: true });
  await windowChoice.selectOption({ index: 2 });
  for (const i of rows)
    await page.getByLabel("Select Sample " + i, { exact: true }).check();
  const preview = button("Preview assignments");
  await expect(preview).toBeDisabled();
  for (const i of rows)
    await page.getByLabel("Available Peer " + i, { exact: true }).check();
  await preview.click();
  await expect(page.getByText(/A full match may still exist/)).toBeVisible();
  await expect(button("Confirm and book")).toHaveCount(0);
  await expect(page.getByText(/Unmatched/)).toHaveCount(0);
  await button("Run full search").click();
  await expect(page.locator(".match-meter .paired")).toHaveCount(10);
  await expect(button("Confirm and book")).toBeVisible();
  await expect(button("Run full search")).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByLabel("Select Sample 9", { exact: true }).uncheck();
  await expect(button("Confirm and book")).toHaveCount(0);
  await page.getByLabel("Select Sample 8", { exact: true }).uncheck();
  for (const i of [10, 11])
    await page.getByLabel("Available Peer " + i, { exact: true }).check();
  await preview.click();
  await expect(page.getByText(/Experience coverage may improve/)).toBeVisible();
  await expect(button("Confirm and book")).toBeVisible();
  await button("Run full search").click();
  await expect(page.getByText(/Experience check complete/)).toBeVisible();
  await page.route("**/review.worker-*.js", (route) => route.abort(), {
    times: 1,
  });
  await preview.click();
  await expect(page.getByText(/Search interrupted/)).toBeVisible();
  await expect(button("Confirm and book")).toHaveCount(0);
  await button("Run full search").click();
  await windowChoice.selectOption({ index: 3 });
  await expect(page.locator(".ws-planner-preview")).toHaveCount(0);
  await expect(preview).toBeDisabled();
  expect(writes).toBe(0);
});
