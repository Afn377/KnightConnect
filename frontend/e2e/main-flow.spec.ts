import { expect, test, type Page } from "@playwright/test";
import { expectNoSidewaysScroll, newStudent, screenshot } from "./helpers";

const EVENT = "HackRU Spring 2027";
const IDEA = "A scheduler that waters the greenhouse on Cook campus.";
const NOTE = "I built a plant monitor last spring and have the sensors already.";
// The seeded posts don't ask for this role or track, so filtering by them finds this post.
const ROLE = "Hardware engineer";
const TRACK = "Hardware/IoT";

const avery = {
  name: "Avery Mainflow", email: "avery.mainflow@scarletmail.rutgers.edu", discord: "avery.solders",
  major: "Electrical Engineering", year: "junior", skill: "Arduino", role: "Product manager",
};
const blake = {
  name: "Blake Mainflow", email: "blake.mainflow@scarletmail.rutgers.edu", discord: "blake.wires",
  major: "Computer Science", year: "sophomore", skill: "Embedded systems", role: ROLE,
};
type Student = typeof avery;

/** Keeps every JSON answer the page gets from now on, to check what it was never sent. */
function recordJson(page: Page) {
  const bodies: Promise<string>[] = [];
  page.on("response", (response) => {
    if (!response.headers()["content-type"]?.includes("json")) return;
    // A request that was cancelled by leaving the page has no body to read.
    bodies.push(response.text().then((body) => `${response.url()} ${body}`, () => ""));
  });
  return async () => (await Promise.all(bodies)).join("\n");
}

async function expectNoContactDetails(page: Page, received: () => Promise<string>, student: Student) {
  const everything = `${await received()}\n${await page.content()}`;
  expect(everything).not.toContain(student.discord);
  expect(everything).not.toContain(student.email);
}

async function phoneScreenshot(page: Page, name: string) {
  const desktop = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  await expectNoSidewaysScroll(page);
  await screenshot(page, name);
  if (desktop) await page.setViewportSize(desktop);
}

async function fillInProfile(page: Page, student: Student) {
  await expect(page).toHaveURL(/\/profile/);
  const section = (heading: string) => page.locator("section").filter({ has: page.getByRole("heading", { name: heading }) });
  const dialog = page.getByRole("dialog");
  const save = async () => {
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await expect(dialog).toBeHidden();
  };

  await page.getByRole("button", { name: /^Edit/ }).first().click();
  await dialog.getByRole("textbox", { name: "Name", exact: true }).fill(student.name);
  await dialog.getByRole("textbox", { name: "Major" }).fill(student.major);
  await dialog.getByRole("combobox", { name: /^Year/ }).selectOption(student.year);
  await save();
  await expect(page.getByRole("heading", { name: student.name })).toBeVisible();

  await section("Matching Context").getByRole("button", { name: /^Edit/ }).click();
  for (const choice of [student.skill, student.role, TRACK, EVENT]) {
    await dialog.getByRole("checkbox", { name: choice, exact: true }).check();
  }
  await save();
  await expect(section("Matching Context").getByText(`${student.skill} · Intermediate`)).toBeVisible();

  await section("Contact Details").getByRole("button", { name: /^Edit/ }).click();
  await dialog.getByRole("button", { name: "Add Contact Method" }).click();
  await dialog.getByRole("combobox", { name: /^Contact Type/ }).selectOption({ label: "Discord" });
  await dialog.getByRole("textbox", { name: "Username or Link" }).fill(student.discord);
  await save();
  await expect(section("Contact Details").getByText(student.discord)).toBeVisible();
}

