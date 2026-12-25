
"use client";

import { ConnectionFeedback, type Feedback } from "@/components/connection-feedback";
import { Dialog } from "@/components/dialog";
import { Navbar } from "@/components/navbar";
import { MaybeLink, RequestCard } from "@/components/request-card";
import { SafetyMenu } from "@/components/safety-menu";
import { StudentAvatar } from "@/components/student-avatar";
import { api, ApiError } from "@/lib/api";
import { studentDetails } from "@/lib/students";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

type Tab = "received" | "sent" | "history";

type Student = {
  id?: string;
  display_name?: string;
  full_name?: string;
  name?: string;
  major?: string;
  year?: string;
  avatar_url?: string | null;
};

type ContactMethod = {
  id?: number;
  type?: string;
  kind?: string;
  label?: string;
  value?: string;
  handle?: string;
};

type FitFactor = {
  label?: string;
  name?: string;
  reason?: string;
  description?: string;
  detail?: string;
  text?: string;
};

type ConnectionRequest = {
  id: string;
  kind: string;
  status: string;
  direction: "incoming" | "outgoing";
  opportunity: {
    id: string | null;
    title: string;
    status: string;
  } | null;
  role: string | { slug?: string; name?: string } | null;
  sender: Student | null;
  recipient: Student | null;
  message: string;
  contact_methods:
    | ContactMethod[]
    | Record<string, unknown>
    | null;
  my_feedback: Feedback | null;
  fit: FitFactor[] | null;
  created_at: string;
};

type RequestsResponse = {
  results: ConnectionRequest[];
  counts: Record<Tab, number>;
  previous: string | null;
  next: string | null;
};

// Names that aren't just the API's word with a capital letter.
const CONTACT_LABELS: Record<string, string> = { github: "GitHub", linkedin: "LinkedIn" };

function studentName(student: Student | null | undefined): string {
  return (
    student?.display_name ||
    student?.full_name ||
    student?.name ||
    "Rutgers Student"
  );
}

