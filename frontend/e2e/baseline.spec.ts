import { expect, test } from "@playwright/test";
import { JORDAN, PRIYA, newStudent, screenshot } from "./helpers";

test("baseline: the pages the team already built", async ({ browser }) => {
  const priya = await newStudent(browser, PRIYA);
  for (const path of ["/", "/profile", "/posts", "/posts/new", "/requests", "/opportunities"]) {
    await priya.goto(path);
    await priya.waitForLoadState("networkidle");
    await screenshot(priya, `before-priya${path.replaceAll("/", "-")}`);
  }
  const jordan = await newStudent(browser, JORDAN);
  await jordan.goto("/opportunities");
  await jordan.getByRole("link", { name: /View details for Campus Dining/ }).click();
  await expect(jordan.getByRole("heading", { name: "Campus Dining Wait Times" })).toBeVisible();
  await jordan.waitForLoadState("networkidle");
  await screenshot(jordan, "before-jordan-detail");
  await jordan.setViewportSize({ width: 390, height: 844 });
  await screenshot(jordan, "before-jordan-detail-phone");
  await jordan.goto("/opportunities");
  await jordan.waitForLoadState("networkidle");
  await screenshot(jordan, "before-jordan-browse-phone");
});
