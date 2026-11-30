"use client";

import type { ReactNode } from "react";

export type RequestStatus =
  | "new"
  | "pending"
  | "approved"
  | "declined"
  | "withdrawn";

export type RequestDirection = "received" | "sent";

export type ConnectionRequest = {
  id: number;
  direction: RequestDirection;
  name: string;
  major: string;
  year: string;
  opportunity: string;
  event: string;
  notes: string;
  matchReason: string;
  status: RequestStatus;
  email: string;
  discord: string;
  portfolio: string;
};

type RequestCardProps = {
  request: ConnectionRequest;
  onAccept: (id: number) => void;
  onDecline: (id: number) => void;
  onWithdraw: (id: number) => void;
  onContact: (request: ConnectionRequest) => void;
};

function getInitials(name: string) {
  return name
    .split(" ")
    .map((part) => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

function StatusBadge({ status }: { status: RequestStatus }) {
  const styles: Record<RequestStatus, string> = {
    new: "bg-green-50 text-green-700",
    pending: "bg-amber-50 text-amber-700",
    approved: "bg-green-50 text-green-700",
    declined: "bg-red-50 text-red-700",
    withdrawn: "bg-gray-100 text-gray-600",
  };

  const labels: Record<RequestStatus, string> = {
    new: "New",
    pending: "Pending",
    approved: "Approved",
    declined: "Declined",
    withdrawn: "Withdrawn",
  };

  return (
    <span
      className={`rounded-full px-3 py-1 text-xs font-medium ${styles[status]}`}
    >
      {labels[status]}
    </span>
  );
}

function ActionButton({
  children,
  onClick,
  secondary = false,
}: {
  children: ReactNode;
  onClick: () => void;
  secondary?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={
        secondary
          ? "flex-1 rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
          : "flex-1 rounded-md bg-[var(--color-scarlet)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--color-scarlet-dark)]"
      }
    >
      {children}
    </button>
  );
}

export function RequestCard({
  request,
  onAccept,
  onDecline,
  onWithdraw,
  onContact,
}: RequestCardProps) {
  const isHistory =
    request.status === "declined" || request.status === "withdrawn";

  return (
    <article className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex items-start gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-(--color-scarlet-soft) text-sm font-bold text-[var(--color-scarlet)]">
          {getInitials(request.name)}
        </div>

        <div className="min-w-0 flex-1">
          <h3 className="font-bold">{request.name}</h3>
          <p className="text-xs text-gray-500">
            {request.major} · {request.year}
          </p>
        </div>

        <StatusBadge status={request.status} />
      </div>

      <div className="mb-4 rounded-lg bg-gray-100 p-3">
        <p className="text-sm font-semibold">{request.opportunity}</p>
        <p className="mt-1 text-xs text-gray-500">{request.event}</p>
      </div>

      <div className="mb-4">
        <h4 className="mb-2 text-xs font-semibold text-gray-600">
          Notes from {request.direction === "received" ? request.name : "You"}
        </h4>
        <p className="rounded-lg bg-gray-50 p-3 text-sm leading-6 text-gray-700">
          {request.notes}
        </p>
      </div>

      <div className="mb-5 rounded-lg border border-[var(--color-scarlet-border)] bg-[var(--color-scarlet-surface)] p-3">
        <p className="text-sm font-semibold text-[var(--color-scarlet-dark)]">
          ✨ Why you may be a fit
        </p>
        <p className="mt-1 text-xs leading-5 text-gray-600">
          {request.matchReason}
        </p>
      </div>

      {isHistory ? (
        <div className="rounded-md bg-gray-100 px-4 py-2 text-center text-sm text-gray-500">
          Request {request.status}
        </div>
      ) : request.status === "approved" ? (
        <ActionButton onClick={() => onContact(request)}>
          View Contact Details
        </ActionButton>
      ) : request.direction === "received" ? (
        <div className="flex gap-3">
          <ActionButton secondary onClick={() => onDecline(request.id)}>
            Decline
          </ActionButton>
          <ActionButton onClick={() => onAccept(request.id)}>
            Accept
          </ActionButton>
        </div>
      ) : (
        <div className="flex gap-3">
          <ActionButton secondary onClick={() => onWithdraw(request.id)}>
            Withdraw Request
          </ActionButton>
        </div>
      )}
    </article>
  );
}