function readable(value?: string): string {
  if (!value) return "Not provided";

  return value
    .replace(/[_-]/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function statusLabel(status: string): string {
  if (status === "accepted") return "Accepted";
  if (status === "cancelled" || status === "canceled") {
    return "Withdrawn";
  }

  return readable(status);
}

function otherStudent(request: ConnectionRequest): Student | null {
  return request.direction === "incoming"
    ? request.sender
    : request.recipient;
}

function studentHref(student: Student | null): string | undefined {
  return student?.id && `/students/${student.id}?from=requests`;
}

function getFitDescriptions(fit: FitFactor[] | null): string[] {
  if (!Array.isArray(fit)) return [];

  return fit
    .map((factor) => {
      if (typeof factor === "string") return factor;

      return (
        factor.description ||
        factor.reason ||
        factor.detail ||
        factor.text ||
        factor.label ||
        factor.name ||
        ""
      );
    })
    .filter(Boolean);
}

function getContacts(
  methods: ConnectionRequest["contact_methods"]
): { label: string; value: string }[] {
  if (!methods) return [];

  if (Array.isArray(methods)) {
    return methods
      .map((method) => ({
        label: CONTACT_LABELS[method.kind ?? ""] ?? readable(
          method.label || method.type || method.kind || "Contact"
        ),
        value: String(method.value || method.handle || ""),
      }))
      .filter((item) => item.value);
  }

  return Object.entries(methods)
    .filter(
      ([, value]) =>
        typeof value === "string" && Boolean(value)
    )
    .map(([key, value]) => ({
      label: readable(key),
      value: String(value),
    }));
}

function isWebLink(value: string): boolean {
  return URL.canParse(value) && ["http:", "https:"].includes(new URL(value).protocol);
}

export default function RequestsPage() {
  const [activeTab, setActiveTab] = useState<Tab>("received");
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ key: string; data?: RequestsResponse; error?: string; signedOut?: boolean }>();
  const [counts, setCounts] = useState<RequestsResponse["counts"]>();
  const [actionError, setActionError] = useState<{ id: string; message: string }>();
  const [notice, setNotice] = useState("");
  const noticeText = useRef<HTMLParagraphElement>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [selectedContact, setSelectedContact] = useState<ConnectionRequest | null>(null);
  const [copied, setCopied] = useState("");

  const key = `${activeTab}:${page}:${revision}`;
  const current = result?.key === key ? result : undefined;
  const loading = !current;
  const visibleRequests = current?.data?.results ?? [];
  const cardError = visibleRequests.some(({ id }) => id === actionError?.id) ? actionError : undefined;
  const error = cardError || loading ? undefined : actionError?.message || current?.error;

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({
      page: String(page),
      status: activeTab === "history" ? "declined,cancelled,expired" : "pending,accepted",
    });
    if (activeTab !== "history") query.set("box", activeTab === "sent" ? "outgoing" : "incoming");

    api<RequestsResponse>(`requests/?${query}`, { signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return;
        setCounts(data.counts);
        setResult({ key, data });
      })
      .catch((caught) => {
        if (controller.signal.aborted) return;
        const status = caught instanceof ApiError ? caught.status : 0;
        // DRF returns 404 when an action empties the last page.
        if (status === 404 && page > 1) {
          setPage(page - 1);
        } else if (status === 401) {
          setCounts(undefined);
          setResult({ key, error: "Sign in to view your connection requests.", signedOut: true });
        } else {
          setResult({ key, error: caught instanceof Error ? caught.message : "Could not load requests." });
        }
      });
    return () => controller.abort();
  }, [activeTab, key, page]);

  // The button that was pressed is gone by then, so the result takes focus.
  useEffect(() => {
    if (notice) noticeText.current?.focus();
  }, [notice]);

  // This page stays mounted when hidden, so an old message would still be here on the next visit.
  useLayoutEffect(() => () => {
    setActionError(undefined);
    setNotice("");
  }, []);

  function refreshRequests() {
    setActionError(undefined);
    setNotice("");
    setRevision((value) => value + 1);
  }

  async function handleAction(
    request: ConnectionRequest,
    action: "accept" | "decline" | "cancel"
  ) {
    if (busyId) return;

    const { id } = request;
    const name = studentName(otherStudent(request));
    const kind = request.kind === "invite" ? "invitation" : "request";
    setBusyId(id);
    setActionError(undefined);
    setNotice("");

    try {
      await api(`requests/${id}/${action}/`, { method: "POST" });
      refreshRequests();
      setNotice(
        action === "accept" ? `You and ${name} are connected. Choose View Contact Details to get in touch.`
          : action === "decline" ? `You declined ${name}’s ${kind}. It’s in History now.`
            : `You withdrew your ${kind} to ${name}. It’s in History now.`
      );
    } catch (caught) {
      setActionError({
        id,
        message: caught instanceof Error
          ? caught.message
          : "Could not update the request.",
      });
      // A conflict means the list is out of date: the post stopped recruiting, or the
      // request was already answered, withdrawn or deleted.
      if (caught instanceof ApiError && [404, 409].includes(caught.status)) {
        setRevision((value) => value + 1);
      }
    } finally {
      setBusyId(null);
    }
  }

  function saveFeedback(id: string, feedback: Feedback) {
    setSelectedContact((request) =>
      request?.id === id ? { ...request, my_feedback: feedback } : request
    );
    setResult((shown) => shown?.data ? {
      ...shown,
      data: {
        ...shown.data,
        results: shown.data.results.map((request) =>
          request.id === id ? { ...request, my_feedback: feedback } : request
        ),
      },
    } : shown);
  }

  const selectedStudent = selectedContact
    ? otherStudent(selectedContact)
    : null;

  const contacts = selectedContact
    ? getContacts(selectedContact.contact_methods)
    : [];

  async function copyText(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(value);
    } catch {
      alert(
        "Could not copy automatically. Please copy the text manually."
      );
    }
  }

  return (
    <main className="min-h-screen border-t-4 border-(--color-scarlet) bg-[#FAFAFA] text-gray-900">
      <Navbar refreshKey={revision} />

      <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8">
        {/* Heading */}
        <header className="mb-5">
          <h1 className="text-2xl font-bold">Your Connection Requests</h1>
          <p className="mt-1 text-sm text-gray-600">
            Manage your teammate connection requests.
          </p>
        </header>

        {/* Error message */}
        {error && (
          <div
            role="alert"
            className="mb-6 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700"
          >
            <p>{error}</p>

            {current?.signedOut ? (
              <Link href="/login?next=%2Frequests" className="mt-2 inline-block font-semibold underline">
                Sign in
              </Link>
            ) : (
              <button
                type="button"
                onClick={refreshRequests}
                className="mt-2 font-semibold underline"
              >
                {actionError ? "Dismiss" : "Try again"}
              </button>
            )}
          </div>
        )}

        {/* Tabs */}
        <div
          role="group"
          aria-label="Request categories"
          className="mb-5 inline-flex flex-wrap overflow-hidden rounded-md border border-gray-300 bg-white"
        >
          {(
            [
              ["sent", "Sent"],
              ["received", "Received"],
              ["history", "History"],
            ] as const
          ).map(([tab, label]) => (
            <button
              key={tab}
              type="button"
              aria-pressed={activeTab === tab}
              onClick={() => {
                if (activeTab === tab) return;
                setActionError(undefined);
                setNotice("");
                setActiveTab(tab);
                setPage(1);
                setRevision((value) => value + 1);
              }}
              className={`px-3 py-2 text-sm font-medium transition ${
                activeTab === tab
                  ? "bg-(--color-scarlet) text-white"
                  : "text-gray-700 hover:bg-gray-100"
              }`}
            >
              {label}{counts ? ` (${counts[tab]})` : ""}
            </button>
          ))}
        </div>

        {/* Request list */}
        <section className="border-t border-gray-200 pt-5" aria-busy={loading}>
          <h2 className="mb-1 text-lg font-bold">
            {activeTab === "received"
              ? "Received"
              : activeTab === "sent"
                ? "Sent"
                : "History"}
          </h2>

          <p className="mb-5 text-sm text-gray-500">
            {activeTab === "received"
              ? "Requests and invitations sent to you."
              : activeTab === "sent"
                ? "Requests and invitations you've sent."
                : "Requests that were declined, withdrawn, or expired."}
          </p>

          {notice && (
            <p ref={noticeText} tabIndex={-1} role="status" className="mb-4 text-sm text-green-700 focus:outline-none">
              {notice}
            </p>
          )}

          {loading ? (
            <p role="status" className="rounded-lg border border-gray-200 bg-white p-5 text-sm text-gray-600">
              Loading requests…
            </p>
          ) : visibleRequests.length > 0 ? (
            <div className="grid gap-3 md:grid-cols-2">
              {visibleRequests.map((request) => {
                const student = otherStudent(request);
                const role = typeof request.role === "string"
                  ? request.role
                  : request.role?.name || request.role?.slug;
                const kind = request.kind === "invite" ? "Team invitation" : "Join request";

                return (
                  <RequestCard
                    key={request.id}
                    name={studentName(student)}
                    avatarUrl={student?.avatar_url}
                    studentHref={studentHref(student)}
                    studentDetails={studentDetails(student ?? {}) || "Rutgers student"}
                    opportunity={request.opportunity?.title || "Opportunity unavailable"}
                    opportunityHref={request.opportunity?.id ? `/opportunities/${request.opportunity.id}?from=requests` : undefined}
                    opportunityDetails={role ? `${kind} · ${role}` : kind}
                    message={request.message || "No message included."}
                    fit={getFitDescriptions(request.fit)}
                    status={request.status}
                    statusLabel={statusLabel(request.status)}
                    incoming={request.direction === "incoming"}
                    busy={busyId === request.id}
                    error={cardError?.id === request.id ? cardError.message : undefined}
                    menu={student?.id && (
                      <SafetyMenu studentId={student.id} name={studentName(student)} onBlocked={refreshRequests} />
                    )}
                    onAccept={() => handleAction(request, "accept")}
                    onDecline={() => handleAction(request, "decline")}
                    onWithdraw={() => handleAction(request, "cancel")}
                    onContact={() => {
                      setCopied("");
                      setSelectedContact(request);
                    }}
                  />
                );
              })}
            </div>
          ) : current?.error ? null : (
            <p className="rounded-lg border border-dashed border-gray-300 bg-white p-5 text-sm text-gray-600">
              No requests in this category.
            </p>
          )}
          {current?.data && (current.data.previous || current.data.next) && (
            <nav aria-label="Request pages" className="mt-5 flex items-center justify-end gap-3 text-sm">
              <button type="button" disabled={!current.data.previous}
                onClick={() => setPage(page - 1)}
                className="rounded-md border border-gray-300 px-3 py-2 disabled:opacity-50">Previous</button>
              <span>Page {page}</span>
              <button type="button" disabled={!current.data.next}
                onClick={() => setPage(page + 1)}
                className="rounded-md border border-gray-300 px-3 py-2 disabled:opacity-50">Next</button>
            </nav>
          )}
        </section>

      </div>

      {/* Accepted connection modal */}
      {selectedContact && (
        <Dialog
          title={`You’ve connected with ${studentName(selectedStudent)}!`}
          onClose={() => setSelectedContact(null)}
        >
          <p className="-mt-3 text-sm text-gray-500">
            Shared contact information
          </p>

          <div className="my-5 flex items-center gap-3 rounded-lg bg-gray-50 p-3">
            <StudentAvatar name={studentName(selectedStudent)} url={selectedStudent?.avatar_url} />

            <div className="min-w-0 break-words">
              <p className="font-semibold">
                <MaybeLink href={studentHref(selectedStudent)}>
                  {studentName(selectedStudent)}
                </MaybeLink>
              </p>

              <p className="text-xs text-gray-500">
                {selectedStudent?.major ||
                  "Rutgers Student"}
              </p>
            </div>
          </div>

          <h3 className="mb-3 font-semibold">
            Contact Details
          </h3>

          <p role="status" className="sr-only">{copied && "Copied."}</p>

          {contacts.length > 0 ? (
            <div className="space-y-3">
              {contacts.map((contact, index) => (
                <div
                  key={`${contact.label}-${index}`}
                  className="flex items-center justify-between gap-3 rounded-lg bg-gray-50 p-3"
                >
                  <div className="min-w-0">
                    <p className="text-xs text-gray-500">
                      {contact.label}
                    </p>

                    <p className="break-all text-sm font-medium">
                      {isWebLink(contact.value) ? (
                        <a
                          href={contact.value}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-(--color-scarlet) underline"
                        >
                          {contact.value}
                        </a>
                      ) : contact.value}
                    </p>
                  </div>

                  <button
                    type="button"
                    aria-label={`${copied === contact.value ? "Copied" : "Copy"} ${contact.label}`}
                    onClick={() =>
                      void copyText(contact.value)
                    }
                    className="shrink-0 rounded-md bg-(--color-scarlet) px-3 py-2 text-xs font-medium text-white hover:bg-(--color-scarlet-dark)"
                  >
                    {copied === contact.value ? "Copied" : "Copy"}
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="rounded-lg bg-gray-50 p-4 text-sm text-gray-500">
              This student hasn’t shared any contact
              methods yet.
            </p>
          )}

          <ConnectionFeedback
            requestId={selectedContact.id}
            name={studentName(selectedStudent)}
            feedback={selectedContact.my_feedback}
            onSaved={(feedback) => saveFeedback(selectedContact.id, feedback)}
          />

          <button
            type="button"
            onClick={() => setSelectedContact(null)}
            className="mt-6 w-full rounded-md border border-gray-300 px-4 py-2 text-sm font-medium hover:bg-gray-50"
          >
            Close
          </button>
        </Dialog>
      )}
    </main>
  );
}
