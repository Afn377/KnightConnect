"use client";

import { CircleCheck, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useId, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiError } from "@/lib/api";

const primary = "rounded-md bg-(--color-scarlet) px-3 py-2 text-sm font-semibold text-white hover:bg-(--color-scarlet-dark) disabled:opacity-60";
const field = "w-full rounded-md border border-gray-300 bg-white px-3 py-2 font-normal focus-visible:outline-2 focus-visible:outline-(--color-scarlet)";

export type MyRequest = { id: string; status: string; kind: string; direction: string };

type Props = {
  opportunity: {
    id: string;
    is_owner: boolean;
    spots_remaining: number;
    status: string;
    expires_at: string | null;
    roles: { role: { slug: string; name: string } }[];
    my_request?: MyRequest | null;
  };
  label: string;
};

/** Where the viewer already stands with this post, or null when they may ask to join. */
function standing(request: MyRequest | null | undefined) {
  if (request?.status === "accepted") return "On this team";
  if (request?.status !== "pending") return null;
  return request.direction === "incoming" ? "You’re invited, respond" : "Request sent";
}

function sendError(error: unknown) {
  if (!(error instanceof ApiError)) return "Could not send your request. Please try again.";
  if (error.signedOut) return "You’ve been signed out. Sign in again to send this request.";
  if (error.status === 429) return "You’ve reached the limit for new requests today. Please try again later.";
  return error.message;
}

export function ConnectButton({ opportunity, label }: Props) {
  const pathname = usePathname();
  const dialog = useRef<HTMLDialogElement>(null);
  const requestLink = useRef<HTMLAnchorElement>(null);
  const submitting = useRef(false);
  const headingId = useId();
  const [note, setNote] = useState("");
  const [role, setRole] = useState("");
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<{ request: MyRequest; on: Props["opportunity"] }>();
  const [loadedAt] = useState(() => Date.now());

  // The page stays mounted when it is hidden, so don't come back to an open dialog.
  useLayoutEffect(() => {
    const element = dialog.current;
    return () => element?.close();
  }, []);

  if (opportunity.is_owner) return null;

  // Once the page has loaded the post again, its own answer is newer than what was sent here.
  const isLatest = sent && (sent.on === opportunity || opportunity.my_request === undefined);
  const current = standing(isLatest ? sent.request : opportunity.my_request);
  const closed = opportunity.status !== "open" || !opportunity.expires_at ||
    Date.parse(opportunity.expires_at) <= loadedAt;
  const full = opportunity.spots_remaining <= 0;
  const buttonLabel = closed ? "Recruiting closed" : full ? "Team full" : label;

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || closed || full) return;
    submitting.current = true;
    setBusy(true);
    setError(undefined);

    try {
      const request = await api<MyRequest>("requests/", {
        method: "POST",
        body: JSON.stringify({ opportunity: opportunity.id, message: note.trim(), ...(role ? { role } : {}) }),
      });
      setSent({ request, on: opportunity });
      setNote("");
      setRole("");
    } catch (failure) {
      setError(failure);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      {current ? (
        <Link ref={requestLink} href="/requests"
          className="block w-full rounded-md border border-(--color-scarlet) bg-white px-3 py-2 text-center text-sm font-semibold text-(--color-scarlet) hover:bg-(--color-scarlet-surface)">
          {current}
        </Link>
      ) : (
        <button type="button" className={`${primary} w-full`} disabled={closed || full}
          onClick={() => {
            setError(undefined);
            dialog.current?.showModal();
          }}>
          {buttonLabel}
        </button>
      )}
      <dialog ref={dialog} aria-labelledby={headingId}
        className="m-auto w-[calc(100%_-_2rem)] max-w-md rounded-xl border border-gray-200 bg-white p-5 text-gray-900 shadow-xl backdrop:bg-black/60"
        onClose={() => requestLink.current?.focus()}
        onCancel={(event) => {
          if (submitting.current) event.preventDefault();
        }}>
        {sent && current ? (
          <div className="relative text-center">
            <button type="button" autoFocus aria-label="Close confirmation"
              className="absolute top-0 right-0 rounded p-1 text-gray-600 hover:bg-gray-100"
              onClick={() => dialog.current?.close()}>
              <X aria-hidden="true" size={18} />
            </button>
            <CircleCheck aria-hidden="true" size={32} className="mx-auto mb-3 text-green-700" />
            <h2 id={headingId} className="font-bold">Your connection request is sent!</h2>
            <Link href="/requests" className="mt-2 inline-block text-sm font-medium text-(--color-scarlet) underline">
              View requests
            </Link>
          </div>
        ) : (
          <form onSubmit={send} className="space-y-3">
            <h2 id={headingId} className="font-bold">Send a connection request to the poster?</h2>
            {opportunity.roles.length > 0 && (
              <label className="grid gap-1.5 text-sm font-medium">
                Role you’d like (optional)
                <select value={role} disabled={busy} onChange={(event) => setRole(event.target.value)} className={field}>
                  <option value="">Any open role</option>
                  {opportunity.roles.map(({ role: { slug, name } }) => <option key={slug} value={slug}>{name}</option>)}
                </select>
              </label>
            )}
            <label className="grid gap-1.5 text-sm font-medium">
              Add a note (optional)
              <textarea rows={4} maxLength={500} value={note} disabled={busy}
                onChange={(event) => setNote(event.target.value)} className={field} />
            </label>
            <p className="text-xs text-gray-600">Your contact details stay private until the poster accepts your request.</p>
            {error !== undefined && (
              <div role="alert" className="text-sm text-red-700">
                <p>{sendError(error)}</p>
                {error instanceof ApiError && error.status === 409 && (
                  <Link href="/requests" className="mt-1 inline-block font-semibold underline">Check your requests</Link>
                )}
                {error instanceof ApiError && error.signedOut && (
                  <Link href={`/login?next=${encodeURIComponent(pathname)}`} className="mt-1 inline-block font-semibold underline">Sign in</Link>
                )}
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <button type="button" disabled={busy} onClick={() => dialog.current?.close()}
                className="rounded-md border border-gray-300 px-3 py-2 text-sm font-medium hover:bg-gray-50 disabled:opacity-60">
                Cancel
              </button>
              <button type="submit" disabled={busy} className={primary}>{busy ? "Sending…" : "Confirm"}</button>
            </div>
          </form>
        )}
      </dialog>
    </>
  );
}
