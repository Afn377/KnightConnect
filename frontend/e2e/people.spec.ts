import { expect, test, type Browser, type Page } from "@playwright/test";
import { expectNoSidewaysScroll, newStudent, screenshot, signIn } from "./helpers";

const API = "http://localhost:8000/api";
const EVENT = "hackru-spring-2027";

// Several students sign in and act in one test.
test.setTimeout(90_000);

/** Calls the API as the student signed in on `page`, to set up what a test isn't about. */
async function call<T>(page: Page, method: string, path: string, data?: object): Promise<T> {
  const csrf = await (await page.request.get(`${API}/auth/csrf/`)).json();
  const response = await page.request.fetch(`${API}/${path}`, {
    method, data, headers: { "X-CSRFToken": csrf.csrf_token },
  });
  const body = await response.text();
  expect(response.ok(), `${method} ${path}: ${body}`).toBeTruthy();
  return JSON.parse(body || "null");
}

function address(name: string) {
  return `people-${name}@scarletmail.rutgers.edu`;
}

async function student(browser: Browser, name: string, profile: object) {
  const page = await newStudent(browser, address(name));
  const { id } = await call<{ id: string }>(page, "PATCH", "me/", profile);
  return { page, id };
}

function inDays(days: number) {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
}

async function publish(page: Page, title: string) {
  const post = await call<{ id: string }>(page, "POST", "opportunities/", {
    title, opportunity_type: "hackathon", event: EVENT, expires_at: inDays(5), commitment: "full",
    roles: [{ role: "backend-developer" }],
    skills: [{ skill: "rust", requirement_type: "required" }],
  });
  return post.id;
}

