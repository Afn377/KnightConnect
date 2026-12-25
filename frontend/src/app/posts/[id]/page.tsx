"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Suspense, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Navbar } from "@/components/navbar";
import { api, ApiError } from "@/lib/api";
import { studentName } from "@/lib/students";
import type { OwnPost } from "../posts-api";
import { canAnswerRequests, canReopen, deadlineText, postStatus, postTitle, statusTone } from "../post-status";
import { Feedback, type FeedbackMessage } from "./feedback";
import { loadManagedPost, type ManagedPost, type PostRequest, type RequestPage, type TeamMember } from "./manage-data";
import { StudentHeading } from "./student-heading";
import { SuggestedTeammates } from "./suggested-teammates";
import { WaitingRequest } from "./waiting-request";

const primary = "rounded-md bg-(--color-scarlet) px-4 py-2 text-center text-sm font-semibold text-white hover:bg-(--color-scarlet-dark) disabled:opacity-60";
const secondary = "rounded-md border border-gray-300 bg-white px-4 py-2 text-center text-sm font-medium hover:bg-gray-50 disabled:opacity-60";
const danger = "rounded-md border border-gray-300 bg-white px-4 py-2 text-center text-sm font-medium text-(--color-scarlet-dark) hover:bg-red-50 disabled:opacity-60";
const sentDate = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "America/New_York" });

function focusHeading(heading: HTMLHeadingElement | null) {
  heading?.focus();
}

function without(page: RequestPage, id: string): RequestPage {
  const results = page.results.filter((request) => request.id !== id);
  return { count: page.count - (page.results.length - results.length), results };
}

/** What a draft still needs before the API will publish it. */
function missingFromDraft(post: OwnPost, now: number) {
  return [
    !post.title && "a title",
    (!post.expires_at || Date.parse(post.expires_at) <= now) && "a recruiting deadline in the future",
    !post.roles.length && "an open role",
    !post.commitment && "the commitment you need",
  ].filter((item) => item !== false);
}

function statusNote(post: OwnPost, now: number) {
  if (canReopen(post, now)) return "You withdrew this post, so other students can’t find it. You can still answer waiting requests, or reopen it, until the deadline.";
  if (post.close_reason === "filled") return "Your team is complete, so recruiting is closed.";
  if (post.close_reason === "moderation") return "This post was removed by a moderator.";
  if (post.status === "closed") return "You withdrew this post, and its deadline has now passed.";
  if (postStatus(post, now) === "Expired") return "The recruiting deadline has passed, so other students can’t find this post.";
  return "";
}

