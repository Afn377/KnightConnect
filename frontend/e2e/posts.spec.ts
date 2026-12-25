import { expect, test, type Browser, type Page } from "@playwright/test";
import { expectNoSidewaysScroll, newStudent, screenshot } from "./helpers";

const API = "http://localhost:8000/api/";
const EVENT = "HackRU Spring 2027";
const ROLE = "Backend developer";
// Only the student made here has this skill, so a post that requires it suggests exactly them.
const SKILL = "Posts Test Skill";
const TITLE = "Posts Test Robot Arm";

/** Calls the API as the student signed in on `page`, for setup that isn't what these tests are about. */
async function call<T>(page: Page, method: "GET" | "POST" | "PATCH", path: string, data?: object): Promise<T> {
  const { csrf_token: token } = await (await page.request.get(`${API}auth/csrf/`)).json();
  const response = await page.request.fetch(`${API}${path}`, { method, data, headers: { "X-CSRFToken": token } });
  expect(response.ok(), `${method} ${path} answered ${response.status()}`).toBe(true);
  return response.json();
}

async function studentWithSkill(browser: Browser, email: string, name: string) {
  const page = await newStudent(browser, email);
  const skill = await call<{ slug: string }>(page, "POST", "skills/", { name: SKILL });
  await call(page, "PATCH", "me/", {
    display_name: name, major: "Computer Science", year: "junior",
    skills: [{ skill: skill.slug, proficiency: "advanced" }], preferred_roles: ["backend-developer"],
  });
  return page;
}

