
"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

const API_URL = "http://localhost:8000";

type Tab = "received" | "sent" | "history";

type Student = {
  id?: string;
  display_name?: string;
  full_name?: string;
  name?: string;
  major?: string;
  year?: string;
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
  fit: FitFactor[] | null;
  created_at: string;
};

type RequestsResponse = {
  results?: ConnectionRequest[];
  counts?: {
    sent: number;
    received: number;
    history: number;
  };
};

function getCookie(name: string): string {
  if (typeof document === "undefined") return "";

  const cookie = document.cookie
    .split("; ")
    .find((item) => item.startsWith(`${name}=`));

  return cookie
    ? decodeURIComponent(cookie.split("=").slice(1).join("="))
    : "";
}

async function getCsrfToken() {
  const response = await fetch(`${API_URL}/api/auth/csrf/`, {
    credentials: "include",
  });

  if (!response.ok) {
    throw new Error("Could not initialize authentication.");
  }
}

async function getErrorMessage(response: Response): Promise<string> {
  try {
    const data: unknown = await response.json();

    if (typeof data === "object" && data !== null) {
      const record = data as Record<string, unknown>;

      if (typeof record.detail === "string") {
        return record.detail;
      }

      const first = Object.values(record)[0];

      if (typeof first === "string") return first;

      if (Array.isArray(first)) {
        return first.map(String).join(", ");
      }
    }
  } catch {
    // Use the fallback error message.
  }

  return `Request failed (${response.status}).`;
}

function studentName(student: Student | null | undefined): string {
  return (
    student?.display_name ||
    student?.full_name ||
    student?.name ||
    "Rutgers Student"
  );
}