function Team({ post, team }: { post: OwnPost; team: TeamMember[] }) {
  const headingId = useId();
  const { spots_remaining: spots } = post;
  return (
    <section aria-labelledby={headingId} className="h-fit rounded-lg border border-(--color-scarlet-border) bg-(--color-scarlet-surface) p-4 md:col-start-2 md:row-span-3 md:row-start-1">
      <h2 id={headingId} className="font-bold">Team</h2>
      <p className="mt-1 text-sm text-gray-700">
        {post.confirmed} of {post.team_capacity} confirmed · {spots ? `${spots} ${spots === 1 ? "spot" : "spots"} left` : "no spots left"}
      </p>
      <ul className="mt-4 space-y-4">
        {team.map((member) => (
          <li key={member.id}>
            <StudentHeading student={{ ...member, avatar_url: null }} postId={post.id} />
            <p className="mt-1 pl-13 text-xs font-medium text-gray-700">{member.is_owner ? "You, team owner" : member.role?.name ?? "No role chosen"}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ManagePost({ id, onAnswered }: { id: string; onAnswered: () => void }) {
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState<ManagedPost>();
  const [failure, setFailure] = useState<ApiError>();
  const [busy, setBusy] = useState<string>();
  const [feedback, setFeedback] = useState<FeedbackMessage>();
  const [confirming, setConfirming] = useState<"withdraw" | "delete">();
  const [confirmError, setConfirmError] = useState("");
  const [deleted, setDeleted] = useState(false);
  const acting = useRef(false);
  const requestsId = useId();
  const invitesId = useId();

  useEffect(() => {
    if (deleted) return;
    const controller = new AbortController();
    loadManagedPost(id, controller.signal)
      .then((loaded) => {
        if (controller.signal.aborted) return;
        setData(loaded);
        setFailure(undefined);
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setFailure(error instanceof ApiError ? error : new ApiError("Could not load this post.", 0));
      });
    return () => controller.abort();
  }, [deleted, id, revision]);

  // This page stays mounted when hidden, so messages and open questions would still be here on the next visit.
  useLayoutEffect(() => () => {
    setFeedback(undefined);
    setConfirming(undefined);
  }, []);

  function reload() {
    setRevision((value) => value + 1);
  }

  /** Runs one change at a time and returns whether it worked. */
  async function act(key: string, path: string, section: FeedbackMessage["section"], method = "POST") {
    if (acting.current) return false;
    acting.current = true;
    setBusy(key);
    setFeedback(undefined);
    setConfirmError("");
    try {
      await api(path, { method });
      return true;
    } catch (error) {
      const message = error instanceof ApiError ? error.message : "Could not update this post.";
      if (confirming) setConfirmError(message);
      else setFeedback({ section, message, error: true });
      // The post or request has changed since it was loaded, so show what it is now.
      if (error instanceof ApiError && [404, 409].includes(error.status)) reload();
      return false;
    } finally {
      acting.current = false;
      setBusy(undefined);
    }
  }

  async function changePost(action: "close" | "reopen" | "publish", message: string) {
    if (!await act(action, `opportunities/${id}/${action}/`, "post")) return;
    setConfirming(undefined);
    setFeedback({ section: "post", message });
    reload();
  }

  async function deletePost(isDraft: boolean) {
    if (!await act("delete", `opportunities/${id}/${isDraft ? "?draft_only=1" : ""}`, "post", "DELETE")) return;
    setConfirming(undefined);
    setDeleted(true);
  }

  async function answer(request: PostRequest, choice: "accept" | "decline") {
    if (!await act(request.id, `requests/${request.id}/${choice}/`, "requests")) return;
    onAnswered();
    const name = studentName(request.sender);
    const lastSpot = data?.post.spots_remaining === 1;
    setData((current) => current && { ...current, incoming: without(current.incoming, request.id) });
    setFeedback({
      section: "requests",
      message: choice === "decline" ? `You declined ${name}’s request.` : (
        <>
          {name} is on your team. Their contact details are now in <Link href="/requests" className="underline">Requests</Link>.
          {lastSpot && " Your team is complete, so recruiting is closed."}
        </>
      ),
    });
    reload();
  }

  function invited(invite: PostRequest) {
    setData((current) => current && {
      ...current, outgoing: { count: current.outgoing.count + 1, results: [invite, ...current.outgoing.results] },
    });
    setFeedback({ section: "invites", message: `Invite sent to ${studentName(invite.recipient)}.` });
    reload();
  }

  async function withdrawInvite(invite: PostRequest) {
    if (!await act(invite.id, `requests/${invite.id}/cancel/`, "invites")) return;
    setData((current) => current && { ...current, outgoing: without(current.outgoing, invite.id) });
    setFeedback({ section: "invites", message: `Your invite to ${studentName(invite.recipient)} was withdrawn.` });
    reload();
  }

  if (deleted) {
    return (
      <div className="rounded-lg border border-gray-200 bg-white p-5 text-sm">
        <h1 ref={focusHeading} tabIndex={-1} className="text-lg font-bold focus:outline-none">{data?.post.status === "draft" ? "Draft deleted" : "Post deleted"}</h1>
        {data?.post.status !== "draft" && (
          <p className="mt-1">People you already connected with, and their contact details, are still in <Link href="/requests" className="text-(--color-scarlet) underline">Requests</Link>.</p>
        )}
        <Link href="/posts" className="mt-3 inline-block text-(--color-scarlet) underline">Back to your posts</Link>
      </div>
    );
  }
  if (failure && (!data || failure.signedOut || failure.status === 404)) {
    const missing = failure.status === 404;
    return (
      <div role="alert" className="rounded-lg border border-gray-200 bg-white p-5 text-sm">
        <h1 className="text-lg font-bold">{failure.signedOut ? "Sign in to manage this post" : missing ? "This post isn’t available" : "Could not load this post"}</h1>
        {failure.signedOut ? (
          <Link href={`/login?next=${encodeURIComponent(`/posts/${id}`)}`} className="mt-2 inline-block text-(--color-scarlet) underline">Sign in</Link>
        ) : missing ? (
          <p className="mt-1">It may have been deleted, or it belongs to someone else. <Link href="/posts" className="text-(--color-scarlet) underline">See your posts</Link></p>
        ) : (
          <>
            <p className="mt-1">{failure.message}</p>
            <button type="button" onClick={reload} className="mt-2 text-(--color-scarlet) underline">Try again</button>
          </>
        )}
      </div>
    );
  }
  if (!data) return <p role="status" className="text-sm text-gray-600">Loading your post…</p>;

  const { post, team, incoming, outgoing, loadedAt } = data;
  const status = postStatus(post, loadedAt);
  const title = postTitle(post);
  const answerable = canAnswerRequests(post, loadedAt);
  const note = statusNote(post, loadedAt);
  const missing = status === "Draft" ? missingFromDraft(post, loadedAt) : [];
  const invitesShown = answerable && (outgoing.count > 0 || feedback?.section === "invites");

  return (
    <>
      <header className="mb-6">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <h1 className="min-w-0 break-words text-2xl font-bold">{title}</h1>
          <span className={`tag shrink-0 ${statusTone(status)}`}>{status}</span>
        </div>
        <p className="mt-1.5 text-sm text-gray-600">
          {[
            post.event?.name,
            post.expires_at && `${status === "Active" ? "Recruiting closes" : "Recruiting deadline"} ${deadlineText(post.expires_at)}`,
          ].filter(Boolean).join(" · ")}
        </p>
        {note && <p className="mt-2 text-sm">{note}</p>}
        {status === "Draft" && (
          <p className="mt-2 text-sm">
            Only you can see this draft.{missing.length > 0 && ` Before you can publish it, add ${new Intl.ListFormat("en-US").format(missing)}.`}
          </p>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          {status === "Draft" && (
            <>
              <Link href={`/posts/new?draft=${post.id}`} className={missing.length ? primary : secondary}>Resume draft</Link>
              {!missing.length && (
                <button type="button" className={primary} disabled={!!busy} onClick={() => void changePost("publish", "Your post is live. Students can now find it and ask to join.")}>
                  {busy === "publish" ? "Publishing…" : "Publish"}
                </button>
              )}
            </>
          )}
          {status === "Active" && <Link href={`/posts/${post.id}/edit`} className={primary}>Edit post</Link>}
          {canReopen(post, loadedAt) && (
            <button type="button" className={primary} disabled={!!busy} onClick={() => void changePost("reopen", "Your post is open again.")}>
              {busy === "reopen" ? "Reopening…" : "Reopen post"}
            </button>
          )}
          {status !== "Draft" && <Link href={`/opportunities/${post.id}?from=posts`} className={secondary}>{status === "Active" ? "View as others see it" : "View post"}</Link>}
          {status === "Active" && <button type="button" className={danger} disabled={!!busy} onClick={() => { setConfirmError(""); setConfirming("withdraw"); }}>Withdraw post</button>}
          <button type="button" className={danger} disabled={!!busy} onClick={() => { setConfirmError(""); setConfirming("delete"); }}>{status === "Draft" ? "Delete draft" : "Delete post"}</button>
        </div>
      </header>
      <Feedback feedback={feedback} section="post" />
      {failure && (
        <p role="alert" className="mb-4 text-sm text-red-700">
          Could not refresh this post. <button type="button" className="underline" onClick={reload}>Try again</button>
        </p>
      )}

      {status !== "Draft" && (
        <div className="grid items-start gap-6 md:grid-cols-[minmax(0,1fr)_16rem]">
          <section aria-labelledby={requestsId} className="border-t border-gray-200 pt-5">
            <h2 id={requestsId} className="mb-3 text-lg font-bold">Requests waiting for you{answerable && incoming.count > 0 && ` (${incoming.count})`}</h2>
            <Feedback feedback={feedback} section="requests" />
            {!answerable ? (
              <p className="text-sm text-gray-600">This post no longer takes requests. People already on your team are in <Link href="/requests" className="text-(--color-scarlet) underline">Requests</Link>.</p>
            ) : incoming.results.length ? (
              <ul className="grid gap-3 lg:grid-cols-2">
                {incoming.results.map((request) => (
                  <WaitingRequest key={request.id} request={request} postId={post.id} busy={busy === request.id} disabled={!!busy}
                    onAnswer={(choice) => void answer(request, choice)} />
                ))}
              </ul>
            ) : <p className="rounded-lg border border-dashed border-gray-300 bg-white p-4 text-sm text-gray-600">No one is waiting for an answer.</p>}
            {answerable && incoming.count > incoming.results.length && (
              <p className="mt-3 text-sm text-gray-600">Showing the newest {incoming.results.length}. Answer some of these to see the rest.</p>
            )}
          </section>

          <Team post={post} team={team} />

          {invitesShown && (
            <section aria-labelledby={invitesId} className="border-t border-gray-200 pt-5">
              <h2 id={invitesId} className="mb-3 text-lg font-bold">Invites waiting for an answer{outgoing.count > 0 && ` (${outgoing.count})`}</h2>
              <Feedback feedback={feedback} section="invites" />
              <ul className="space-y-2">
                {outgoing.results.map((invite) => (
                  <li key={invite.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-gray-200 bg-white p-3">
                    <div className="min-w-0">
                      <StudentHeading student={invite.recipient} postId={post.id} />
                      <p className="mt-1 text-xs text-gray-600">{invite.role ? `Invited as ${invite.role.name}` : "Invited to any open role"} on {sentDate.format(new Date(invite.created_at))}</p>
                    </div>
                    <button type="button" disabled={!!busy} onClick={() => void withdrawInvite(invite)}
                      aria-label={`Withdraw invite to ${studentName(invite.recipient)}`} className={danger}>
                      {busy === invite.id ? "Withdrawing…" : "Withdraw invite"}
                    </button>
                  </li>
                ))}
              </ul>
              {outgoing.count > outgoing.results.length && <p className="mt-3 text-sm text-gray-600">Showing the newest {outgoing.results.length}.</p>}
            </section>
          )}

          {status === "Active" && post.spots_remaining > 0 && <SuggestedTeammates data={data} onInvited={invited} />}
        </div>
      )}

      {confirming === "withdraw" && (
        <ConfirmDialog title={`Withdraw “${title}”?`} label="Withdraw post" busyLabel="Withdrawing…" busy={busy === "close"} error={confirmError}
          onClose={() => setConfirming(undefined)}
          onConfirm={() => void changePost("close", "Post withdrawn. You can reopen it until the deadline.")}>
          <p>Other students can no longer find it, and no one new can ask to join. You can still answer waiting requests, or reopen the post, until the deadline.</p>
        </ConfirmDialog>
      )}
      {confirming === "delete" && (
        <ConfirmDialog title={`Delete “${title}”?`} label={status === "Draft" ? "Delete draft" : "Delete post"} busyLabel="Deleting…" busy={busy === "delete"} error={confirmError}
          onClose={() => setConfirming(undefined)}
          onConfirm={() => void deletePost(status === "Draft")}>
          {status === "Draft" ? <p>This can’t be undone.</p> : (
            <>
              <p><strong>Deleted:</strong> the post, and any requests or invites still waiting for an answer.</p>
              <p><strong>Kept:</strong> people you already connected with, and their contact details, stay in Requests.</p>
              <p>This can’t be undone.</p>
            </>
          )}
        </ConfirmDialog>
      )}
    </>
  );
}

function ManagePostRoute({ onAnswered }: { onAnswered: () => void }) {
  const { id } = useParams<{ id: string }>();
  const { bfcacheId } = useRouter();
  return <ManagePost key={`${bfcacheId}:${id}`} id={id} onAnswered={onAnswered} />;
}

export default function ManagePostPage() {
  const [answered, setAnswered] = useState(0);
  return (
    <main className="min-h-screen border-t-4 border-(--color-scarlet) bg-[#FAFAFA] text-gray-900">
      <Suspense fallback={<div aria-hidden="true" className="h-[89px] border-b border-gray-200" />}>
        <Navbar refreshKey={answered} />
      </Suspense>
      <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8">
        <Link href="/posts" className="mb-5 inline-flex items-center gap-1.5 text-sm font-medium text-gray-600 hover:text-(--color-scarlet)">
          <ArrowLeft size={16} aria-hidden="true" /> Back to posts
        </Link>
        <Suspense fallback={<p role="status" className="text-sm text-gray-600">Loading your post…</p>}>
          <ManagePostRoute onAnswered={() => setAnswered((count) => count + 1)} />
        </Suspense>
      </div>
    </main>
  );
}
