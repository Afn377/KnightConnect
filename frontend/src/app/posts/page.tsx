"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useEffect, useLayoutEffect, useState } from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Navbar } from "@/components/navbar";
import { canReopen, deadlineText, postStatus, postTitle, statusTone } from "./post-status";
import { postsApi, PostsApiError, type OwnPost } from "./posts-api";

const tabs = [
  ["all", "All Posts"], ["active", "Active Posts"], ["expired", "Expired Posts"],
  ["closed", "Closed Posts"], ["draft", "Drafts"],
] as const;
type Tab = (typeof tabs)[number][0];
type PostsResponse = {
  results: OwnPost[];
  counts: Record<Tab, number>;
  previous: string | null;
  next: string | null;
};
type Action = "withdraw" | "reopen" | "delete";

const actions = {
  withdraw: { label: "Withdraw post", busy: "Withdrawing…", done: "Post withdrawn. Find it under Closed Posts." },
  reopen: { label: "Reopen post", busy: "Reopening…", done: "Post reopened. Students can find it again." },
  delete: { label: "Delete draft", busy: "Deleting…", done: "Draft deleted." },
};

function CreatePostLink() {
  return (
    <Link href="/posts/new" className="inline-flex items-center justify-center gap-2 rounded-md bg-(--color-scarlet) px-4 py-2.5 text-sm font-semibold text-white hover:bg-(--color-scarlet-dark)">
      <Plus size={17} aria-hidden="true" /> Create a new opportunity
    </Link>
  );
}

function PostCard({ post, loadedAt, updating, onAction }: {
  post: OwnPost;
  loadedAt: number;
  updating: string | null;
  onAction: (post: OwnPost, action: Action) => void;
}) {
  const status = postStatus(post, loadedAt);
  const title = postTitle(post);
  const action: Action | undefined = status === "Draft" ? "delete" : status === "Active" ? "withdraw"
    : canReopen(post, loadedAt) ? "reopen" : undefined;
  return (
    <article className="flex flex-col gap-3 rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
      <header className="flex justify-between gap-2 border-b border-gray-200 pb-3">
        <div className="min-w-0">
          <h3 className="break-words font-bold">{title}</h3>
          {post.event && <p className="mt-1 text-xs text-gray-600">{post.event.name}</p>}
        </div>
        <span className={`tag shrink-0 whitespace-nowrap ${statusTone(status)}`}>
          {status}
        </span>
      </header>
      <div>
        <p className="mb-1 text-sm text-gray-600">Open roles</p>
        <ul className="flex flex-wrap gap-1.5 text-xs">
          {post.roles.map(({ role }) => <li key={role.slug} className="tag">{role.name}</li>)}
        </ul>
        {!post.roles.length && <p className="text-xs text-gray-500">None listed</p>}
      </div>
      {post.expires_at && (
        <div>
          <p className="text-sm text-gray-600">{status === "Active" ? "Recruiting closes" : "Recruiting deadline"}</p>
          <time dateTime={post.expires_at} className="text-xs font-semibold">{deadlineText(post.expires_at)}</time>
        </div>
      )}
      {status !== "Draft" && (
        <dl className="grid grid-cols-2 gap-2">
          <div>
            <dt className="text-sm text-gray-600">Pending requests</dt>
            <dd className="text-xs font-semibold">{post.pending_requests ?? 0}</dd>
          </div>
          <div>
            <dt className="text-sm text-gray-600">Team</dt>
            <dd className="text-xs font-semibold">{post.confirmed} of {post.team_capacity} confirmed</dd>
          </div>
        </dl>
      )}
      <div className={`mt-auto grid gap-2 ${action ? "sm:grid-cols-2" : ""}`}>
        <Link
          href={status === "Draft" ? `/posts/new?draft=${encodeURIComponent(post.id)}` : `/posts/${post.id}`}
          aria-label={`${status === "Draft" ? "Resume draft" : "Manage post"}: ${title}`}
          className="rounded-md border border-gray-300 px-3 py-2 text-center text-sm font-medium hover:bg-gray-50 hover:text-(--color-scarlet)"
        >
          {status === "Draft" ? "Resume draft" : "Manage post"}
        </Link>
        {action && (
          <button type="button" disabled={updating !== null} onClick={() => onAction(post, action)}
            aria-label={`${actions[action].label}: ${title}`}
            className={`rounded-md border border-gray-300 px-3 py-2 text-sm font-medium disabled:opacity-60 ${action === "reopen" ? "hover:bg-gray-50" : "text-(--color-scarlet-dark) hover:bg-red-50"}`}>
            {updating === post.id ? actions[action].busy : actions[action].label}
          </button>
        )}
      </div>
    </article>
  );
}

