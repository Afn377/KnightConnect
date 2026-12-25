import type { OwnPost } from "./posts-api";

type Timing = Pick<OwnPost, "status" | "close_reason" | "expires_at">;

const deadlineFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "America/New_York" });

export function deadlineText(expiresAt: string) {
  return `${deadlineFormat.format(new Date(expiresAt))} ET`;
}

function beforeDeadline(post: Timing, now: number) {
  return !!post.expires_at && Date.parse(post.expires_at) > now;
}

/** What the owner sees. An open post past its deadline is over even before the hourly job marks it expired. */
export function postStatus(post: Timing, now: number) {
  if (post.status === "draft") return "Draft";
  if (post.status === "closed") return "Closed";
  return post.status === "open" && beforeDeadline(post, now) ? "Active" : "Expired";
}

export function statusTone(status: ReturnType<typeof postStatus>) {
  return status === "Active" ? "tag--positive" : status === "Expired" ? "tag--negative" : "";
}

/** Only a post its owner withdrew can be reopened, and only until its deadline. */
export function canReopen(post: Timing, now: number) {
  return post.status === "closed" && post.close_reason === "owner_closed" && beforeDeadline(post, now);
}

/** Withdrawing a post leaves its waiting requests open to answer until the deadline. */
export function canAnswerRequests(post: Timing, now: number) {
  return postStatus(post, now) === "Active" || canReopen(post, now);
}

export function postTitle(post: OwnPost) {
  return post.title || "Untitled hackathon post";
}