function inFiveDays() {
  const date = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

async function screenshots(page: Page, name: string) {
  const desktop = page.viewportSize();
  await screenshot(page, name);
  await page.setViewportSize({ width: 360, height: 780 });
  await expectNoSidewaysScroll(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await expectNoSidewaysScroll(page);
  await screenshot(page, `${name}-phone`);
  if (desktop) await page.setViewportSize(desktop);
}

function region(page: Page, name: string | RegExp) {
  return page.getByRole("region", { name });
}

test("an owner publishes a post, finds teammates, edits it, and closes it", async ({ browser }) => {
  test.setTimeout(180_000);
  const casey = await studentWithSkill(browser, "casey.poststest@scarletmail.rutgers.edu", "Casey Poststest");
  const riley = await newStudent(browser, "riley.poststest@scarletmail.rutgers.edu");
  await call(riley, "PATCH", "me/", { display_name: "Riley Poststest", major: "Mathematics", year: "senior" });
  const page = await newStudent(browser, "owner.poststest@scarletmail.rutgers.edu");
  const next = page.getByRole("button", { name: "Next", exact: true });
  let matchLoads = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/matches/")) matchLoads += 1;
  });

  await test.step("creates a post with its own title and a required skill", async () => {
    await page.goto("/posts");
    await page.getByRole("link", { name: "Create a new opportunity" }).click();
    await page.getByRole("combobox", { name: "Hackathon / Event" }).selectOption({ label: EVENT });
    await page.getByLabel(/^Recruiting deadline/).fill(inFiveDays());
    await screenshots(page, "posts-create-1");
    await next.click();

    await expect(page.getByRole("heading", { name: "Step 2: Project Interests" })).toBeFocused();
    await expect(page.getByText(`Leave empty to use “${EVENT} Teammates Needed”.`)).toBeVisible();
    await page.getByRole("textbox", { name: "Post title (optional)" }).fill(TITLE);
    await page.getByRole("textbox", { name: "Short description (optional)" }).fill("An arm that sorts recycling at the dining halls.");
    await screenshots(page, "posts-create-2");
    await next.click();

    await next.click();
    await expect(page.getByRole("alert").filter({ hasText: "Choose at least one open role." })).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Open roles" })).toBeFocused();
    await page.getByRole("combobox", { name: "Open roles" }).selectOption({ label: ROLE });
    await page.getByRole("spinbutton", { name: "Spots remaining" }).fill("2");
    await page.getByRole("combobox", { name: "Required skills (optional)" }).selectOption({ label: SKILL });
    await expect(page.getByRole("button", { name: `Remove ${SKILL}` })).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Preferred skills" }).locator("option", { hasText: SKILL })).toHaveCount(0);
    await screenshots(page, "posts-create-3");
    await next.click();

    await page.getByRole("button", { name: "Post", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Your opportunity is posted!" })).toBeVisible();
    await screenshots(page, "posts-create-posted");
    await page.getByRole("dialog").getByRole("link", { name: "Find teammates to invite" }).click();
    await expect(page.getByRole("heading", { name: TITLE, level: 1 })).toBeVisible();
  });

  const manageUrl = page.url();
  const postId = new URL(manageUrl).pathname.split("/")[2];
  const suggested = region(page, "Suggested teammates");
  const invites = region(page, /^Invites waiting for an answer/);
  const team = region(page, /^Team$/);

  await test.step("invites a suggested student, withdraws the invite, and invites them again", async () => {
    await expect(suggested.getByRole("link", { name: "Casey Poststest" })).toBeVisible();
    await expect(suggested.getByText("Only a few students fit this post right now.")).toBeVisible();
    await expect(suggested.getByText(`Fits the ${ROLE} role`)).toBeVisible();
    await screenshots(page, "posts-manage-new");

    await suggested.getByRole("button", { name: "Invite Casey Poststest" }).click();
    const dialog = page.getByRole("dialog", { name: "Invite Casey Poststest to your team" });
    await dialog.getByRole("combobox", { name: "Role (optional)" }).selectOption({ label: ROLE });
    await dialog.getByRole("textbox", { name: "Add a note (optional)" }).fill("Your profile looks like a great fit.");
    await screenshots(page, "posts-invite-dialog");
    await dialog.getByRole("button", { name: "Send invite" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText("Invite sent to Casey Poststest.")).toBeFocused();
    await expect(suggested.getByText("Invite sent", { exact: true })).toBeVisible();
    await expect(invites.getByText(/^Invited as Backend developer/)).toBeVisible();
    await screenshots(page, "posts-manage-invited");

    await invites.getByRole("button", { name: "Withdraw invite to Casey Poststest" }).click();
    await expect(page.getByText("Your invite to Casey Poststest was withdrawn.")).toBeVisible();
    await suggested.getByRole("button", { name: "Invite Casey Poststest" }).click();
    await dialog.getByRole("button", { name: "Send invite" }).click();
    await expect(suggested.getByText("Invite sent", { exact: true })).toBeVisible();
  });

  await test.step("opening a suggested profile is recorded, and coming back doesn't load suggestions again", async () => {
    const recorded = page.waitForRequest((request) => request.url().endsWith("/analytics/track/") && request.method() === "POST");
    await suggested.getByRole("link", { name: "Casey Poststest" }).click();
    expect((await recorded).postDataJSON()).toMatchObject({ event_type: "recommendation_viewed" });
    await expect(page).toHaveURL(/\/students\//);
    await page.goBack();
    await expect(suggested.getByRole("link", { name: "Casey Poststest" })).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(matchLoads).toBe(1);
  });

  await test.step("accepts a join request and sees the team", async () => {
    const { results } = await call<{ results: { id: string }[] }>(casey, "GET", `requests/?opportunity=${postId}&status=pending`);
    await call(casey, "POST", `requests/${results[0].id}/accept/`);
    await page.reload();
    await expect(team.getByText("2 of 3 confirmed · 1 spot left")).toBeVisible();
    await expect(team.getByRole("link", { name: "Casey Poststest" })).toBeVisible();
    await expect(region(page, /^Requests waiting for you/).getByText("No one is waiting for an answer.")).toBeVisible();
  });

  await test.step("edits the post, counting spots from the confirmed team", async () => {
    await page.getByRole("link", { name: "Edit post" }).click();
    const steps = page.getByRole("list", { name: "Edit post steps" });
    await expect(page.getByRole("combobox", { name: "Hackathon / Event" })).toHaveValue(/hackru/);
    await steps.getByRole("button", { name: "Project Interests" }).click();
    await expect(page.getByRole("textbox", { name: "Short description (optional)" })).toHaveValue(/recycling/);
    await page.getByRole("textbox", { name: "Post title (optional)" }).fill(`${TITLE} 2`);
    await steps.getByRole("button", { name: "Teammates Needed" }).click();
    const spots = page.getByRole("spinbutton", { name: "Spots remaining" });
    await expect(spots).toHaveValue("1");
    await expect(page.getByRole("button", { name: `Remove ${SKILL}` })).toBeVisible();
    await spots.fill("2");
    await screenshots(page, "posts-edit");
    const loadsBeforeSaving = matchLoads;
    await page.getByRole("button", { name: "Save changes" }).click();
    const savedMessage = page.getByRole("status").filter({ hasText: "Changes saved." });
    await savedMessage.getByRole("link", { name: "Back to managing this post" }).click();
    await expect(page.getByRole("heading", { name: `${TITLE} 2`, level: 1 })).toBeVisible();
    await expect(team.getByText("2 of 4 confirmed · 2 spots left")).toBeVisible();
    // The edit can change who fits, so earlier suggestions aren't reused.
    await expect.poll(() => matchLoads).toBe(loadsBeforeSaving + 1);
  });

  await test.step("answers a waiting request", async () => {
    await call(riley, "POST", "requests/", { opportunity: postId, role: "backend-developer", message: "I can work on the controller." });
    await page.reload();
    const requests = region(page, /^Requests waiting for you/);
    await expect(requests.getByText("I can work on the controller.")).toBeVisible();
    await screenshots(page, "posts-manage-request");
    await requests.getByRole("button", { name: "Accept Riley Poststest" }).click();
    await expect(requests.getByText(/Riley Poststest is on your team\. Their contact details are now in/)).toBeVisible();
    await expect(team.getByText("3 of 4 confirmed · 1 spot left")).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /^Requests/ })).toHaveAccessibleName("Requests");
    await screenshots(page, "posts-manage-team");
  });

  const card = page.getByRole("article").filter({ hasText: `${TITLE} 2` });

  await test.step("withdraws and reopens it from Your posts", async () => {
    await page.getByRole("link", { name: "Back to posts" }).click();
    await expect(card.getByText("3 of 4 confirmed")).toBeVisible();
    await screenshots(page, "posts-list");
    await card.getByRole("button", { name: /^Withdraw post/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Withdraw post" }).click();
    await expect(page.getByText("Post withdrawn. Find it under Closed Posts.")).toBeVisible();
    await expect(card.getByText("Closed", { exact: true })).toBeVisible();
    await card.getByRole("button", { name: /^Reopen post/ }).click();
    await expect(card.getByText("Active", { exact: true })).toBeVisible();
  });

  await test.step("withdraws, reopens and deletes it from its own page", async () => {
    await card.getByRole("link", { name: /^Manage post/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Posts Test Robot Arm 2" })).toBeVisible();
    await page.getByRole("button", { name: "Withdraw post" }).click();
    const dialog = page.getByRole("dialog");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await page.getByRole("button", { name: "Withdraw post" }).click();
    await dialog.getByRole("button", { name: "Withdraw post" }).click();
    await expect(page.getByText("Post withdrawn. You can reopen it until the deadline.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Reopen post" })).toBeVisible();
    await screenshots(page, "posts-manage-closed");

    await page.goto(`/posts/new?draft=${postId}`);
    await expect(page.getByText("This draft has already been published.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Manage this post" })).toHaveAttribute("href", `/posts/${postId}`);
    await page.goto(`${manageUrl}/edit`);
    await expect(page.getByText("Closed and expired posts can’t be edited.")).toBeVisible();
    await page.getByRole("link", { name: "Manage this post" }).click();
    await page.getByRole("button", { name: "Reopen post" }).click();
    await expect(page.getByText("Your post is open again.")).toBeVisible();

    await casey.goto(manageUrl);
    await expect(casey.getByRole("heading", { name: "This post isn’t available" })).toBeVisible();

    await page.getByRole("button", { name: "Delete post" }).click();
    await expect(dialog.getByText("people you already connected with")).toBeVisible();
    await screenshots(page, "posts-delete-dialog");
    await dialog.getByRole("button", { name: "Delete post" }).click();
    await expect(page.getByRole("heading", { name: "Post deleted" })).toBeFocused();
    await page.getByRole("link", { name: "Back to your posts" }).click();
    await expect(page.getByText("No posts in this category.").filter({ visible: true })).toBeVisible();
    await expect(card).toHaveCount(0);
  });
});

test("a draft can be saved, resumed and deleted", async ({ browser }) => {
  test.setTimeout(90_000);
  const page = await newStudent(browser, "drafts.poststest@scarletmail.rutgers.edu");
  const title = "Posts Test Draft";
  const saveDraft = page.getByRole("button", { name: "Save draft" });
  const card = page.getByRole("article").filter({ hasText: title });

  await page.goto("/posts/new");
  await saveDraft.click();
  await expect(page.getByRole("alert").filter({ hasText: "Choose a hackathon first." })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Hackathon / Event" })).toBeFocused();
  await page.getByRole("combobox", { name: "Hackathon / Event" }).selectOption({ label: EVENT });
  await page.getByLabel(/^Recruiting deadline/).fill(inFiveDays());
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("textbox", { name: "Post title (optional)" }).fill(title);
  await saveDraft.click();
  await expect(page.getByText("Draft saved. You can resume it from Your posts.")).toBeVisible();

  await page.getByRole("link", { name: "Back to posts" }).click();
  await page.getByRole("button", { name: /^Drafts/ }).click();
  await card.getByRole("link", { name: /^Resume draft/ }).click();
  await expect(page.getByRole("heading", { name: "Step 2: Project Interests" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Post title (optional)" })).toHaveValue(title);

  const draftId = new URL(page.url()).searchParams.get("draft");
  await page.goto(`/posts/${draftId}`);
  await expect(page.getByText(/Before you can publish it, add an open role\./)).toBeVisible();
  await screenshots(page, "posts-manage-draft");

  await page.getByRole("link", { name: "Back to posts" }).click();
  await card.getByRole("button", { name: /^Delete draft/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete draft" }).click();
  await expect(page.getByText("Draft deleted.")).toBeVisible();
  await expect(card).toHaveCount(0);
});

test("signed-out visitors are sent to sign in and back", async ({ page }) => {
  await page.goto("/posts/00000000-0000-4000-8000-000000000000");
  await expect(page.getByRole("alert").getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login?next=%2Fposts%2F00000000-0000-4000-8000-000000000000");
  await page.goto("/posts/new");
  await expect(page.getByRole("alert").getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login?next=%2Fposts%2Fnew");
});
