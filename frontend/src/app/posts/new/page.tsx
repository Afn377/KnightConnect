"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { Navbar } from "@/components/navbar";
import { postsApi, PostsApiError, type CatalogEntry, type EventEntry, type OwnPost } from "../posts-api";
import { PostForm } from "./post-form";

type FormData = {
  draft?: OwnPost;
  events: EventEntry[];
  tracks: CatalogEntry[];
  roles: CatalogEntry[];
  skills: CatalogEntry[];
};

function CreatePost() {
  const { bfcacheId } = useRouter();
  const draftId = useSearchParams().get("draft");
  return <PostLoader key={`${bfcacheId}:${draftId ?? "new"}`} draftId={draftId} />;
}

function PostLoader({ draftId }: { draftId: string | null }) {
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{ data?: FormData; error?: string; signedOut?: boolean }>();

  const loaded = useRef(false);

  useEffect(() => {
    // Returning to this kept-alive page runs the effect again; loading twice could replace unsaved answers with an error.
    if (loaded.current) return;
    const controller = new AbortController();
    const options = { signal: controller.signal };

    async function load() {
      try {
        const [events, tracks, roles, skills, draft] = await Promise.all([
          postsApi<EventEntry[]>("events/", options),
          postsApi<CatalogEntry[]>("interests/", options),
          postsApi<CatalogEntry[]>("roles/", options),
          postsApi<CatalogEntry[]>("skills/", options),
          draftId ? postsApi<OwnPost>(`opportunities/${encodeURIComponent(draftId)}/`, options) : undefined,
        ]);
        if (draft && (!draft.is_owner || draft.status !== "draft")) throw new Error("This draft is unavailable.");
        if (controller.signal.aborted) return;
        loaded.current = true;
        setResult({ data: { events, tracks, roles, skills, draft } });
      } catch (error) {
        if (controller.signal.aborted) return;
        setResult({
          error: error instanceof Error ? error.message : "Could not load the post form.",
          signedOut: error instanceof PostsApiError && [401, 403].includes(error.status),
        });
      }
    }
    void load();
    return () => controller.abort();
  }, [draftId, retry]);

  if (!result) return <p role="status" className="text-sm text-gray-600">Loading post form…</p>;
  if (result.data) return <PostForm {...result.data} />;
  return (
    <div role="alert" className="rounded-lg border border-gray-200 bg-white p-4 text-sm">
      <p>{result.signedOut ? "Sign in to create a post." : result.error}</p>
      {result.signedOut ? <Link href={`/login?next=${encodeURIComponent(draftId ? `/posts/new?draft=${encodeURIComponent(draftId)}` : "/posts/new")}`} className="mt-2 inline-block underline">Sign in</Link> : (
        <button type="button" className="mt-2 underline" onClick={() => {
          setResult(undefined);
          setRetry((value) => value + 1);
        }}>Try again</button>
      )}
    </div>
  );
}

export default function CreatePostPage() {
  return (
    <main className="min-h-screen border-t-4 border-(--color-scarlet) bg-[#FAFAFA] text-gray-900">
      <Navbar />
      <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8">
        <Link href="/posts" className="mb-5 inline-flex items-center gap-1.5 text-sm font-medium text-gray-600 hover:text-(--color-scarlet)">
          <ArrowLeft size={16} aria-hidden="true" /> Back to posts
        </Link>
        <header className="mb-7">
          <h1 className="text-2xl font-bold">Create a new post</h1>
          <p className="mt-1 text-sm text-gray-600">Tell potential teammates what your team needs for a hackathon.</p>
        </header>
        <Suspense fallback={<p role="status" className="text-sm text-gray-600">Loading post form…</p>}>
          <CreatePost />
        </Suspense>
      </div>
    </main>
  );
}
