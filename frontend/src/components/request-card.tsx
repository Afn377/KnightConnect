"use client";

import { Puzzle } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { StudentAvatar } from "@/components/student-avatar";

type RequestCardProps = {
  name: string;
  avatarUrl?: string | null;
  studentHref?: string;
  studentDetails: string;
  opportunity: string;
  opportunityHref?: string;
  opportunityDetails: string;
  message: string;
  fit: string[];
  status: string;
  statusLabel: string;
  incoming: boolean;
  busy: boolean;
  error?: string;
  menu?: ReactNode;
  onAccept: () => void;
  onDecline: () => void;
  onWithdraw: () => void;
  onContact: () => void;
};

function statusTagTone(status: string) {
  switch (status) {
    case "accepted":
      return "tag--positive";
    case "pending":
      return "tag--pending";
    case "declined":
    case "expired":
      return "tag--negative";
    default:
      return "";
  }
}

/** Links to a student or post. A deleted post keeps its title but has no page to open. */
export function MaybeLink({ href, children }: { href?: string; children: ReactNode }) {
  if (!href) return children;
  return (
    <Link href={href} className="underline decoration-gray-300 underline-offset-2 hover:text-(--color-scarlet) hover:decoration-current">
      {children}
    </Link>
  );
}

function ActionButton({
  children,
  onClick,
  secondary = false,
  disabled = false,
}: {
  children: ReactNode;
  onClick: () => void;
  secondary?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={
        secondary
          ? "w-full flex-1 rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          : "w-full flex-1 rounded-md bg-(--color-scarlet) px-3 py-2 text-sm font-medium text-white hover:bg-(--color-scarlet-dark) disabled:opacity-50"
      }
    >
      {children}
    </button>
  );
}

export function RequestCard({
  name,
  avatarUrl,
  studentHref,
  studentDetails,
  opportunity,
  opportunityHref,
  opportunityDetails,
  message,
  fit,
  status,
  statusLabel,
  incoming,
  busy,
  error,
  menu,
  onAccept,
  onDecline,
  onWithdraw,
  onContact,
}: RequestCardProps) {
  const isHistory =
    status !== "pending" && status !== "accepted";

  return (
    <article className="flex flex-col gap-3 rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
      <div className="flex items-start gap-3 border-b border-gray-200 pb-3">
        <StudentAvatar name={name} url={avatarUrl} />

        <div className="min-w-0 flex-1">
          <h3 className="break-words font-bold"><MaybeLink href={studentHref}>{name}</MaybeLink></h3>
          <p className="break-words text-xs text-gray-500">
            {studentDetails}
          </p>
        </div>

        <span className={`tag shrink-0 whitespace-nowrap ${statusTagTone(status)}`}>
          {statusLabel}
        </span>
        {menu}
      </div>

      <div className="rounded-lg border border-gray-200 p-2.5">
        <p className="break-words text-sm font-semibold"><MaybeLink href={opportunityHref}>{opportunity}</MaybeLink></p>
        <p className="mt-1 text-xs text-gray-500">{opportunityDetails}</p>
      </div>

      <div>
        <h4 className="mb-2 text-xs font-semibold text-gray-600">
          {incoming ? `Message from ${name}` : "Your message"}
        </h4>
        <p className="whitespace-pre-wrap wrap-break-word rounded-lg bg-gray-50 p-2.5 text-sm leading-6 text-gray-700">
          {message}
        </p>
      </div>

      {fit.length > 0 && (
        <div className="rounded-lg border border-(--color-scarlet-border) bg-(--color-scarlet-surface) p-2.5">
          <p className="flex items-center gap-2 text-sm font-semibold text-(--color-scarlet-dark)">
            <Puzzle aria-hidden="true" size={16} /> Why you may be a fit
          </p>
          <ul className="mt-1 list-disc space-y-0.5 pl-6 text-xs leading-5 text-gray-700">
            {fit.slice(0, 4).map((reason, index) => (
              <li key={index}>{reason}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-auto border-t border-gray-200 pt-3">
        {error && (
          <p role="alert" className="mb-3 rounded-md border border-red-200 bg-red-50 p-2.5 text-sm text-red-700">
            {error}
          </p>
        )}
        {isHistory ? (
          <div className="rounded-md bg-gray-100 px-3 py-2 text-center text-sm text-gray-600">
            Request {statusLabel.toLowerCase()}
          </div>
        ) : status === "accepted" ? (
          <ActionButton onClick={onContact}>
            View Contact Details
          </ActionButton>
        ) : incoming ? (
          <div className="flex gap-3">
            <ActionButton secondary disabled={busy} onClick={onDecline}>
              Decline
            </ActionButton>
            <ActionButton disabled={busy} onClick={onAccept}>
              {busy ? "Saving..." : "Accept"}
            </ActionButton>
          </div>
        ) : (
          <div className="flex gap-3">
            <ActionButton secondary disabled={busy} onClick={onWithdraw}>
              {busy ? "Saving..." : "Withdraw Request"}
            </ActionButton>
          </div>
        )}
      </div>
    </article>
  );
}
