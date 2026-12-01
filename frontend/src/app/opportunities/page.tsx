"use client";

import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Navbar } from "@/components/navbar";
import { OpportunityCard, type CatalogEvent, type CatalogItem, type Opportunity } from "./opportunity-card";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
const selectClass = "w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-normal focus-visible:outline-2 focus-visible:outline-(--color-scarlet)";
const filterKeys = ["location", "status", "event", "skill"] as const;

type Results = { count: number; next: string | null; previous: string | null; results: Opportunity[] };

async function readApi<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(`${API_URL}/api/${path}`, { credentials: "include", signal, cache: "no-store" });
  if (!response.ok) {
    throw new Error(response.status === 401 || response.status === 403
      ? "Sign in to browse opportunities."
      : "Could not load opportunities. Please try again.");
  }
  return response.json();
}

function FilterSelect({ label, value, options, onChange }: {
  label: string;
  value: string;
  options: { value: string; name: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <label className="grid min-w-0 gap-2 text-sm font-medium">
      {label}
      <span className="relative min-w-0">
        <select className={`${selectClass} appearance-none pr-9`} value={value}
          onChange={(event) => onChange(event.target.value)}>
          {options.map(({ value, name }) => <option key={value} value={value}>{name}</option>)}
        </select>
        <ChevronDown aria-hidden="true" size={16}
          className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-gray-600" />
      </span>
    </label>
  );
}

function Browse() {
  const router = useRouter();
  const pathname = usePathname();
  const query = useSearchParams().toString();
  const params = new URLSearchParams(query);
  const [retry, setRetry] = useState(0);
  const requestKey = `${query}|${retry}`;
  const [response, setResponse] = useState<{ key: string; data?: Results; error?: string }>();
  const [events, setEvents] = useState<CatalogEvent[]>([]);
  const [skills, setSkills] = useState<CatalogItem[]>([]);
  const [catalogError, setCatalogError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const filters = new URLSearchParams(query);
    filters.set("type", "hackathon");
    readApi<Results>(`opportunities/?${filters}`, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setResponse({ key: requestKey, data });
      })
      .catch((error: Error) => {
        if (!controller.signal.aborted) setResponse({ key: requestKey, error: error.message });
      });
    return () => controller.abort();
  }, [query, requestKey]);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.allSettled([
      readApi<CatalogEvent[]>("events/", controller.signal),
      readApi<CatalogItem[]>("skills/", controller.signal),
    ]).then(([eventResult, skillResult]) => {
      if (controller.signal.aborted) return;
      if (eventResult.status === "fulfilled") setEvents(eventResult.value);
      if (skillResult.status === "fulfilled") setSkills(skillResult.value);
      setCatalogError(eventResult.status === "rejected" || skillResult.status === "rejected");
    });
    return () => controller.abort();
  }, [retry]);

  function update(changes: Record<string, string>) {
    const next = new URLSearchParams(query);
    next.delete("page");
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    const search = next.toString();
    router.push(search ? `${pathname}?${search}` : pathname, { scroll: false });
  }

  const current = response?.key === requestKey ? response : undefined;
  const data = current?.data;
  const page = Number(params.get("page") || 1);
  const location = params.get("location") || "";
  const status = params.get("status") || "";
  const selectedEvent = params.get("event") || "";
  const skill = params.get("skill") || "";

  return (
    <>
      <div className="grid items-start gap-5 lg:grid-cols-[13rem_minmax(0,1fr)]">
        <aside aria-label="Filters" className="grid gap-4 rounded-lg bg-gray-100 p-4">
          <h2 className="font-bold">Filters</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
            <FilterSelect label="Location" value={location} onChange={(value) => update({ location: value })}
              options={[{ value: "", name: "Any location" }, { value: "in_person", name: "In person" }, { value: "virtual", name: "Virtual" }, { value: "hybrid", name: "Hybrid" }]} />
            <FilterSelect label="Event status" value={status} onChange={(value) => update({ status: value })}
              options={[{ value: "", name: "Any status" }, { value: "upcoming", name: "Upcoming" }, { value: "ongoing", name: "Ongoing" }]} />
            <FilterSelect label="Hackathon / Event" value={selectedEvent} onChange={(value) => update({ event: value })}
              options={[{ value: "", name: "All events" }, ...events.map(({ slug, name }) => ({ value: slug, name }))]} />
            <FilterSelect label="Skills" value={skill} onChange={(value) => update({ skill: value })}
              options={[{ value: "", name: "Any skill" }, ...skills.map(({ slug, name }) => ({ value: slug, name }))]} />
          </div>
          {catalogError && current && !current.error && (
            <p className="text-xs text-gray-700">Some filters couldn&apos;t load. <button type="button" className="underline" onClick={() => setRetry((value) => value + 1)}>Retry</button></p>
          )}
          <button type="button" onClick={() => update(Object.fromEntries(filterKeys.map((key) => [key, ""])))}
            className="rounded-md bg-(--color-scarlet) px-3 py-2 text-sm font-semibold text-white hover:bg-(--color-scarlet-dark)">
            Clear Filters
          </button>
        </aside>

        <section aria-label="Opportunity results" aria-busy={!current}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold" aria-live="polite">
              {data ? `${data.count} post ${data.count === 1 ? "match" : "matches"}` : "Opportunities"}
            </h2>
            <label className="flex items-center gap-2 text-sm font-medium text-gray-600">
              Sort
              <span className="relative">
                <select className={`${selectClass} appearance-none pr-9`} value={params.get("sort") || "best_match"}
                  onChange={(event) => update({ sort: event.target.value })}>
                  <option value="best_match">Best match</option>
                  <option value="newest">Newest</option>
                </select>
                <ChevronDown aria-hidden="true" size={16}
                  className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-gray-600" />
              </span>
            </label>
          </div>
          {!current && <p role="status" className="rounded-lg border border-gray-200 bg-white p-5 text-sm">Loading opportunities…</p>}
          {current?.error && (
            <div role="alert" className="rounded-lg border border-gray-200 bg-white p-5 text-sm">
              <p>{current.error}</p>
              {current.error.startsWith("Sign in") ? (
                <Link href="/login" className="mt-2 inline-block font-semibold text-(--color-scarlet) underline">Sign in</Link>
              ) : (
                <button type="button" className="mt-2 font-semibold text-(--color-scarlet) underline" onClick={() => setRetry((value) => value + 1)}>Try again</button>
              )}
            </div>
          )}
          {data && (
            data.results.length ? (
              <div className="grid gap-3 md:grid-cols-2">
                {data.results.map((opportunity) => (
                  <OpportunityCard key={opportunity.id} opportunity={opportunity}
                    event={events.find(({ slug }) => slug === opportunity.event?.slug)}
                    detailsHref={`/opportunities/${opportunity.id}${query ? `?browse=${encodeURIComponent(query)}` : ""}`} />
                ))}
              </div>
            ) : (
              <p className="rounded-lg border border-dashed border-gray-300 bg-white p-5 text-sm text-gray-600">
                No hackathon opportunities match these filters.
              </p>
            )
          )}
          {data && (data.previous || data.next) && (
            <nav aria-label="Results pages" className="mt-5 flex items-center justify-end gap-3 text-sm">
              <button type="button" className="rounded-md border border-gray-300 px-3 py-2 disabled:opacity-50"
                disabled={!data.previous} onClick={() => update({ page: String(page - 1) })}>Previous</button>
              <span>Page {page}</span>
              <button type="button" className="rounded-md border border-gray-300 px-3 py-2 disabled:opacity-50"
                disabled={!data.next} onClick={() => update({ page: String(page + 1) })}>Next</button>
            </nav>
          )}
        </section>
      </div>
    </>
  );
}

export default function OpportunitiesPage() {
  return (
    <main className="min-h-screen border-t-4 border-(--color-scarlet) bg-[#FAFAFA] text-gray-900">
      <Navbar />

      <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8">
        <header className="mb-5">
          <h1 className="text-2xl font-bold">Find Opportunities</h1>
          <p className="mt-1 text-sm text-gray-600">Find teammates for upcoming and ongoing hackathons.</p>
        </header>
        <Suspense fallback={<p role="status" className="text-sm">Loading opportunities…</p>}>
          <Browse />
        </Suspense>
      </div>
    </main>
  );
}
