import { expect, type Browser, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";

const output = path.join(__dirname, ".output");

/** The two presenter accounts created by the backend's seed_showcase command. */
export const PRIYA = "owner.demo@scarletmail.rutgers.edu";
export const JORDAN = "joiner.demo@scarletmail.rutgers.edu";

function codesFor(email: string) {
  const log = readFileSync(path.join(output, "backend.log"), "utf8");
  return [...log.matchAll(/sign-in code: (\d{6})\r?\nFrom: .*\r?\nTo: (\S+)/g)]
    .filter(([, , to]) => to === email)
    .map(([, code]) => code);
}

/** Signs in through the login form, reading the emailed code from the backend's console output. */
export async function signIn(page: Page, email: string, startAt = "/login") {
  const already = codesFor(email).length;
  await page.goto(startAt);
  await page.getByLabel("Rutgers email").fill(email);
  await page.getByRole("button", { name: "Continue with Rutgers Email" }).click();
  await expect(page.getByLabel("Verification code")).toBeVisible();
  await expect.poll(() => codesFor(email).length).toBeGreaterThan(already);
  await page.getByLabel("Verification code").fill(codesFor(email).at(-1)!);
  await page.getByRole("button", { name: "Verify & Sign In" }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

/** A separate browser profile, so two students can be signed in at once. */
export async function newStudent(browser: Browser, email: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, email);
  return page;
}

export async function screenshot(page: Page, name: string) {
  await page.screenshot({ path: path.join(output, "screenshots", `${name}.png`), fullPage: true });
}

/** Fails when the page is wider than the screen, which shows as sideways scrolling on a phone. */
export async function expectNoSidewaysScroll(page: Page) {
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(extra).toBeLessThanOrEqual(0);
}
