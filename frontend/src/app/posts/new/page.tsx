"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { Navbar } from "@/components/navbar";
import { PostLoader } from "./post-loader";

function CreatePost() {
  const { bfcacheId } = useRouter();
  const draftId = useSearchParams().get("draft");
  return <PostLoader key={`${bfcacheId}:${draftId ?? "new"}`} postId={draftId ?? undefined} />;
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
