import type { Metadata } from "next";
import Link from "next/link";
import { Navbar } from "@/components/navbar";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <main className="min-h-screen border-t-4 border-(--color-scarlet) bg-[#FAFAFA] text-gray-900">
      <Navbar />
      <div className="mx-auto max-w-xl px-5 py-24 text-center sm:px-8">
        <p className="font-bold text-(--color-scarlet)">404</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight">We couldn’t find that page</h1>
        <p className="mt-3 text-gray-600">The link may be old, or the page may have moved.</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Link href="/opportunities"
            className="rounded-md bg-(--color-scarlet) px-4 py-2.5 text-sm font-semibold text-white hover:bg-(--color-scarlet-dark)">
            Find opportunities
          </Link>
          <Link href="/" className="rounded-md border border-gray-300 bg-white px-4 py-2.5 text-sm font-semibold hover:bg-gray-50">
            Go to the home page
          </Link>
        </div>
      </div>
    </main>
  );
}
