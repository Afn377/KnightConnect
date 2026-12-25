"use client";

import { ArrowLeft, Lock } from "lucide-react";
import Link from "next/link";
import { useParams, usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, type ReactNode } from "react";
import { Navbar } from "@/components/navbar";
import { SafetyMenu } from "@/components/safety-menu";
import { StudentAvatar } from "@/components/student-avatar";
import { api, ApiError } from "@/lib/api";
import { formatWindow, sortWindows, type AvailabilityWindow } from "@/lib/availability";
import { studentDetails, studentName, type StudentSummary } from "@/lib/students";

type CatalogItem = { slug: string; name: string };
type Student = StudentSummary & {
  bio: string;
  open_to_requests: boolean;
  preferred_roles: CatalogItem[];
  interests: CatalogItem[];
  event_availability: { event: CatalogItem; full_event: boolean; windows: AvailabilityWindow[] }[];
  skills: { skill: CatalogItem; proficiency: string }[];
};

const LEVELS: Record<string, string> = { beginner: "Beginner", intermediate: "Intermediate", advanced: "Advanced" };

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t border-gray-200 py-5">
      <h2 className="mb-2 font-bold">{title}</h2>
      {children}
    </section>
  );
}

function Tags({ items }: { items: { key: string; label: string }[] }) {
  if (!items.length) return <p className="text-gray-600">Not added yet</p>;
  return (
    <ul className="flex flex-wrap gap-1.5">
      {items.map(({ key, label }) => <li key={key} className="tag">{label}</li>)}
    </ul>
  );
}

