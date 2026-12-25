
import Link from "next/link";
import { Navbar } from "@/components/navbar";

export default function Home() {
  return (
    <main className="min-h-screen bg-[#FAFAFA] text-gray-900">
      {/* Rutgers scarlet top border */}
      <div className="h-1 bg-[#CC0033]" />

      <Navbar />

      <div className="mx-auto max-w-5xl px-5 py-8 sm:px-8">

        {/* Homepage Content */}
        <section className="py-24 text-center">
          <div className="tag tag--brand mb-5">
            Built for Rutgers Students
          </div>

          <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">
            Welcome to{" "}
            <span className="text-[#CC0033]">
              KnightConnect
            </span>
          </h1>

          <p className="mx-auto mt-5 max-w-xl text-base leading-7 text-gray-600">
            Find hackathon teammates, discover exciting
            opportunities, and connect with students
            who share your interests and skills.
          </p>

          <div className="mt-8 flex flex-wrap justify-center gap-4">
            <Link
              href="/opportunities"
              className="rounded-lg bg-[#CC0033] px-7 py-3 font-semibold text-white shadow-sm transition hover:bg-[#A00028]"
            >
              Find opportunities
            </Link>
            <Link
              href="/posts/new"
              className="rounded-lg border border-gray-300 bg-white px-7 py-3 font-semibold shadow-sm transition hover:bg-gray-50"
            >
              Post an opportunity
            </Link>
          </div>
        </section>

        {/* Feature Cards */}
        <section className="grid gap-5 pb-16 md:grid-cols-3">
          <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
            <div aria-hidden="true" className="mb-3 text-2xl">💻</div>
            <h2 className="text-lg font-bold">
              Find Teammates
            </h2>
            <p className="mt-2 text-sm text-gray-600">
              Connect with Rutgers students who have
              complementary skills.
            </p>
          </div>

          <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
            <div aria-hidden="true" className="mb-3 text-2xl">🚀</div>
            <h2 className="text-lg font-bold">
              Explore Opportunities
            </h2>
            <p className="mt-2 text-sm text-gray-600">
              Discover hackathon teams
              you can join.
            </p>
          </div>

          <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
            <div aria-hidden="true" className="mb-3 text-2xl">🤝</div>
            <h2 className="text-lg font-bold">
              Build Connections
            </h2>
            <p className="mt-2 text-sm text-gray-600">
              Meet collaborators and start building
              something together.
            </p>
          </div>
        </section>

        <footer className="border-t border-gray-200 pt-5 text-center text-xs text-gray-600">
          KnightConnect · Connecting Rutgers Students
        </footer>
      </div>
    </main>
  );
}
