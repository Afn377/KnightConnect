"use client";

import { ArrowLeft, Puzzle } from "lucide-react";
import Link from "next/link";
import { useParams, usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, type ReactNode } from "react";
import { deadlineText } from "@/app/posts/post-status";
import { Navbar } from "@/components/navbar";
import { SafetyMenu } from "@/components/safety-menu";
import { TeamMembers } from "@/components/team-members";
import { api } from "@/lib/api";
import { ConnectButton } from "../connect-button";
import type { CatalogItem, Opportunity } from "../opportunity-card";
import { OpportunityPoster } from "../opportunity-poster";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";
const easternDate = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "America/New_York" });
const windowDate = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const windowTime = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: "UTC" });

type Details = Opportunity & {
  match: { meets_requirements: boolean } | null;
  my_request?: { id: string; status: string } | null;
  owner: { id: string };
  opportunity_type: string;
  location_type: string;
  description: string;
  project_ideas: string;
  required_availability: string;
  interests: CatalogItem[];
  confirmed: number;
  team_capacity: number;
  created_at: string;
  published_at: string | null;
};

const locations: Record<string, string> = { in_person: "In person", virtual: "Virtual", hybrid: "Hybrid" };

function formatTime(time: string) {
  return windowTime.format(new Date(`2000-01-01T${time}:00Z`));
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t border-gray-200 py-5">
      <h2 className="mb-2 font-bold">{title}</h2>
      {children}
    </section>
  );
}