function StudentProfile() {
  const { id } = useParams<{ id: string }>();
  const pathname = usePathname();
  const params = useSearchParams();
  const post = params.get("post");
  const back = post && params.get("from") === "posts" ? { href: `/posts/${encodeURIComponent(post)}`, label: "Back to your post" }
    : post ? { href: `/opportunities/${encodeURIComponent(post)}`, label: "Back to the post" }
    : params.get("from") === "requests" ? { href: "/requests", label: "Back to requests" }
    : { href: "/opportunities", label: "Back to opportunities" };
  const [revision, setRevision] = useState(0);
  const key = `${id}:${revision}`;
  const [result, setResult] = useState<{ key: string; student?: Student; isMe?: boolean; error?: ApiError }>();
  const current = result?.key === key ? result : undefined;

  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    Promise.all([
      api<Student>(`users/${encodeURIComponent(id)}/`, options),
      api<{ id: string }>("me/", options),
    ]).then(([student, me]) => {
      if (!controller.signal.aborted) setResult({ key, student, isMe: student.id === me.id });
    }).catch((failure) => {
      if (controller.signal.aborted) return;
      setResult({ key, error: failure instanceof ApiError ? failure : new ApiError("Could not load this student.", 0) });
    });
    return () => controller.abort();
  }, [id, key]);

  const { student, isMe, error } = current ?? {};
  const refresh = () => setRevision((value) => value + 1);

  return (
    <>
      <Link href={back.href} className="mb-5 inline-flex items-center gap-1.5 text-sm font-medium text-gray-600 hover:text-(--color-scarlet)">
        <ArrowLeft aria-hidden="true" size={16} /> {back.label}
      </Link>
      {!current && <p role="status" className="text-sm text-gray-600">Loading profile…</p>}
      {error && (
        <div role="alert" className="rounded-lg border border-gray-200 bg-white p-5 text-sm">
          {error.signedOut ? (
            <>
              <p>Sign in to view this student.</p>
              <Link href={`/login?next=${encodeURIComponent(params.size ? `${pathname}?${params}` : pathname)}`}
                className="mt-2 inline-block text-(--color-scarlet) underline">Sign in</Link>
            </>
          ) : error.status === 404 ? (
            <>
              <p className="font-semibold">This student isn’t available.</p>
              <p className="mt-1 text-gray-600">
                They may have left KnightConnect. If you blocked them, you can unblock them from{" "}
                <Link href="/profile#blocked" className="text-(--color-scarlet) underline">your profile</Link>.
              </p>
            </>
          ) : (
            <>
              <p>{error.message}</p>
              <button type="button" onClick={refresh} className="mt-2 text-(--color-scarlet) underline">Try again</button>
            </>
          )}
        </div>
      )}
      {student && (
        <article className="rounded-xl border border-gray-200 bg-white p-5 text-sm leading-6 shadow-sm sm:p-6">
          {isMe && (
            <p className="mb-5 rounded-lg border border-(--color-scarlet-border) bg-(--color-scarlet-surface) p-3">
              This is how other students see you.{" "}
              <Link href="/profile" className="font-semibold text-(--color-scarlet-dark) underline">Edit your profile</Link>
            </p>
          )}
          <header className="flex items-start gap-4 pb-5">
            <StudentAvatar name={studentName(student)} url={student.avatar_url} size={64} />
            <div className="min-w-0 flex-1">
              <h1 className="break-words text-2xl leading-tight font-bold tracking-tight">{studentName(student)}</h1>
              <p className="mt-1 break-words text-gray-600">{studentDetails(student) || "Rutgers student"}</p>
              <span className={`tag mt-2 ${student.open_to_requests ? "tag--positive" : ""}`}>
                {student.open_to_requests ? "Open to invites" : "Not open to invites right now"}
              </span>
            </div>
            {!isMe && <SafetyMenu studentId={student.id} name={studentName(student)} onBlocked={refresh} />}
          </header>
          {student.bio && (
            <Section title="About"><p className="whitespace-pre-wrap break-words">{student.bio}</p></Section>
          )}
          <Section title="Skills">
            <Tags items={student.skills.map(({ skill, proficiency }) => ({
              key: skill.slug, label: `${skill.name} · ${LEVELS[proficiency] ?? proficiency}`,
            }))} />
          </Section>
          <Section title="Preferred roles">
            <Tags items={student.preferred_roles.map(({ slug, name }) => ({ key: slug, label: name }))} />
          </Section>
          <Section title="Interested tracks">
            <Tags items={student.interests.map(({ slug, name }) => ({ key: slug, label: name }))} />
          </Section>
          <Section title="Hackathons">
            {student.event_availability.length ? (
              <ul className="space-y-3">
                {student.event_availability.map(({ event, full_event, windows }) => (
                  <li key={event.slug}>
                    <p className="break-words font-semibold">{event.name}</p>
                    {full_event ? <p className="text-gray-700">Available for the full event</p> : (
                      <>
                        <p className="text-xs text-gray-600">Available at these times (Eastern)</p>
                        <ul className="list-disc pl-5 text-gray-700">
                          {sortWindows(windows).map((window) => (
                            <li key={`${window.date}:${window.start}:${window.end}`}>{formatWindow(window)}</li>
                          ))}
                        </ul>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            ) : <p className="text-gray-600">Not added yet</p>}
          </Section>
          <p className="flex items-start gap-2 border-t border-gray-200 pt-5 text-gray-600">
            <Lock aria-hidden="true" size={16} className="mt-1 shrink-0" />
            Contact details are shared only after a connection request is accepted.
          </p>
        </article>
      )}
    </>
  );
}

export default function StudentPage() {
  return (
    <main className="min-h-screen border-t-4 border-(--color-scarlet) bg-[#FAFAFA] text-gray-900">
      <Suspense fallback={<div aria-hidden="true" className="h-[89px] border-b border-gray-200" />}>
        <Navbar />
      </Suspense>
      <div className="mx-auto max-w-3xl px-5 py-8 sm:px-8">
        <Suspense fallback={<p role="status" className="text-sm text-gray-600">Loading profile…</p>}>
          <StudentProfile />
        </Suspense>
      </div>
    </main>
  );
}
