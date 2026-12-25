import { expect, test, type Page } from "@playwright/test";
import { JORDAN, expectNoSidewaysScroll, newStudent, screenshot, signIn } from "./helpers";

const API = "http://localhost:8000/api";
// Each tag is in the titles of one group of posts, so a search finds just those.
const run = Date.now().toString(36);
const PAGES = `Browsepaging${run}`;
const FILTERS = `Browsefilters${run}`;

type Post = { id: string; title: string };

/** Sends one write to the API as the signed-in student. */
async function send(page: Page, method: "POST" | "PATCH", path: string, data?: object) {
  const { csrf_token } = await (await page.request.get(`${API}/auth/csrf/`)).json();
  const response = await page.request.fetch(`${API}/${path}`, {
    method, data, headers: { "X-CSRFToken": csrf_token },
  });
  expect(response.ok(), await response.text()).toBe(true);
  return response.json();
}

async function publish(page: Page, title: string, fields: object = {}): Promise<Post> {
  const events: { slug: string; is_recruiting: boolean }[] = await (await page.request.get(`${API}/events/`)).json();
  return send(page, "POST", "opportunities/", {
    title,
    opportunity_type: "hackathon",
    event: events.find((event) => event.is_recruiting)?.slug,
    commitment: "full",
    expires_at: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString(),
    roles: [{ role: "mobile-developer" }],
    ...fields,
  });
}

const main = (page: Page) => page.getByRole("main");
const menu = (page: Page) => page.getByRole("navigation", { name: "Main" });
const card = (page: Page, title: string) => page.getByRole("article", { name: title, exact: true });

