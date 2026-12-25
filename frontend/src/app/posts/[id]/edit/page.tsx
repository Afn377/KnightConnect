"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Suspense } from "react";
import { Navbar } from "@/components/navbar";
import { PostLoader } from "../../new/post-loader";

function EditPost() {
  const { id } = useParams<{ id: string }>();
  const { bfcacheId } = useRouter();
  return (
    <>
      <Link href={`/posts/${id}`} className="mb-5 inline-flex items-center gap-1.5 text-sm font-medium text-gray-600 hover:text-(--color-scarlet)">
        <ArrowLeft size={16} aria-hidden="true" /> Back to managing this post
      </Link>
      <header className="mb-7">
        <h1 className="text-2xl font-bold">Edit post</h1>
        <p className="mt-1 text-sm text-gray-600">Changes show up for everyone as soon as you save them.</p>
      </header>
      <PostLoader key={`${bfcacheId}:${id}`} postId={id} edit />
    </>
  );
}

export default function EditPostPage() {
  return (
    <main className="min-h-screen border-t-4 border-(--color-scarlet) bg-[#FAFAFA] text-gray-900">
      <Suspense fallback={<div aria-hidden="true" className="h-[89px] border-b border-gray-200" />}>
        <Navbar />
      </Suspense>
      <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8">
        <Suspense fallback={<p role="status" className="text-sm text-gray-600">Loading post form…</p>}>
          <EditPost />
        </Suspense>
      </div>
    </main>
  );
}
