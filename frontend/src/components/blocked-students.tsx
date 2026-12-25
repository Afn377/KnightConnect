"use client";

import { useEffect, useRef, useState } from "react";
import { StudentAvatar } from "@/components/student-avatar";
import { api } from "@/lib/api";
import { studentDetails, studentName, type StudentSummary } from "@/lib/students";

type Block = { user: StudentSummary; created_at: string };

export function BlockedStudents() {
  const section = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [retry, setRetry] = useState(0);
  const [blocks, setBlocks] = useState<Block[]>();
  const [loadError, setLoadError] = useState("");
  const [busyId, setBusyId] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    api<Block[]>("blocks/", { signal: controller.signal })
      .then((loaded) => {
        if (controller.signal.aborted) return;
        setBlocks(loaded);
        setLoadError("");
        setNotice("");
        // This section appears after the page has loaded, too late for the browser to scroll to it.
        if (window.location.hash === "#blocked") section.current?.scrollIntoView();
      })
      .catch((failure) => {
        if (controller.signal.aborted) return;
        setLoadError(failure instanceof Error ? failure.message : "Could not load blocked students.");
      });
    return () => controller.abort();
  }, [retry]);

  async function unblock(user: StudentSummary) {
    if (busyId) return;
    setBusyId(user.id);
    setNotice("");
    setError("");
    try {
      await api(`blocks/${user.id}/`, { method: "DELETE" });
      setBlocks((current) => current?.filter((block) => block.user.id !== user.id));
      setNotice(`You unblocked ${studentName(user)}.`);
      // The button that was pressed is gone, so keep keyboard users in this section.
      heading.current?.focus();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not unblock this student.");
    } finally {
      setBusyId("");
    }
  }

  return (
    <section ref={section} id="blocked" className="mt-6 rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
      <h2 ref={heading} tabIndex={-1} className="text-lg font-bold outline-none">Blocked Students</h2>
      <p className="mb-4 mt-1 text-sm text-gray-600">
        You and these students can’t see each other’s profiles or posts, or send each other requests.
      </p>
      {loadError ? (
        <div role="alert" className="text-sm">
          <p>{loadError}</p>
          <button type="button" onClick={() => setRetry((value) => value + 1)}
            className="mt-2 text-(--color-scarlet) underline">Try again</button>
        </div>
      ) : !blocks ? <p role="status" className="text-sm text-gray-600">Loading blocked students…</p>
        : blocks.length ? (
          <ul className="divide-y divide-gray-200 rounded-lg border border-gray-200">
            {blocks.map(({ user }) => (
              <li key={user.id} className="flex items-center gap-3 p-3">
                <StudentAvatar name={studentName(user)} url={user.avatar_url} size={36} />
                <div className="min-w-0 flex-1 text-sm">
                  <p className="break-words font-semibold">{studentName(user)}</p>
                  <p className="break-words text-xs text-gray-600">{studentDetails(user)}</p>
                </div>
                <button type="button" aria-label={`Unblock ${studentName(user)}`} disabled={!!busyId}
                  onClick={() => void unblock(user)}
                  className="shrink-0 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium hover:bg-gray-50 disabled:opacity-60">
                  {busyId === user.id ? "Unblocking…" : "Unblock"}
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-gray-600">You haven’t blocked anyone.</p>}
      <p role="status" className="text-sm text-green-800 not-empty:mt-3">{notice}</p>
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    </section>
  );
}
