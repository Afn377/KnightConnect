
import Link from "next/link";

import { Navbar } from "@/components/navbar";

export default function Home() {
  return (
    <main className="min-h-screen bg-[var(--color-page)] text-gray-900">
      {/* Rutgers scarlet top border */}
      <div className="h-1 bg-[var(--color-scarlet)]" />

      <div className="mx-auto max-w-5xl px-5 py-8 sm:px-8">
        <Navbar />

        {/* Homepage Content */}
        <section className="py-24 text-center">
          <div className="mb-5 inline-block rounded-full bg-[var(--color-scarlet-soft)] px-4 py-2 text-sm font-medium text-[var(--color-scarlet-dark)]">
            Built for Rutgers Students
          </div>

          <h2 className="text-4xl font-bold tracking-tight sm:text-5xl">
            Welcome to{" "}
            <span className="text-[var(--color-scarlet)]">
              KnightConnect
            </span>
          </h2>

          <p className="mx-auto mt-5 max-w-xl text-base leading-7 text-gray-600">
            Find hackathon teammates, discover exciting
            opportunities, and connect with students
            who share your interests and skills.
          </p>

          <div className="mt-8 flex flex-wrap justify-center gap-4">
            <Link
              href="/profile"
              className="rounded-lg bg-[var(--color-scarlet)] px-7 py-3 font-semibold text-white shadow-sm transition hover:bg-[var(--color-scarlet-dark)]"
            >
              View My Profile
            </Link>
          </div>
        </section>

        {/* Feature Cards */}
        <section className="grid gap-5 pb-16 md:grid-cols-3">
          <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
            <div className="mb-3 text-2xl">💻</div>
            <h3 className="text-lg font-bold">
              Find Teammates
            </h3>
            <p className="mt-2 text-sm text-gray-500">
              Connect with Rutgers students who have
              complementary skills.
            </p>
          </div>

          <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
            <div className="mb-3 text-2xl">🚀</div>
            <h3 className="text-lg font-bold">
              Explore Opportunities
            </h3>
            <p className="mt-2 text-sm text-gray-500">
              Discover hackathons and projects
              you can join.
            </p>
          </div>

          <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
            <div className="mb-3 text-2xl">🤝</div>
            <h3 className="text-lg font-bold">
              Build Connections
            </h3>
            <p className="mt-2 text-sm text-gray-500">
              Meet collaborators and start building
              something together.
            </p>
          </div>
        </section>

        <footer className="border-t border-gray-200 pt-5 text-center text-xs text-gray-400">
          KnightConnect · Connecting Rutgers Students
        </footer>
      </div>
    </main>
  );
}