test.describe("browsing", () => {
  let owner: Page;
  let student: Page;

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(90_000);
    owner = await newStudent(browser, "browse.owner@scarletmail.rutgers.edu");
    student = await newStudent(browser, "browse.student@scarletmail.rutgers.edu");
    await send(owner, "PATCH", "me/", { display_name: "Bo Owner" });
    await send(student, "PATCH", "me/", { display_name: "Sky Student" });
    await publish(owner, `${FILTERS} remote`, {
      location_type: "virtual", commitment: "partial", interests: ["gaming"],
      roles: [{ role: "mobile-developer" }, { role: "designer" }],
      skills: [{ skill: "rust", requirement_type: "required" }, { skill: "figma", requirement_type: "preferred" }],
    });
    await publish(owner, `${FILTERS} campus`, { interests: ["health"] });
    for (let n = 1; n <= 21; n += 1) await publish(owner, `${PAGES} ${n}`);
  });

  test("search and filters narrow the results and stay in the address", async () => {
    await student.goto("/opportunities");
    const search = student.getByRole("searchbox", { name: "Search posts" });
    await search.fill(`  ${FILTERS} `);
    await search.press("Enter");
    await expect(student.getByRole("heading", { name: "2 post matches" })).toBeVisible();
    await expect(student).toHaveURL(new RegExp(`q=${FILTERS}$`));

    const remote = card(student, `${FILTERS} remote`);
    const campus = card(student, `${FILTERS} campus`);
    for (const [label, option] of [
      ["Role", "Designer"], ["Track", "Gaming"], ["Commitment", "Partial availability"], ["Location", "Virtual"], ["Skills", "Rust"],
    ]) {
      const filter = student.getByRole("combobox", { name: label, exact: true });
      await filter.selectOption({ label: option });
      await expect(campus).toBeHidden();
      await expect(remote).toBeVisible();
      await filter.selectOption({ index: 0 });
      await expect(campus).toBeVisible();
    }

    await expect(remote.getByText("Virtual")).toBeVisible();
    await expect(remote.getByText("3 spots left")).toBeVisible();
    await expect(remote.getByText(/^Apply by/)).toBeVisible();
    await expect(remote.getByRole("listitem").filter({ hasText: /^Rust$/ })).toBeVisible();
    await expect(remote.getByText(/You don’t meet every requirement yet/)).toBeVisible();
    await expect(campus.getByText(/You don’t meet every requirement yet/)).toBeHidden();
    await screenshot(student, "browse-search");

    await student.getByRole("combobox", { name: "Role", exact: true }).selectOption({ label: "Designer" });
    await expect(campus).toBeHidden();
    await student.goBack();
    await expect(campus).toBeVisible();
    await student.getByRole("link", { name: `View details for ${FILTERS} campus` }).click();
    await student.getByRole("link", { name: "Back to opportunities" }).click();
    await expect(search).toHaveValue(FILTERS);

    await search.fill("");
    await expect(student).toHaveURL(/\/opportunities$/);
  });

  test("a search with no results offers to clear it", async () => {
    await student.goto("/opportunities?q=zzzzzz&role=designer");
    await expect(student.getByRole("heading", { name: "No posts match" })).toBeVisible();
    await screenshot(student, "browse-no-matches");
    await student.getByRole("button", { name: "Clear search and filters" }).click();
    await expect(student).toHaveURL(/\/opportunities$/);
    await expect(student.getByRole("searchbox", { name: "Search posts" })).toHaveValue("");
    await expect(student.getByRole("article").first()).toBeVisible();
  });

  test("an empty site invites the first post", async () => {
    await student.route(/\/api\/opportunities\/\?/, (route) =>
      route.fulfill({ json: { count: 0, next: null, previous: null, results: [] } }));
    await student.goto("/opportunities");
    await expect(student.getByRole("heading", { name: "No one is recruiting yet" })).toBeVisible();
    await expect(main(student).getByRole("link", { name: "Post an opportunity" })).toHaveAttribute("href", "/posts/new");
    await screenshot(student, "browse-empty");
    await student.unrouteAll();
  });

  test("a failed load can be tried again", async () => {
    await student.route(/\/api\/opportunities\/\?/, (route) => route.abort());
    await student.goto("/opportunities");
    await expect(main(student).getByRole("alert")).toContainText("Could not reach KnightConnect");
    await student.unrouteAll();
    await student.getByRole("button", { name: "Try again" }).click();
    await expect(student.getByRole("article").first()).toBeVisible();
  });

  test("an unknown filter in the address is shown, not hidden", async () => {
    await student.goto("/opportunities?skill=cobol&sort=sideways");
    const skills = student.getByRole("combobox", { name: "Skills", exact: true });
    await expect(skills).toHaveValue("cobol");
    await expect(skills.locator("option", { hasText: "Not available: cobol" })).toBeAttached();
    await expect(student.getByRole("combobox", { name: "Sort" })).toHaveValue("best_match");
    await student.getByRole("button", { name: "Clear Filters" }).click();
    await expect(skills).toHaveValue("");
    await expect(student.getByRole("article").first()).toBeVisible();
  });

  test("paging works and a page past the end goes back to the first", async () => {
    await student.goto(`/opportunities?q=${PAGES}`);
    await expect(student.getByRole("heading", { name: "21 post matches" })).toBeVisible();
    await student.getByRole("button", { name: "Next", exact: true }).click();
    await expect(student.getByText("Page 2")).toBeVisible();
    await expect(student.getByRole("article")).toHaveCount(1);

    await student.goto(`/opportunities?q=${PAGES}&page=99`);
    await expect(student.getByText("Page 1", { exact: true })).toBeVisible();
    await expect(student).toHaveURL(new RegExp(`q=${PAGES}$`));
    await expect(student.getByRole("article")).toHaveCount(20);
  });

  test("the owner manages their own card", async () => {
    await owner.goto(`/opportunities?q=${FILTERS}`);
    const own = card(owner, `${FILTERS} campus`);
    await expect(own.getByRole("link", { name: `Manage ${FILTERS} campus` })).toHaveAttribute("href", /\/posts\/[\w-]+$/);
    await expect(own.getByRole("button")).toHaveCount(0);
  });

  test("an invite shows on the card and a declined one can be followed by a request", async () => {
    const post = await publish(owner, `Browseinvite${run} team`);
    const { id: recipient } = await (await student.request.get(`${API}/me/`)).json();
    const invite = await send(owner, "POST", "requests/", { opportunity: post.id, recipient });

    await student.goto(`/opportunities?q=Browseinvite${run}`);
    await expect(card(student, post.title).getByRole("link", { name: "You’re invited, respond" })).toHaveAttribute("href", "/requests");
    await screenshot(student, "browse-invited");

    await send(student, "POST", `requests/${invite.id}/decline/`);
    await student.reload();
    await expect(card(student, post.title).getByRole("button", { name: "Connect" })).toBeEnabled();
  });

  test("a request that can't be sent says why", async () => {
    const post = await publish(owner, `Browselimits${run} team`);
    await student.goto(`/opportunities?q=Browselimits${run}`);
    await card(student, post.title).getByRole("button", { name: "Connect" }).click();
    const dialog = student.getByRole("dialog");

    await student.route(`${API}/requests/`, (route) => route.fulfill({
      status: 429, json: { detail: "Request was throttled. Expected available in 80000 seconds." },
    }));
    await dialog.getByRole("button", { name: "Confirm" }).click();
    await expect(dialog.getByRole("alert")).toContainText("limit for new requests");
    await student.unrouteAll();

    // Sent from another tab in the meantime.
    await send(student, "POST", "requests/", { opportunity: post.id });
    await dialog.getByRole("button", { name: "Confirm" }).click();
    await expect(dialog.getByRole("alert")).toContainText("already a pending request");
    await expect(dialog.getByRole("link", { name: "Check your requests" })).toBeVisible();
  });

  test("filters fold away on a phone", async () => {
    await student.setViewportSize({ width: 360, height: 780 });
    await student.goto(`/opportunities?q=${FILTERS}&commitment=partial`);
    await expect(card(student, `${FILTERS} remote`)).toBeVisible();
    const role = student.getByRole("combobox", { name: "Role", exact: true });
    await expect(role).toBeHidden();
    await expectNoSidewaysScroll(student);
    await student.setViewportSize({ width: 390, height: 844 });
    await screenshot(student, "browse-phone");

    await student.getByRole("button", { name: "Show filters (1)" }).click();
    await expect(role).toBeVisible();
    await student.setViewportSize({ width: 360, height: 780 });
    await expectNoSidewaysScroll(student);
    await screenshot(student, "browse-phone-filters");
    await student.setViewportSize({ width: 1280, height: 720 });
  });

  test("the profile menu works from the keyboard", async () => {
    await student.goto("/opportunities");
    const button = menu(student).getByRole("button", { name: "Profile" });
    const profile = menu(student).getByRole("link", { name: "View Profile" });
    await button.press("Enter");
    await expect(profile).toBeVisible();
    await student.keyboard.press("Tab");
    await expect(profile).toBeFocused();
    await student.keyboard.press("Escape");
    await expect(profile).toBeHidden();
    await expect(button).toBeFocused();

    await button.press("Enter");
    await student.keyboard.press("Tab");
    await student.keyboard.press("Tab");
    await student.keyboard.press("Tab");
    await expect(profile).toBeHidden();
  });
});

