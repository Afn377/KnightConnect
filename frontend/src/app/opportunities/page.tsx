"use client";

import { ChevronDown, Search, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import { Navbar } from "@/components/navbar";
import { api, ApiError } from "@/lib/api";
import { OpportunityCard, type CatalogEvent, type CatalogItem, type Opportunity } from "./opportunity-card";

const selectClass = "w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-normal focus-visible:outline-2 focus-visible:outline-(--color-scarlet)";
const primaryLink = "inline-block rounded-md bg-(--color-scarlet) px-4 py-2.5 text-sm font-semibold text-white hover:bg-(--color-scarlet-dark)";
const filterKeys = ["location", "status", "event", "role", "skill", "interest", "commitment"] as const;

type Results = { count: number; next: string | null; previous: string | null; results: Opportunity[] };

function FilterSelect({ label, value, options, onChange }: {
  label: string;
  value: string;
  options: { value: string; name: string }[];
  onChange: (value: string) => void;
}) {
  const known = options.some((option) => option.value === value);
  return (
    <label className="grid min-w-0 gap-2 text-sm font-medium">
      {label}
      <span className="relative min-w-0">
        <select className={`${selectClass} appearance-none pr-9`} value={value}
          onChange={(event) => onChange(event.target.value)}>
          {options.map(({ value, name }) => <option key={value} value={value}>{name}</option>)}
          {/* Only "Any …" is listed until the options load, so the filter isn't unknown yet. */}
          {!known && <option value={value}>{options.length > 1 ? `Not available: ${value}` : value}</option>}
        </select>
        <ChevronDown aria-hidden="true" size={16}
          className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-gray-600" />
      </span>
    </label>
  );
}

function catalogOptions(any: string, items: CatalogItem[]) {
  return [{ value: "", name: any }, ...items.map(({ slug, name }) => ({ value: slug, name }))];
}

function Browse() {
  const router = useRouter();
  const pathname = usePathname();
  const query = useSearchParams().toString();
  const params = new URLSearchParams(query);
  const page = Math.max(1, Math.trunc(Number(params.get("page"))) || 1);
  const sort = params.get("sort") === "newest" ? "newest" : "best_match";
  const search = params.get("q") ?? "";
  const searchInput = useRef<HTMLInputElement>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [retry, setRetry] = useState(0);
  const requestKey = `${query}|${retry}`;
  const [response, setResponse] = useState<{ key: string; data?: Results; error?: string; signedOut?: boolean }>();
  const [events, setEvents] = useState<CatalogEvent[]>([]);
  const [roles, setRoles] = useState<CatalogItem[]>([]);
  const [skills, setSkills] = useState<CatalogItem[]>([]);
  const [tracks, setTracks] = useState<CatalogItem[]>([]);
  const [catalogError, setCatalogError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const filters = new URLSearchParams({ type: "hackathon", sort, page: String(page) });
    const current = new URLSearchParams(query);
    for (const key of ["q", ...filterKeys]) {
      const value = current.get(key);
      if (value) filters.set(key, value);
    }
    api<Results>(`opportunities/?${filters}`, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setResponse({ key: requestKey, data });
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        // The page is past the end, for example because posts on it have since closed.
        if (error instanceof ApiError && error.status === 404 && page > 1) {
          current.delete("page");
          const rest = current.toString();
          router.replace(rest ? `${pathname}?${rest}` : pathname, { scroll: false });
          return;
        }
        setResponse({
          key: requestKey,
          error: error instanceof ApiError ? error.message : "Could not load opportunities. Please try again.",
          signedOut: error instanceof ApiError && error.signedOut,
        });
      });
    return () => controller.abort();
  }, [page, pathname, query, requestKey, router, sort]);

  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    void Promise.allSettled([
      api<CatalogEvent[]>("events/", options).then(setEvents),
      api<CatalogItem[]>("roles/", options).then(setRoles),
      api<CatalogItem[]>("skills/", options).then(setSkills),
      api<CatalogItem[]>("interests/", options).then(setTracks),
    ]).then((results) => {
      if (!controller.signal.aborted) setCatalogError(results.some(({ status }) => status === "rejected"));
    });
    return () => controller.abort();
  }, [retry]);

  // Back, Forward and Clear change the address, not the box.
  useEffect(() => {
    if (searchInput.current) searchInput.current.value = search;
  }, [search]);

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

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    update({ q: searchInput.current?.value.trim() ?? "" });
  }

  const clearFilters = Object.fromEntries(filterKeys.map((key) => [key, ""]));

  const current = response?.key === requestKey ? response : undefined;
  const data = current?.data;
  const filter = (key: (typeof filterKeys)[number]) => ({
    value: params.get(key) ?? "",
    onChange: (value: string) => update({ [key]: value }),
  });
  const activeFilters = filterKeys.filter((key) => params.get(key)).length;

  if (current?.signedOut) {
    return (
      <section className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-bold">Sign in to browse opportunities</h2>
        <p className="mt-1 mb-4 text-sm text-gray-600">Posts are only shown to Rutgers students. You’ll come right back here.</p>
        <Link href={`/login?next=${encodeURIComponent(query ? `${pathname}?${query}` : pathname)}`} className={primaryLink}>
          Sign in
        </Link>
      </section>
    );
  }

  return (
    <>
      <form role="search" onSubmit={submitSearch} className="mb-5">
        <label htmlFor="post-search" className="mb-1.5 block text-sm font-medium">Search posts</label>
        <div className="flex gap-2">
          <input ref={searchInput} id="post-search" type="search" defaultValue={search} maxLength={100}
            placeholder="Title, role or skill"
            onChange={(event) => {
              if (!event.target.value && search) update({ q: "" });
            }}
            className="min-w-0 flex-1 rounded-md border border-gray-300 bg-white px-3 py-2 text-sm placeholder:text-gray-500 focus-visible:outline-2 focus-visible:outline-(--color-scarlet)" />
          <button type="submit"
            className="inline-flex items-center gap-2 rounded-md bg-(--color-scarlet) px-4 py-2 text-sm font-semibold text-white hover:bg-(--color-scarlet-dark)">
            <Search aria-hidden="true" size={16} /> Search
          </button>
        </div>
      </form>
      <div className="grid items-start gap-5 lg:grid-cols-[13rem_minmax(0,1fr)]">
        <button type="button" aria-expanded={filtersOpen} aria-controls="post-filters"
          onClick={() => setFiltersOpen((open) => !open)}
          className="inline-flex items-center justify-center gap-2 rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-medium hover:bg-gray-50 lg:hidden">
          <SlidersHorizontal aria-hidden="true" size={16} />
          {filtersOpen ? "Hide filters" : "Show filters"}{activeFilters ? ` (${activeFilters})` : ""}
        </button>
        <aside id="post-filters" aria-label="Filters"
          className={`${filtersOpen ? "grid" : "hidden"} gap-4 rounded-lg bg-gray-100 p-4 lg:grid`}>
          <h2 className="font-bold">Filters</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
            <FilterSelect label="Location" {...filter("location")}
              options={[{ value: "", name: "Any location" }, { value: "in_person", name: "In person" }, { value: "virtual", name: "Virtual" }, { value: "hybrid", name: "Hybrid" }]} />
            <FilterSelect label="Event status" {...filter("status")}
              options={[{ value: "", name: "Any status" }, { value: "upcoming", name: "Upcoming" }, { value: "ongoing", name: "Ongoing" }]} />
            <FilterSelect label="Hackathon / Event" {...filter("event")} options={catalogOptions("All events", events)} />
            <FilterSelect label="Role" {...filter("role")} options={catalogOptions("Any role", roles)} />
            <FilterSelect label="Skills" {...filter("skill")} options={catalogOptions("Any skill", skills)} />
            <FilterSelect label="Track" {...filter("interest")} options={catalogOptions("Any track", tracks)} />
            <FilterSelect label="Commitment" {...filter("commitment")}
              options={[{ value: "", name: "Any commitment" }, { value: "full", name: "Full commitment" }, { value: "partial", name: "Partial availability" }]} />
          </div>
          {catalogError && current && !current.error && (
            <p className="text-xs text-gray-700">Some filters couldn&apos;t load. <button type="button" className="underline" onClick={() => setRetry((value) => value + 1)}>Retry</button></p>
          )}
          <button type="button" onClick={() => update(clearFilters)}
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
                <select className={`${selectClass} appearance-none pr-9`} value={sort}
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
              <button type="button" className="mt-2 font-semibold text-(--color-scarlet) underline" onClick={() => setRetry((value) => value + 1)}>Try again</button>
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
              <div className="rounded-lg border border-dashed border-gray-300 bg-white p-5 text-sm">
                {search || activeFilters ? (
                  <>
                    <h3 className="font-bold">No posts match</h3>
                    <p className="mt-1 mb-4 text-gray-600">Try a different search or fewer filters.</p>
                    <button type="button" onClick={() => {
                      update({ ...clearFilters, q: "" });
                      searchInput.current?.focus();
                    }}
                      className="rounded-md border border-gray-300 px-4 py-2 font-semibold hover:bg-gray-50">
                      Clear search and filters
                    </button>
                  </>
                ) : (
                  <>
                    <h3 className="font-bold">No one is recruiting yet</h3>
                    <p className="mt-1 mb-4 text-gray-600">Post what your team needs and be the first.</p>
                    <Link href="/posts/new" className={primaryLink}>Post an opportunity</Link>
                  </>
                )}
              </div>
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
