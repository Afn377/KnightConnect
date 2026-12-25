"use client";

import Link from "next/link";
import { useEffect } from "react";

export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="min-h-screen border-t-4 border-(--color-scarlet) bg-[#FAFAFA] text-gray-900">
      <div className="px-5 py-5 sm:px-8">
        <Link href="/" className="text-xl font-bold">
          Knight<span className="text-(--color-scarlet)">Connect</span>
        </Link>
      </div>
      <div role="alert" className="mx-auto max-w-xl px-5 py-20 text-center sm:px-8">
        <h1 className="text-3xl font-bold tracking-tight">Something went wrong</h1>
        <p className="mt-3 text-gray-600">This page ran into a problem. Try again, or start over from the home page.</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <button type="button" onClick={() => retry()}
            className="rounded-md bg-(--color-scarlet) px-4 py-2.5 text-sm font-semibold text-white hover:bg-(--color-scarlet-dark)">
            Try again
          </button>
          <Link href="/" className="rounded-md border border-gray-300 bg-white px-4 py-2.5 text-sm font-semibold hover:bg-gray-50">
            Go to the home page
          </Link>
        </div>
      </div>
    </main>
  );
}