/** The local date and time `days` from now, as a datetime-local field wants it. */
function daysFromNow(days: number) {
  const date = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

async function publishPost(page: Page) {
  const next = page.getByRole("button", { name: "Next", exact: true });
  await page.goto("/");
  await page.getByRole("link", { name: "Post an opportunity" }).click();

  await page.getByRole("combobox", { name: "Hackathon / Event" }).selectOption({ label: EVENT });
  await page.getByLabel(/^Recruiting deadline/).fill(daysFromNow(5));
  await next.click();

  await expect(page.getByLabel(/^Project ideas/)).toBeVisible();
  const title = page.getByLabel("Post title (optional)");
  if (await title.isVisible()) await title.fill("Greenhouse Autopilot");
  await page.getByRole("combobox", { name: /tracks/ }).selectOption({ label: TRACK });
  await page.getByLabel(/^Project ideas/).fill(IDEA);
  await next.click();

  await page.getByRole("combobox", { name: "Open roles" }).selectOption({ label: ROLE });
  await page.getByRole("spinbutton", { name: "Spots remaining" }).fill("2");
  await page.getByRole("combobox", { name: "Preferred skills" }).selectOption({ label: blake.skill });
  await screenshot(page, "main-1-create-post");
  await next.click();

  await page.getByRole("button", { name: "Post", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Your opportunity is posted!" })).toBeVisible();
  await screenshot(page, "main-2-posted");
}

test("two new students find each other, connect, and only then see how to reach each other", async ({ browser }) => {
  test.setTimeout(180_000);

  const a = await newStudent(browser, avery.email);
  const aReceived = recordJson(a);
  await fillInProfile(a, avery);
  await publishPost(a);

  const b = await newStudent(browser, blake.email);
  const bReceived = recordJson(b);
  await fillInProfile(b, blake);
  await screenshot(b, "main-3-profile");
  await phoneScreenshot(b, "main-3-profile-phone");

  const averysPost = b.getByRole("article").filter({ hasText: avery.name });

  await test.step("Blake finds Avery's post", async () => {
    await b.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Opportunity" }).click();
    await b.getByRole("combobox", { name: "Role", exact: true }).selectOption({ label: ROLE });
    await b.getByRole("combobox", { name: "Track", exact: true }).selectOption({ label: TRACK });
    await expect(b).toHaveURL(/role=hardware-engineer/);
    await expect(b).toHaveURL(/interest=hardwareiot/);
    await expect(averysPost).toBeVisible();
    await expect(averysPost.getByText("2 spots left")).toBeVisible();
    await expect(averysPost.getByText(`Fits the ${ROLE} role`)).toBeVisible();
    await screenshot(b, "main-4-browse");
    await phoneScreenshot(b, "main-4-browse-phone");

    await averysPost.getByRole("link", { name: /^View details/ }).click();
    await expect(b.getByText(IDEA)).toBeVisible();
    await screenshot(b, "main-5-detail");
    await phoneScreenshot(b, "main-5-detail-phone");
    await expectNoContactDetails(b, bReceived, avery);
  });

  await test.step("Blake asks to join", async () => {
    await b.getByRole("button", { name: "Send request" }).click();
    const dialog = b.getByRole("dialog");
    await dialog.getByRole("combobox", { name: /^Role/ }).selectOption({ label: ROLE });
    await dialog.getByRole("textbox", { name: /^Add a note/ }).fill(NOTE);
    await screenshot(b, "main-6-request-dialog");
    await dialog.getByRole("button", { name: "Confirm" }).click();
    await expect(dialog.getByRole("heading", { name: "Your connection request is sent!" })).toBeVisible();
    await dialog.getByRole("button", { name: "Close confirmation" }).click();
    await expect(b.getByRole("link", { name: "Request sent" })).toBeFocused();

    await b.getByRole("link", { name: "Back to opportunities" }).click();
    await expect(averysPost.getByRole("link", { name: "Request sent" })).toBeVisible();
    await expectNoContactDetails(b, bReceived, avery);
  });

  await test.step("Avery sees the request and accepts it", async () => {
    await a.goto("/");
    const requests = a.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /^Requests/ });
    await expect(requests).toHaveAccessibleName(/1 waiting for your answer/);
    await screenshot(a, "main-7-badge");
    await phoneScreenshot(a, "main-7-badge-phone");
    await requests.click();

    const request = a.getByRole("article").filter({ hasText: blake.name });
    await expect(request.getByText(NOTE)).toBeVisible();
    await expect(request.getByText(ROLE).first()).toBeVisible();
    await screenshot(a, "main-8-request");
    await phoneScreenshot(a, "main-8-request-phone");
    await expectNoContactDetails(a, aReceived, blake);

    await request.getByRole("button", { name: "Accept" }).click();
    await request.getByRole("button", { name: "View Contact Details" }).click();
    await expect(a.getByRole("dialog").getByText(blake.discord)).toBeVisible();
    await screenshot(a, "main-9-contact-for-avery");
    await phoneScreenshot(a, "main-9-contact-for-avery-phone");

    await a.goto("/");
    await expect(a.getByRole("button", { name: "Profile" })).toBeVisible();
    await a.waitForLoadState("networkidle");
    await expect(requests).toHaveAccessibleName("Requests");
  });

  await test.step("Blake sees Avery's contact details and the new team", async () => {
    await b.goto("/requests");
    await b.getByRole("button", { name: /^Sent/ }).click();
    await b.getByRole("article").filter({ hasText: avery.name }).getByRole("button", { name: "View Contact Details" }).click();
    await expect(b.getByRole("dialog").getByText(avery.discord)).toBeVisible();
    await screenshot(b, "main-10-contact-for-blake");
    // Proves the recorder would have caught the details had they been sent earlier.
    expect(await bReceived()).toContain(avery.discord);

    await b.goto("/opportunities?role=hardware-engineer");
    await expect(averysPost.getByRole("link", { name: "On this team" })).toBeVisible();
    await expect(averysPost.getByText("1 spot left")).toBeVisible();
    await screenshot(b, "main-11-on-this-team");
    await averysPost.getByRole("link", { name: /^View details/ }).click();
    await expect(b.getByRole("heading", { level: 1, name: "Greenhouse Autopilot" })).toBeVisible();
    await expect(b.getByText("You’re on this team.")).toBeVisible();
    await expect(b.getByText("Loading team…")).toHaveCount(0);
    await screenshot(b, "main-12-team-detail");
    await phoneScreenshot(b, "main-12-team-detail-phone");
  });
});