function getInitials(name: string): string {
  return (
    name
      .split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part.charAt(0))
      .join("")
      .toUpperCase() || "KC"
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

function statusStyle(status: string): string {
  switch (status) {
    case "accepted":
      return "bg-green-50 text-green-700";
    case "pending":
      return "bg-amber-50 text-amber-700";
    case "declined":
      return "bg-red-50 text-red-700";
    default:
      return "bg-gray-100 text-gray-600";
  }
}

function isHistory(status: string): boolean {
  return status !== "pending" && status !== "accepted";
}

function otherStudent(request: ConnectionRequest): Student | null {
  return request.direction === "incoming"
    ? request.sender
    : request.recipient;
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
        label: readable(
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

function RequestCard({
  request,
  busy,
  onAction,
  onContact,
}: {
  request: ConnectionRequest;
  busy: boolean;
  onAction: (
    id: string,
    action: "accept" | "decline" | "cancel"
  ) => void;
  onContact: (request: ConnectionRequest) => void;
}) {
  const student = otherStudent(request);
  const name = studentName(student);
  const fit = getFitDescriptions(request.fit);
  const pending = request.status === "pending";

  const role =
    typeof request.role === "string"
      ? request.role
      : request.role?.name || request.role?.slug;

  return (
    <article className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex items-start gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#FCE7EC] text-sm font-bold text-[#CC0033]">
          {getInitials(name)}
        </div>

        <div className="min-w-0 flex-1">
          <h3 className="font-bold">{name}</h3>

          <p className="text-xs text-gray-500">
            {[
              student?.major,
              student?.year && readable(student.year),
            ]
              .filter(Boolean)
              .join(" · ") || "Rutgers Student"}
          </p>
        </div>

        <span
          className={`rounded-full px-3 py-1 text-xs font-medium ${statusStyle(
            request.status
          )}`}
        >
          {statusLabel(request.status)}
        </span>
      </div>

      <div className="mb-4 rounded-lg bg-gray-100 p-3">
        <p className="text-sm font-semibold">
          {request.opportunity?.title ||
            "Opportunity unavailable"}
        </p>

        <p className="mt-1 text-xs text-gray-500">
          {request.kind === "invite"
            ? "Team invitation"
            : "Join request"}
          {role ? ` · ${readable(role)}` : ""}
        </p>
      </div>

      <div className="mb-4">
        <h4 className="mb-2 text-xs font-semibold text-gray-600">
          {request.direction === "incoming"
            ? `Message from ${name}`
            : "Your message"}
        </h4>

        <p className="rounded-lg bg-gray-50 p-3 text-sm leading-6 text-gray-700">
          {request.message || "No message included."}
        </p>
      </div>

      {fit.length > 0 && (
        <div className="mb-5 rounded-lg border border-[#F4C6D1] bg-[#FFF5F7] p-3">
          <p className="text-sm font-semibold text-[#A00028]">
            ✨ Why you may be a fit
          </p>

          <ul className="mt-2 space-y-1 text-xs leading-5 text-gray-600">
            {fit.slice(0, 4).map((reason, index) => (
              <li key={index}>• {reason}</li>
            ))}
          </ul>
        </div>
      )}

      {pending && request.direction === "incoming" && (
        <div className="flex gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => onAction(request.id, "decline")}
            className="flex-1 rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            Decline
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => onAction(request.id, "accept")}
            className="flex-1 rounded-md bg-[#CC0033] px-4 py-2 text-sm font-medium text-white hover:bg-[#A00028] disabled:opacity-50"
          >
            {busy ? "Saving..." : "Accept"}
          </button>
        </div>
      )}

      {pending && request.direction === "outgoing" && (
        <button
          type="button"
          disabled={busy}
          onClick={() => onAction(request.id, "cancel")}
          className="w-full rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
        >
          {busy ? "Saving..." : "Withdraw Request"}
        </button>
      )}

      {request.status === "accepted" && (
        <button
          type="button"
          onClick={() => onContact(request)}
          className="w-full rounded-md bg-[#CC0033] px-4 py-2 text-sm font-medium text-white hover:bg-[#A00028]"
        >
          View Contact Details
        </button>
      )}

      {isHistory(request.status) && (
        <div className="rounded-md bg-gray-100 px-4 py-2 text-center text-sm text-gray-500">
          Request {statusLabel(request.status).toLowerCase()}
        </div>
      )}
    </article>
  );
}

export default function RequestsPage() {
  const [requests, setRequests] = useState<ConnectionRequest[]>([]);
  const [activeTab, setActiveTab] = useState<Tab>("received");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const [selectedContact, setSelectedContact] =
    useState<ConnectionRequest | null>(null);

  const loadRequests = useCallback(async () => {
    try {
      setError("");

      const response = await fetch(
        `${API_URL}/api/requests/`,
        {
          credentials: "include",
          cache: "no-store",
        }
      );

      if (!response.ok) {
        if (
          response.status === 401 ||
          response.status === 403
        ) {
          throw new Error(
            "Please log in to view your connection requests."
          );
        }

        throw new Error(await getErrorMessage(response));
      }

      const data: RequestsResponse | ConnectionRequest[] =
        await response.json();

      const items = Array.isArray(data)
        ? data
        : data.results || [];

      setRequests(items);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not load requests."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  async function handleAction(
    id: string,
    action: "accept" | "decline" | "cancel"
  ) {
    if (busyId) return;

    setBusyId(id);
    setError("");

    try {
      await getCsrfToken();

      const response = await fetch(
        `${API_URL}/api/requests/${id}/${action}/`,
        {
          method: "POST",
          credentials: "include",
          headers: {
            "X-CSRFToken": getCookie("csrftoken"),
          },
        }
      );

      if (!response.ok) {
        throw new Error(await getErrorMessage(response));
      }

      await loadRequests();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not update the request."
      );
    } finally {
      setBusyId(null);
    }
  }

  const received = requests.filter(
    (request) =>
      request.direction === "incoming" &&
      !isHistory(request.status)
  );

  const sent = requests.filter(
    (request) =>
      request.direction === "outgoing" &&
      !isHistory(request.status)
  );

  const history = requests.filter((request) =>
    isHistory(request.status)
  );

  const visibleRequests =
    activeTab === "received"
      ? received
      : activeTab === "sent"
        ? sent
        : history;

  const selectedStudent = selectedContact
    ? otherStudent(selectedContact)
    : null;

  const contacts = selectedContact
    ? getContacts(selectedContact.contact_methods)
    : [];

  async function copyText(value: string) {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      alert(
        "Could not copy automatically. Please copy the text manually."
      );
    }
  }

  return (
    <main className="min-h-screen bg-[#FAFAFA] text-gray-900">
      <div className="h-1 bg-[#CC0033]" />

      <div className="mx-auto max-w-5xl px-5 py-8 sm:px-8">
        {/* Navigation */}
        <nav className="mb-10 flex flex-wrap items-center justify-between gap-5 border-b border-gray-200 pb-5">
          <Link href="/" className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#CC0033] text-lg font-bold text-white">
              K
            </div>

            <h1 className="text-xl font-bold">
              Knight
              <span className="text-[#CC0033]">
                Connect
              </span>
            </h1>
          </Link>

          <div className="flex flex-wrap items-center gap-6 text-sm font-medium text-gray-600">
            <span>Opportunity</span>
            <span>Post</span>

            <Link
              href="/requests"
              className="border-b-2 border-[#CC0033] pb-1 font-semibold text-[#CC0033]"
            >
              Requests
            </Link>

            <Link
              href="/profile"
              className="hover:text-[#CC0033]"
            >
              Profile
            </Link>
          </div>
        </nav>

        {/* Heading */}
        <div className="mb-7">
          <h2 className="text-3xl font-bold">
            Your Connection Requests
          </h2>

          <p className="mt-2 text-sm text-gray-500">
            Manage your teammate connection requests here.
          </p>
        </div>

        {/* Error message */}
        {error && (
          <div
            role="alert"
            className="mb-6 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700"
          >
            <p>{error}</p>

            <button
              type="button"
              onClick={() => {
                setLoading(true);
                void loadRequests();
              }}
              className="mt-2 font-semibold underline"
            >
              Try again
            </button>
          </div>
        )}

        {/* Tabs */}
        <div
          role="tablist"
          aria-label="Request categories"
          className="mb-7 flex flex-wrap gap-2 border-b border-gray-200 pb-5"
        >
          {(
            [
              ["sent", `Sent (${sent.length})`],
              ["received", `Received (${received.length})`],
              ["history", `History (${history.length})`],
            ] as const
          ).map(([tab, label]) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={activeTab === tab}
              onClick={() => setActiveTab(tab)}
              className={`rounded-md px-5 py-2 text-sm font-medium transition ${
                activeTab === tab
                  ? "bg-[#CC0033] text-white"
                  : "border border-gray-200 bg-white text-gray-600 hover:bg-gray-100"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Request list */}
        <section>
          <h3 className="mb-1 text-lg font-bold">
            {activeTab === "received"
              ? "Received"
              : activeTab === "sent"
                ? "Sent"
                : "History"}
          </h3>

          <p className="mb-5 text-sm text-gray-500">
            {activeTab === "received"
              ? "Requests and invitations sent to you."
              : activeTab === "sent"
                ? "Requests and invitations you've sent."
                : "Requests that were declined, withdrawn, or expired."}
          </p>

          {loading ? (
            <div className="rounded-xl border border-gray-200 bg-white px-6 py-16 text-center text-gray-500">
              Loading requests...
            </div>
          ) : visibleRequests.length > 0 ? (
            <div className="grid gap-5 md:grid-cols-2">
              {visibleRequests.map((request) => (
                <RequestCard
                  key={request.id}
                  request={request}
                  busy={busyId === request.id}
                  onAction={handleAction}
                  onContact={setSelectedContact}
                />
              ))}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-gray-300 bg-white px-6 py-20 text-center">
              <div className="mb-4 text-4xl">📭</div>

              <h3 className="text-lg font-bold">
                No requests yet
              </h3>

              <p className="mt-2 text-sm text-gray-500">
                There are no requests in this category.
              </p>
            </div>
          )}
        </section>

        <footer className="mt-12 border-t border-gray-200 pt-5 text-center text-xs text-gray-400">
          KnightConnect · Connecting Rutgers Students
        </footer>
      </div>

      {/* Accepted connection modal */}
      {selectedContact && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Accepted connection details"
            className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold">
                  You've connected with{" "}
                  {studentName(selectedStudent)}!
                </h2>

                <p className="mt-1 text-sm text-gray-500">
                  Shared contact information
                </p>
              </div>

              <button
                type="button"
                aria-label="Close"
                onClick={() => setSelectedContact(null)}
                className="text-2xl text-gray-500 hover:text-black"
              >
                ×
              </button>
            </div>

            <div className="my-5 flex items-center gap-3 rounded-lg bg-gray-50 p-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[#FCE7EC] font-bold text-[#CC0033]">
                {getInitials(studentName(selectedStudent))}
              </div>

              <div>
                <p className="font-semibold">
                  {studentName(selectedStudent)}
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
                        {contact.value}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        void copyText(contact.value)
                      }
                      className="shrink-0 rounded-md bg-[#CC0033] px-3 py-2 text-xs font-medium text-white hover:bg-[#A00028]"
                    >
                      Copy
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="rounded-lg bg-gray-50 p-4 text-sm text-gray-500">
                This student hasn't shared any contact
                methods yet.
              </p>
            )}

            <button
              type="button"
              onClick={() => setSelectedContact(null)}
              className="mt-6 w-full rounded-md border border-gray-300 px-4 py-2 text-sm font-medium hover:bg-gray-50"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