export default function PostsPage() {
  const [tab, setTab] = useState<Tab>("all");
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [updating, setUpdating] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<{ post: OwnPost; action: "withdraw" | "delete" }>();
  const [actionFeedback, setActionFeedback] = useState<{ message: string; error: boolean }>();
  const key = `${tab}:${page}:${retry}`;
  const [result, setResult] = useState<{ key: string; data?: PostsResponse; error?: string; signedOut?: boolean; loadedAt: number }>();
  const current = result?.key === key ? result : undefined;
  const counts = result?.data?.counts;

  async function updatePost(post: OwnPost, action: Action) {
    if (updating) return;
    setUpdating(post.id);
    setActionFeedback(undefined);
    const path = `opportunities/${encodeURIComponent(post.id)}/`;
    try {
      if (action === "delete") await postsApi(`${path}?draft_only=1`, { method: "DELETE" });
      else await postsApi(`${path}${action === "withdraw" ? "close" : "reopen"}/`, { method: "POST" });
      setPage(1);
      setRetry((value) => value + 1);
      setActionFeedback({ message: actions[action].done, error: false });
    } catch (error) {
      setActionFeedback({ message: error instanceof Error ? error.message : "Could not update the post.", error: true });
      // The post has changed since the list was loaded, for example in another tab.
      if (error instanceof PostsApiError && [404, 409].includes(error.status)) setRetry((value) => value + 1);
    } finally {
      setConfirming(undefined);
      setUpdating(null);
    }
  }

  // This page stays mounted when hidden, so an old message would still be here on the next visit.
  useLayoutEffect(() => () => {
    setActionFeedback(undefined);
    setConfirming(undefined);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ type: "hackathon", page: String(page) });
    if (tab !== "all") query.set("status", tab);
    postsApi<PostsResponse>(`opportunities/mine/?${query}`, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setResult({ key, data, loadedAt: Date.now() });
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        // The API answers 404 when posts were removed and this page no longer exists.
        if (error instanceof PostsApiError && error.status === 404 && page > 1) {
          setPage(page - 1);
          return;
        }
        setResult({
          key,
          error: error instanceof Error ? error.message : "Could not load your posts.",
          signedOut: error instanceof PostsApiError && [401, 403].includes(error.status),
          loadedAt: Date.now(),
        });
      });
    return () => controller.abort();
  }, [key, page, tab]);

  return (
    <main className="min-h-screen border-t-4 border-(--color-scarlet) bg-[#FAFAFA] text-gray-900">
      <Navbar />
      <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8">
        <header className="mb-5 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold">Your posts</h1>
            <p className="mt-1 text-sm text-gray-600">Manage your hackathon recruiting posts.</p>
          </div>
          <CreatePostLink />
        </header>
        <div aria-label="Post status" role="group" className="mb-5 inline-flex flex-wrap overflow-hidden rounded-md border border-gray-300 bg-white">
          {tabs.map(([value, label]) => (
            <button key={value} type="button" aria-pressed={tab === value}
              onClick={() => { setTab(value); setPage(1); }}
              className={`px-3 py-2 text-sm font-medium ${tab === value ? "bg-(--color-scarlet) text-white" : "text-gray-700 hover:bg-gray-100"}`}>
              {label}{value !== "all" && counts ? ` (${counts[value]})` : ""}
            </button>
          ))}
        </div>
        <section className="border-t border-gray-200 pt-5" aria-busy={!current}>
          <h2 className="mb-3 text-lg font-bold">{tab === "all" ? "All posts" : tabs.find(([value]) => value === tab)?.[1]}</h2>
          {actionFeedback && (
            <p role={actionFeedback.error ? "alert" : "status"}
              className={`mb-3 text-sm ${actionFeedback.error ? "text-red-700" : "text-green-700"}`}>
              {actionFeedback.message}
            </p>
          )}
          {!current && <p role="status" className="text-sm text-gray-600">Loading your posts…</p>}
          {current?.error && (
            <div role="alert" className="rounded-lg border border-gray-200 bg-white p-4 text-sm">
              <p>{current.signedOut ? "Sign in to view your posts." : current.error}</p>
              {current.signedOut
                ? <Link href={`/login?next=${encodeURIComponent("/posts")}`} className="mt-2 inline-block underline">Sign in</Link>
                : <button type="button" className="mt-2 underline" onClick={() => setRetry((value) => value + 1)}>Try again</button>}
            </div>
          )}
          {current?.data && (current.data.results.length ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {current.data.results.map((post) => (
                <PostCard key={post.id} post={post} loadedAt={current.loadedAt} updating={updating} onAction={(target, action) => {
                    if (action === "reopen") void updatePost(target, action);
                    else setConfirming({ post: target, action });
                  }} />
              ))}
            </div>
          ) : (
            <p className="rounded-lg border border-dashed border-gray-300 bg-white p-5 text-sm text-gray-600">No posts in this category.</p>
          ))}
          {current?.data && (current.data.previous || current.data.next) && (
            <nav aria-label="Post pages" className="mt-4 flex justify-end gap-3 text-sm">
              <button type="button" disabled={!current.data.previous} onClick={() => setPage(page - 1)} className="underline disabled:opacity-50">Previous</button>
              <span>Page {page}</span>
              <button type="button" disabled={!current.data.next} onClick={() => setPage(page + 1)} className="underline disabled:opacity-50">Next</button>
            </nav>
          )}
        </section>
      </div>
      {confirming && (
        <ConfirmDialog title={`${confirming.action === "delete" ? "Delete" : "Withdraw"} “${postTitle(confirming.post)}”?`}
          label={actions[confirming.action].label} busyLabel={actions[confirming.action].busy} busy={updating !== null}
          onClose={() => setConfirming(undefined)}
          onConfirm={() => void updatePost(confirming.post, confirming.action)}>
          <p>{confirming.action === "delete" ? "This can’t be undone."
            : "This closes recruiting. Pending requests can still be reviewed, and you can reopen the post, until the deadline."}</p>
        </ConfirmDialog>
      )}
    </main>
  );
}