async function phoneScreenshot(page: Page, name: string) {
  await page.setViewportSize({ width: 360, height: 780 });
  await expectNoSidewaysScroll(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await screenshot(page, name);
  await page.setViewportSize({ width: 1280, height: 720 });
}

test("a student fills in their profile, skill levels and contact methods", async ({ browser }) => {
  const page = await newStudent(browser, address("editor"));
  await page.goto("/profile");
  const editProfile = page.getByRole("button", { name: "Edit name, major, year and bio" });
  const editMatching = page.getByRole("button", { name: "Edit matching context" });
  const editContacts = page.getByRole("button", { name: "Edit contact details" });

  const profile = page.getByRole("dialog", { name: "Edit Your Profile" });
  await editProfile.click();
  await expect(profile).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(profile).toBeHidden();
  await expect(editProfile).toBeFocused();

  await editProfile.click();
  await expect(profile.getByLabel("Name", { exact: true })).toHaveAttribute("maxlength", "80");
  await profile.getByLabel("Name", { exact: true }).fill("Edie Tor");
  await profile.getByLabel("Major", { exact: true }).fill("Computer Science");
  await profile.getByRole("button", { name: "Save Changes" }).click();
  await expect(profile).toBeHidden();
  await expect(page.getByRole("heading", { name: "Edie Tor" })).toBeVisible();

  const matching = page.getByRole("dialog", { name: "Edit Matching Context" });
  await editMatching.click();
  await matching.getByRole("checkbox", { name: "Python", exact: true }).check();
  await expect(matching.getByLabel("Python level")).toHaveValue("intermediate");
  await matching.getByLabel("Python level").selectOption("advanced");
  await matching.getByRole("checkbox", { name: "HackRU Spring 2027" }).check();
  await matching.getByLabel("When can you attend?").selectOption("partial");
  await screenshot(page, "people-profile-matching-dialog");
  await matching.getByRole("button", { name: "Save Changes" }).click();
  await expect(matching).toBeHidden();
  await page.reload();
  await expect(page.getByText("Python · Advanced")).toBeVisible();
  await expect(page.getByText("HackRU Spring 2027 · Partial availability")).toBeVisible();

  await expect(page.getByText("your Rutgers email is what gets shared")).toBeVisible();
  const contacts = page.getByRole("dialog", { name: "Edit Contact Information" });
  await editContacts.click();
  await contacts.getByRole("button", { name: "Add Contact Method" }).click();
  await contacts.getByRole("group", { name: "New contact method: Discord" }).getByLabel("Username or Link").fill("edie.builds");
  await contacts.getByRole("button", { name: "Add Contact Method" }).click();
  const second = contacts.getByRole("group", { name: "New contact method: GitHub" });
  await expect(second.getByLabel("Contact Type").locator("option", { hasText: "Discord" })).toHaveCount(0);
  await second.getByLabel("Contact Type").selectOption("linkedin");
  const linkedin = contacts.getByRole("group", { name: "New contact method: LinkedIn" });
  await linkedin.getByLabel("Username or Link").fill("https://www.linkedin.com/in/edie");
  await linkedin.getByRole("radio", { name: "Preferred, shown first" }).check();

  // The second method fails to save, after the first one has been added.
  await page.route("**/api/me/contact-methods/", (route) =>
    route.request().postData()?.includes("linkedin") ? route.abort() : route.fallback());
  await contacts.getByRole("button", { name: "Save Changes" }).click();
  await expect(contacts.getByRole("alert")).toBeVisible();
  await page.unroute("**/api/me/contact-methods/");
  await contacts.getByRole("button", { name: "Save Changes" }).click();
  await expect(contacts).toBeHidden();
  const saved = await call<{ kind: string; is_preferred: boolean }[]>(page, "GET", "me/contact-methods/");
  expect(saved.map(({ kind, is_preferred }) => [kind, is_preferred])).toEqual([["linkedin", true], ["discord", false]]);

  await editContacts.click();
  await screenshot(page, "people-profile-contacts-dialog");
  await contacts.getByRole("button", { name: "Remove Discord" }).click();
  await contacts.getByRole("button", { name: "Save Changes" }).click();
  await expect(contacts).toBeHidden();
  await expect(page.getByText("https://www.linkedin.com/in/edie")).toBeVisible();
  await expect(page.getByText("edie.builds")).toHaveCount(0);

  const invites = page.getByRole("switch", { name: "Open to invites" });
  await expect(invites).toBeChecked();
  const stored = page.waitForResponse((response) =>
    response.url() === `${API}/me/` && response.request().method() === "PATCH");
  await invites.press("Space");
  expect((await stored).ok()).toBeTruthy();
  await page.reload();
  await expect(invites).not.toBeChecked();

  await expect(page.getByText("You haven’t blocked anyone.")).toBeVisible();
  await screenshot(page, "people-profile");
  await phoneScreenshot(page, "people-profile-phone");
});

test("a hackathon that has ended can be taken off a profile", async ({ browser }) => {
  const { page } = await student(browser, "ended", {
    display_name: "Enda Ded", skills: [{ skill: "python", proficiency: "advanced" }],
    event_availability: [{ event: EVENT, full_event: true, windows: [] }],
  });
  // The API lists only hackathons that haven't ended.
  await page.route("**/api/events/", (route) => route.fulfill({ json: [] }));
  await page.goto("/profile");
  await page.getByRole("button", { name: "Edit matching context" }).click();
  const matching = page.getByRole("dialog", { name: "Edit Matching Context" });
  await matching.getByRole("checkbox", { name: "HackRU Spring 2027 (ended)" }).uncheck();
  await matching.getByRole("button", { name: "Save Changes" }).click();
  await expect(matching).toBeHidden();
  const me = await call<{ interested_events: object[]; skills: object[] }>(page, "GET", "me/");
  expect(me.interested_events).toEqual([]);
  expect(me.skills).toHaveLength(1);

  await page.getByRole("button", { name: "Edit matching context" }).click();
  await expect(matching.getByText("No hackathons are listed right now.")).toBeVisible();
});

test("a student looks at another student's profile", async ({ browser }) => {
  const viewer = await student(browser, "viewer", { display_name: "Vi Ewer" });
  const events = await call<{ slug: string; starts_at: string }[]>(viewer.page, "GET", "events/");
  const starts = new Date(events.find(({ slug }) => slug === EVENT)!.starts_at);
  const firstDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(starts);
  const seen = await student(browser, "seen", {
    display_name: "Sina Een", major: "Data Science", year: "junior", bio: "I like dashboards.",
    skills: [{ skill: "python", proficiency: "advanced" }], preferred_roles: ["data-scientist"], interests: ["ai"],
    event_availability: [{ event: EVENT, full_event: false, windows: [{ date: firstDay, start: "09:00", end: "17:00" }] }],
  });

  const { page } = viewer;
  await page.goto(`/students/${seen.id}`);
  await expect(page.getByRole("heading", { name: "Sina Een" })).toBeVisible();
  await expect(page.getByText("Data Science · Junior")).toBeVisible();
  await expect(page.getByText("Open to invites")).toBeVisible();
  await expect(page.getByText("I like dashboards.")).toBeVisible();
  await expect(page.getByText("Python · Advanced")).toBeVisible();
  await expect(page.getByText("Data scientist", { exact: true })).toBeVisible();
  await expect(page.getByText(/9:00\sAM–5:00\sPM/)).toBeVisible();
  await expect(page.getByText("Contact details are shared only after a connection request is accepted.")).toBeVisible();
  await expect(page.getByText(address("seen"))).toHaveCount(0);
  await screenshot(page, "people-student");
  await phoneScreenshot(page, "people-student-phone");

  await page.goto("/students/00000000-0000-4000-8000-000000000000");
  await expect(page.getByText("This student isn’t available.")).toBeVisible();
  await screenshot(page, "people-student-missing");

  await page.goto(`/students/${viewer.id}`);
  await expect(page.getByText("This is how other students see you.")).toBeVisible();
  await expect(page.getByRole("button", { name: /Report or block/ })).toHaveCount(0);
  await page.getByRole("link", { name: "Edit your profile" }).click();
  await expect(page.getByRole("heading", { name: "Your Profile" })).toBeVisible();

  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(`/students/${seen.id}`);
  await expect(visitor.getByText("Sign in to view this student.")).toBeVisible();
  await expect(visitor.locator(`a[href="/login?next=${encodeURIComponent(`/students/${seen.id}`)}"]`).first()).toBeVisible();
});

test("a student reports a poster, blocks them, and unblocks them", async ({ browser }) => {
  const poster = await student(browser, "poster", { display_name: "Pos Ter" });
  const post = await publish(poster.page, "People Track Dorm Swap");
  const { page } = await student(browser, "reporter", { display_name: "Rae Porter" });

  const viewed = page.waitForResponse((response) =>
    response.url() === `${API}/analytics/track/` && response.request().method() === "POST");
  await page.goto(`/opportunities/${post}`);
  await expect(page.getByRole("heading", { name: "People Track Dorm Swap" })).toBeVisible();
  expect((await viewed).status()).toBe(204);
  await expect(page.getByText("HackRU Spring 2027 · In person")).toBeVisible();
  await expect(page.getByText("Your profile doesn’t cover everything this post requires.")).toBeVisible();
  await screenshot(page, "people-post");
  await phoneScreenshot(page, "people-post-phone");
  await page.getByRole("link", { name: "Pos Ter", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Pos Ter", level: 1 })).toBeVisible();
  await page.getByRole("link", { name: "Back to the post" }).click();
  await expect(page.getByRole("heading", { name: "People Track Dorm Swap" })).toBeVisible();

  const menu = page.getByRole("button", { name: "Report or block Pos Ter" });
  await menu.click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Report", exact: true })).toHaveCount(0);
  await expect(menu).toBeFocused();
  await menu.click();
  await page.getByRole("button", { name: "Block", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Block Pos Ter?" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Block Pos Ter?" })).toBeHidden();
  await expect(menu).toBeFocused();

  await menu.click();
  await page.getByRole("button", { name: "Report", exact: true }).click();
  const report = page.getByRole("dialog", { name: "Report Pos Ter" });
  await report.getByLabel("Reason").selectOption("spam");
  await report.getByLabel("What happened? (optional)").fill("The same post again and again.");
  await screenshot(page, "people-report-dialog");
  await report.getByRole("button", { name: "Send report" }).click();
  await page.getByRole("dialog", { name: "Thanks for your report" }).getByRole("button", { name: "Block Pos Ter" }).click();
  const confirm = page.getByRole("dialog", { name: "Block Pos Ter?" });
  await screenshot(page, "people-block-dialog");
  await phoneScreenshot(page, "people-block-dialog-phone");
  await confirm.getByRole("button", { name: "Block", exact: true }).click();
  await page.getByRole("dialog", { name: "You blocked Pos Ter" }).getByRole("button", { name: "Done" }).click();
  await expect(page.getByText("This opportunity is no longer available.")).toBeVisible();

  await page.goto(`/students/${poster.id}`);
  await expect(page.getByText("This student isn’t available.")).toBeVisible();
  await page.getByRole("main").getByRole("link", { name: "your profile" }).click();
  await expect(page.getByRole("heading", { name: "Blocked Students" })).toBeVisible();
  await screenshot(page, "people-blocked-list");
  await page.getByRole("button", { name: "Unblock Pos Ter" }).click();
  await expect(page.getByText("You unblocked Pos Ter.")).toBeVisible();
  await expect(page.getByText("You haven’t blocked anyone.")).toBeVisible();
  await page.goto(`/students/${poster.id}`);
  await expect(page.getByRole("heading", { name: "Pos Ter" })).toBeVisible();
});

test("two students connect and say whether it was useful", async ({ browser }) => {
  const owner = await student(browser, "owner", { display_name: "Owen Er" });
  const joiner = await student(browser, "joiner", { display_name: "Jo Iner", major: "Mathematics", year: "senior" });
  await call(joiner.page, "POST", "me/contact-methods/", { kind: "linkedin", value: "https://www.linkedin.com/in/jo-iner" });
  await call(joiner.page, "POST", "me/contact-methods/", { kind: "discord", value: "jo.iner" });
  const post = await publish(owner.page, "People Track Bus Tracker");
  await call(joiner.page, "POST", "requests/", { opportunity: post, message: "I know the routes." });

  const { page } = owner;
  await page.goto(`/opportunities/${post}`);
  await expect(page.getByRole("link", { name: "Manage post" })).toHaveAttribute("href", `/posts/${post}`);

  await page.goto("/requests");
  const card = page.getByRole("article").filter({ hasText: "Jo Iner" });
  await screenshot(page, "people-requests");
  await phoneScreenshot(page, "people-requests-phone");
  await card.getByRole("link", { name: "Jo Iner" }).click();
  await expect(page.getByRole("heading", { name: "Jo Iner", level: 1 })).toBeVisible();
  await page.getByRole("link", { name: "Back to requests" }).click();
  await card.getByRole("link", { name: "People Track Bus Tracker" }).click();
  await expect(page.getByRole("heading", { name: "People Track Bus Tracker", level: 1 })).toBeVisible();
  await page.getByRole("link", { name: "Back to requests" }).click();

  await card.getByRole("button", { name: "Accept" }).click();
  await expect(page.getByText("You and Jo Iner are connected.")).toBeFocused();
  await card.getByRole("button", { name: "View Contact Details" }).click();
  const dialog = page.getByRole("dialog", { name: "You’ve connected with Jo Iner!" });
  const link = dialog.getByRole("link", { name: "https://www.linkedin.com/in/jo-iner" });
  await expect(link).toHaveAttribute("rel", "noopener noreferrer");
  await expect(dialog.getByText("jo.iner", { exact: true })).toBeVisible();
  await dialog.getByRole("radio", { name: "Yes" }).check();
  await dialog.getByLabel("Anything to add? (optional)").fill("We start on Friday.");
  await screenshot(page, "people-contact-dialog");
  await phoneScreenshot(page, "people-contact-dialog-phone");
  await dialog.getByRole("button", { name: "Send feedback" }).click();
  await expect(dialog.getByText("You answered yes.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(card.getByRole("button", { name: "View Contact Details" })).toBeFocused();
  await page.reload();
  await card.getByRole("button", { name: "View Contact Details" }).click();
  await expect(dialog.getByText("You answered yes.")).toBeVisible();

  // The joiner now sees the team on the post.
  await joiner.page.goto(`/opportunities/${post}`);
  await expect(joiner.page.getByRole("heading", { name: "Your team" })).toBeVisible();
  await expect(joiner.page.getByRole("link", { name: "Jo Iner" })).toBeVisible();
  await screenshot(joiner.page, "people-post-team");
});

test("accepting after the deadline says why it failed", async ({ browser }) => {
  const owner = await student(browser, "late-owner", { display_name: "Lat Eowner" });
  const joiner = await student(browser, "late-joiner", { display_name: "Lat Joiner" });
  const post = await publish(owner.page, "People Track Late Post");
  await call(joiner.page, "POST", "requests/", { opportunity: post });

  await owner.page.goto("/requests");
  const accept = owner.page.getByRole("article").filter({ hasText: "Lat Joiner" }).getByRole("button", { name: "Accept" });
  await expect(accept).toBeVisible();
  // The deadline passes while the page is open.
  await call(owner.page, "PATCH", `opportunities/${post}/`, { expires_at: new Date(Date.now() + 1500).toISOString() });
  await owner.page.waitForTimeout(2000);
  await accept.click();
  await expect(owner.page.getByRole("alert").filter({ hasText: /no longer|expired|deadline/i })).toBeVisible();
  await expect(accept).toBeHidden();
  await screenshot(owner.page, "people-late-accept");

  await owner.page.getByRole("button", { name: /^History/ }).click();
  await expect(owner.page.getByText("Request expired")).toBeVisible();
});

test("a student deletes their account and gets it back by signing in", async ({ browser }) => {
  const watcher = await newStudent(browser, address("watcher"));
  const { page, id } = await student(browser, "leaver", { display_name: "Lea Ver" });
  await page.goto("/profile");
  await page.getByRole("button", { name: "Delete account", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Delete your account?" });
  const remove = dialog.getByRole("button", { name: "Delete my account" });
  await expect(remove).toBeDisabled();
  await dialog.getByLabel("Type DELETE to confirm").fill("DELETE");
  await screenshot(page, "people-delete-dialog");
  await phoneScreenshot(page, "people-delete-dialog-phone");
  await remove.click();
  await expect(page).toHaveURL(/\/login/);
  await watcher.goto(`/students/${id}`);
  await expect(watcher.getByText("This student isn’t available.")).toBeVisible();

  await signIn(page, address("leaver"));
  await page.goto("/profile");
  await expect(page.getByRole("heading", { name: "Lea Ver" })).toBeVisible();
  await watcher.reload();
  await expect(watcher.getByRole("heading", { name: "Lea Ver" })).toBeVisible();
});
