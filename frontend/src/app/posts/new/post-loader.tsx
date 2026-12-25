"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { postsApi, PostsApiError, type CatalogEntry, type EventEntry, type OwnPost } from "../posts-api";
import { postStatus } from "../post-status";
import { PostForm } from "./post-form";

type FormData = {
  post?: OwnPost;
  events: EventEntry[];
  tracks: CatalogEntry[];
  roles: CatalogEntry[];
  skills: CatalogEntry[];
};

/** Loads the form's options, and the draft (or with `edit`, the published post) it starts from. */
export function PostLoader({ postId, edit = false }: { postId?: string; edit?: boolean }) {
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{ data?: FormData; error?: string; signedOut?: boolean; locked?: boolean }>();
  const loaded = useRef(false);

  useEffect(() => {
    // Returning to this kept-alive page runs the effect again; loading twice could replace unsaved answers with an error.
    if (loaded.current) return;
    const controller = new AbortController();
    const options = { signal: controller.signal };

    async function load() {
      try {
        const [events, tracks, roles, skills, post] = await Promise.all([
          postsApi<EventEntry[]>("events/", options),
          postsApi<CatalogEntry[]>("interests/", options),
          postsApi<CatalogEntry[]>("roles/", options),
          postsApi<CatalogEntry[]>("skills/", options),
          postId ? postsApi<OwnPost>(`opportunities/${encodeURIComponent(postId)}/`, options) : undefined,
        ]);
        if (controller.signal.aborted) return;
        if (post && !post.is_owner) throw new PostsApiError("Not the owner.", 404);
        if (post && edit && postStatus(post, Date.now()) !== "Active") {
          setResult({ locked: true, error: post.status === "draft" ? "This post is still a draft." : "Closed and expired posts can’t be edited." });
          return;
        }
        if (post && !edit && post.status !== "draft") {
          setResult({ locked: true, error: "This draft has already been published." });
          return;
        }
        loaded.current = true;
        setResult({ data: { events, tracks, roles, skills, post } });
      } catch (error) {
        if (controller.signal.aborted) return;
        const status = error instanceof PostsApiError ? error.status : 0;
        setResult({
          error: status === 404 ? `This ${edit ? "post" : "draft"} isn’t available.`
            : error instanceof Error ? error.message : "Could not load the post form.",
          signedOut: [401, 403].includes(status),
        });
      }
    }
    void load();
    return () => controller.abort();
  }, [edit, postId, retry]);

  if (!result) return <p role="status" className="text-sm text-gray-600">Loading post form…</p>;
  if (result.data) return <PostForm {...result.data} />;

  const path = edit ? `/posts/${postId}/edit` : postId ? `/posts/new?draft=${encodeURIComponent(postId)}` : "/posts/new";
  return (
    <div role="alert" className="rounded-lg border border-gray-200 bg-white p-4 text-sm">
      <p>{result.signedOut ? `Sign in to ${edit ? "edit this" : "create a"} post.` : result.error}</p>
      {result.signedOut ? <Link href={`/login?next=${encodeURIComponent(path)}`} className="mt-2 inline-block underline">Sign in</Link>
        : result.locked ? <Link href={`/posts/${postId}`} className="mt-2 inline-block underline">Manage this post</Link> : (
          <button type="button" className="mt-2 underline" onClick={() => {
            setResult(undefined);
            setRetry((value) => value + 1);
          }}>Try again</button>
        )}
    </div>
  );
}
