"use client";

import { useEffect, useRef, type ReactNode } from "react";

export type FeedbackMessage = {
  section: "post" | "requests" | "invites";
  message: ReactNode;
  error?: boolean;
};

/** The result of an action. It takes focus because the button that was pressed is often gone by then. */
export function Feedback({ feedback, section }: { feedback?: FeedbackMessage; section: FeedbackMessage["section"] }) {
  const text = useRef<HTMLParagraphElement>(null);
  const shown = feedback?.section === section ? feedback : undefined;

  useEffect(() => {
    if (shown) text.current?.focus();
  }, [shown]);

  if (!shown) return null;
  return (
    <p ref={text} tabIndex={-1} role={shown.error ? "alert" : "status"}
      className={`mb-3 text-sm focus:outline-none ${shown.error ? "text-red-700" : "text-green-700"}`}>
      {shown.message}
    </p>
  );
}