function OpportunityDetails() {
  const { id } = useParams<{ id: string }>();
  const pathname = usePathname();
  const params = useSearchParams();
  const from = params.get("from");
  const browseQuery = new URLSearchParams(params.get("browse") ?? "").toString();
  const back = from === "posts" ? { href: "/posts", label: "Back to posts" }
    : from === "requests" ? { href: "/requests", label: "Back to requests" }
    : { href: browseQuery ? `/opportunities?${browseQuery}` : "/opportunities", label: "Back to opportunities" };
  const [retry, setRetry] = useState(0);
  const key = `${id}:${retry}`;
  const [result, setResult] = useState<{ key: string; post?: Details; error?: string; signIn?: boolean }>();
  const current = result?.key === key ? result : undefined;

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`${API_URL}/api/opportunities/${encodeURIComponent(id)}/`, {
          credentials: "include", cache: "no-store", signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (response.status === 401 || response.status === 403) {
          setResult({ key, error: "Sign in to view this opportunity.", signIn: true });
          return;
        }
        if (response.status === 404) {
          setResult({ key, error: "This opportunity is no longer available." });
          return;
        }
        if (!response.ok) throw new Error();
        const post: Details = await response.json();
        if (controller.signal.aborted) return;
        if (post.opportunity_type !== "hackathon") {
          setResult({ key, error: "This isn’t a hackathon opportunity." });
          return;
        }
        setResult({ key, post });
        if (!post.is_owner) {
          // Counted for the pilot funnel; the page doesn't depend on it.
          api("analytics/track/", {
            method: "POST", body: JSON.stringify({ event_type: "opportunity_viewed", opportunity: post.id }),
          }).catch(() => undefined);
        }
      } catch {
        if (!controller.signal.aborted) setResult({ key, error: "Could not load this opportunity." });
      }
    }
    void load();
    return () => controller.abort();
  }, [id, key]);

  const post = current?.post;
  const posted = post?.published_at ?? post?.created_at;
  const required = post?.skills.filter(({ requirement_type }) => requirement_type === "required").map(({ skill }) => skill.name);
  const preferred = post?.skills.filter(({ requirement_type }) => requirement_type === "preferred").map(({ skill }) => skill.name);
  const windows = [...(post?.event_availability ?? [])].sort((first, second) =>
    first.date.localeCompare(second.date) || (first.start ?? "").localeCompare(second.start ?? "")
  );

  return (
    <>
      <Link href={back.href} className="mb-5 inline-flex items-center gap-1.5 text-sm font-medium text-gray-600 hover:text-(--color-scarlet)">
        <ArrowLeft aria-hidden="true" size={16} /> {back.label}
      </Link>
      {!current && <p role="status" className="text-sm text-gray-600">Loading opportunity…</p>}
      {current?.error && (
        <div role="alert" className="rounded-lg border border-gray-200 bg-white p-5 text-sm">
          <p>{current.error}</p>
          {current.signIn ? (
            <Link href={`/login?next=${encodeURIComponent(params.size ? `${pathname}?${params}` : pathname)}`} className="mt-2 inline-block text-(--color-scarlet) underline">Sign in</Link>
          ) : (
            <button type="button" onClick={() => setRetry((value) => value + 1)}
              className="mt-2 text-(--color-scarlet) underline">Try again</button>
          )}
        </div>
      )}
      {post && (
        <>
          <header className="mb-6">
            <h1 className="break-words text-3xl font-bold tracking-tight">{post.title}</h1>
            <p className="mt-1.5 break-words text-sm font-medium text-gray-700">
              {[post.event?.name, locations[post.location_type]].filter(Boolean).join(" · ")}
            </p>
            <p className="mt-1.5 text-sm text-gray-600">
              {posted && <>Posted <time dateTime={posted}>{easternDate.format(new Date(posted))}</time></>}
              {post.expires_at && <> · Expires <time dateTime={post.expires_at}>{deadlineText(post.expires_at)}</time></>}
            </p>
          </header>
          <div className="grid items-start gap-x-8 gap-y-5 md:grid-cols-[minmax(0,1fr)_16rem]">
            <div className="min-w-0 text-sm leading-6">
              <Section title={post.interests.length ? "Interested tracks" : "Overview"}>
                {!!post.interests.length && (
                  <ul className="mb-2 flex flex-wrap gap-1.5">
                    {post.interests.map(({ slug, name }) => (
                      <li key={slug} className="tag">{name}</li>
                    ))}
                  </ul>
                )}
                {(post.description || !post.project_ideas) && (
                  <p className="whitespace-pre-wrap break-words">{post.description || "No description provided."}</p>
                )}
                {post.project_ideas && <p className="mt-2 whitespace-pre-wrap break-words">{post.project_ideas}</p>}
              </Section>
              <Section title="What we’re looking for">
                <dl className="space-y-2">
                  {!!post.roles.length && <div><dt className="text-xs font-semibold text-gray-600">Open roles</dt><dd>{post.roles.map(({ role }) => role.name).join(", ")}</dd></div>}
                  <div><dt className="text-xs font-semibold text-gray-600">Required</dt>
                    <dd>{post.required_availability && <p className="break-words">{post.required_availability}</p>}
                      {!!required?.length && <p>{required.join(", ")}</p>}
                      {!post.required_availability && !required?.length && "None listed"}
                    </dd>
                  </div>
                  <div><dt className="text-xs font-semibold text-gray-600">Preferred</dt><dd>{preferred?.join(", ") || "None listed"}</dd></div>
                </dl>
              </Section>
              {(post.event || windows.length > 0) && (
                <Section title="Event availability">
                  {windows.length ? (
                    <>
                      <p className="mb-2 text-xs text-gray-600">Times are Eastern.</p>
                      <ol className="ml-1.5 border-l border-gray-300">
                        {windows.map(({ date, start, end }) => (
                          <li key={`${date}:${start}:${end}`} className="relative pb-4 pl-5 last:pb-0">
                            <span aria-hidden="true" className="absolute top-2 -left-1.5 h-3 w-3 rounded-full bg-(--color-scarlet)" />
                            <span className="font-semibold"><time dateTime={date}>{windowDate.format(new Date(`${date}T00:00:00Z`))}</time>
                              {" · "}{start && end ? `${formatTime(start)}–${formatTime(end)}` : "All day"}
                            </span>
                          </li>
                        ))}
                      </ol>
                    </>
                  ) : <p>{post.event?.name}{post.commitment === "full" ? " · Full event" : " · No time windows listed"}</p>}
                </Section>
              )}
              {post.my_request?.status === "accepted" && (
                <Section title="Your team">
                  <p className="mb-2">
                    You’re on this team. <Link href="/requests" className="text-(--color-scarlet) underline">Find contact details in Requests</Link>
                  </p>
                  <TeamMembers opportunityId={post.id} />
                </Section>
              )}
              <Section title="Posted by">
                <div className="flex items-center justify-between gap-3 rounded-lg border border-gray-200 bg-white p-3">
                  <OpportunityPoster owner={post.owner} postId={post.id} />
                  {!post.is_owner && (
                    <SafetyMenu studentId={post.owner.id} name={post.owner.display_name || "Rutgers Student"}
                      opportunityId={post.id} onBlocked={() => setRetry((value) => value + 1)} />
                  )}
                </div>
              </Section>
            </div>
            <aside className="rounded-lg border border-(--color-scarlet-border) bg-(--color-scarlet-surface) p-4 text-sm">
              {post.match && (
                <section className="mb-4 border-b border-(--color-scarlet-border) pb-4">
                  <h2 className="mb-2 flex items-center gap-2 font-bold text-(--color-scarlet-dark)">
                    <Puzzle size={16} aria-hidden="true" /> Why you match
                  </h2>
                  {post.match.explanations.length ? (
                    <ul className="list-disc space-y-1 pl-4 text-gray-700">
                      {post.match.explanations.map(({ label }, index) => <li key={index}>{label}</li>)}
                    </ul>
                  ) : <p className="text-gray-700">Nothing on your profile lines up with this post yet.</p>}
                </section>
              )}
              {post.match?.meets_requirements === false && !!required?.length && !post.my_request && (
                <p className="mb-4 border-b border-(--color-scarlet-border) pb-4 text-gray-700">
                  Your profile doesn’t cover everything this post requires. Compare its required skills and availability
                  with <Link href="/profile" className="text-(--color-scarlet-dark) underline">your profile</Link>. You can still send a request.
                </p>
              )}
              <h2 className="font-bold">Team status</h2>
              <p className="mt-1 text-gray-700">{post.confirmed} of {post.team_capacity} teammates confirmed</p>
              {post.is_owner ? (
                <Link href={`/posts/${post.id}`}
                  className="mt-4 block rounded-md bg-(--color-scarlet) px-3 py-2 text-center text-sm font-semibold text-white hover:bg-(--color-scarlet-dark)">
                  Manage post
                </Link>
              ) : <div className="mt-4"><ConnectButton opportunity={post} label="Send request" /></div>}
            </aside>
          </div>
        </>
      )}
    </>
  );
}

export default function OpportunityDetailsPage() {
  return (
    <main className="min-h-screen border-t-4 border-(--color-scarlet) bg-[#FAFAFA] text-gray-900">
      <Suspense fallback={<div aria-hidden="true" className="h-[89px] border-b border-gray-200" />}>
        <Navbar />
      </Suspense>
      <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8">
        <Suspense fallback={<p role="status" className="text-sm">Loading opportunity…</p>}>
          <OpportunityDetails />
        </Suspense>
      </div>
    </main>
  );
}
