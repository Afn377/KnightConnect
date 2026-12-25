"use client";

import { CircleCheck } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { safeNextPath } from "@/app/login/next-path";

const link = "font-semibold text-(--color-scarlet-dark) underline";

/**
 * Tells a new student what to add before teammates can recognise and match them, then
 * sends them on to wherever they were going when they had to sign in.
 */
export function ProfilePrompt({ hasName, hasMatching }: { hasName: boolean; hasMatching: boolean }) {
  const next = safeNextPath(useSearchParams().get("next"));
  if (hasName && hasMatching && !next) return null;

  const missing = [
    !hasName && "your name",
    !hasMatching && "your skills, roles and hackathons",
  ].filter((item) => item !== false);

  return (
    <div role="status" className="mb-6 rounded-lg border border-(--color-scarlet-border) bg-(--color-scarlet-surface) p-4 text-sm">
      {missing.length ? (
        <>
          <p className="font-semibold text-(--color-scarlet-dark)">Finish your profile</p>
          <p className="mt-1 text-gray-700">
            Add {missing.join(" and ")} so teammates know who you are and we can find teams that fit.
          </p>
          {hasName && <Link href={next ?? "/opportunities"} className={`mt-2 inline-block ${link}`}>Skip for now</Link>}
        </>
      ) : (
        <p className="flex flex-wrap items-center gap-2 text-gray-700">
          <CircleCheck aria-hidden="true" size={18} className="text-green-700" /> Your profile is ready.
          <Link href={next ?? "/opportunities"} className={link}>Continue where you left off</Link>
        </p>
      )}
    </div>
  );
}