test.describe("signed out", () => {
  test("the home page leads somewhere useful", async ({ page }) => {
    await page.goto("/");
    await expect(menu(page).getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login");
    await expect(menu(page).getByRole("button", { name: "Profile" })).toBeHidden();
    await screenshot(page, "home-signed-out");
    await page.setViewportSize({ width: 360, height: 780 });
    await expectNoSidewaysScroll(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await screenshot(page, "home-signed-out-phone");

    await page.getByRole("link", { name: "Find opportunities" }).click();
    await expect(page.getByRole("heading", { name: "Sign in to browse opportunities" })).toBeVisible();
    await expect(menu(page).getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login?next=%2Fopportunities");
    await screenshot(page, "browse-signed-out-phone");
  });

  test("signing in returns to the filtered page", async ({ page }) => {
    await page.goto("/opportunities?location=virtual&role=designer");
    const link = main(page).getByRole("heading", { name: "Sign in to browse opportunities" })
      .locator("..").getByRole("link", { name: "Sign in" });
    const target = await link.getAttribute("href");
    await signIn(page, JORDAN, target!);
    await expect(page).toHaveURL(/\/opportunities\?location=virtual&role=designer$/);
    await expect(page.getByRole("combobox", { name: "Role", exact: true })).toHaveValue("designer");
  });

  test("a new student fills in their profile first", async ({ page }) => {
    await signIn(page, "browse.newcomer@scarletmail.rutgers.edu", "/login?next=%2Fopportunities%3Frole%3Ddesigner");
    await expect(page).toHaveURL(/\/profile\?next=%2Fopportunities%3Frole%3Ddesigner$/);
  });

  test("sign-in never leads to another site", async ({ page, baseURL }) => {
    await signIn(page, JORDAN, `/login?next=${encodeURIComponent("//example.com/")}`);
    await expect(page).toHaveURL(`${baseURL}/opportunities`);

    const links = {
      "https://example.com/": "/opportunities",
      "//example.com": "/opportunities",
      "/\\example.com": "/opportunities",
      "/\t/example.com": "/opportunities",
      "/.//example.com": "/opportunities",
      "javascript:alert(1)": "/opportunities",
      "posts": "/opportunities",
      "/login?next=/posts": "/opportunities",
      "/posts?tab=1#top": "/posts?tab=1#top",
    };
    for (const [next, expected] of Object.entries(links)) {
      await page.goto(`/login?next=${encodeURIComponent(next)}`);
      await expect(page.getByRole("heading", { name: "You’re already signed in" })).toBeVisible();
      await expect(page.getByRole("link", { name: "Continue" }), next).toHaveAttribute("href", expected);
    }
    await screenshot(page, "login-signed-in");
    await page.getByRole("button", { name: "Sign out and use a different account" }).click();
    await expect(page.getByLabel("Rutgers email")).toBeVisible();
  });

  test("the code step is easy to use and explains problems", async ({ page }) => {
    await page.goto("/login");
    await screenshot(page, "login-email");
    await page.getByLabel("Rutgers email").fill("browse.codes@scarletmail.rutgers.edu");
    await page.getByRole("button", { name: "Continue with Rutgers Email" }).click();
    const code = page.getByLabel("Verification code");
    await expect(code).toBeFocused();
    await expect(page.getByRole("button", { name: /^Send a new code in \d+s$/ })).toBeDisabled();
    await code.fill("12 34-56 ");
    await expect(code).toHaveValue("123456");
    await screenshot(page, "login-code");
    await page.setViewportSize({ width: 390, height: 844 });
    await expectNoSidewaysScroll(page);
    await screenshot(page, "login-code-phone");

    const alert = main(page).getByRole("alert");
    await page.route("**/api/auth/verify-code/", (route) => route.fulfill({
      status: 429, json: { detail: "Request was throttled. Expected available in 601 seconds." },
    }));
    await page.getByRole("button", { name: "Verify & Sign In" }).click();
    await expect(alert).toHaveText("Too many tries. Please wait 11 minutes and try again.");

    await page.unrouteAll();
    await page.route("**/api/auth/**", (route) => route.abort());
    await page.getByRole("button", { name: "Verify & Sign In" }).click();
    await expect(alert).toContainText("Could not reach KnightConnect");

    await page.unrouteAll();
    await page.getByRole("button", { name: "Use a different email" }).click();
    await expect(page.getByLabel("Rutgers email")).toBeFocused();
  });

  test("an unknown address gets a page of its own", async ({ page }) => {
    const response = await page.goto("/no-such-page");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "We couldn’t find that page" })).toBeVisible();
    await screenshot(page, "not-found");
  });
});
