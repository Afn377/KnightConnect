import { UserRound } from "lucide-react";
import Image from "next/image";
import Link from "next/link";

export type Poster = {
  id?: string;
  display_name: string;
  major: string | null;
  year: string | null;
  avatar_url?: string | null;
};

/** Pass `postId` on the post's own page, so the student's profile links back to it. */
export function OpportunityPoster({ owner, postId }: { owner: Poster; postId?: string }) {
  const name = owner.display_name || "Rutgers Student";
  return (
    <div className="flex items-center gap-2 text-xs">
      {owner.avatar_url ? (
        <Image src={owner.avatar_url} alt="" width={32} height={32}
          className="size-8 shrink-0 rounded-full object-cover" unoptimized />
      ) : (
        <span className="shrink-0 rounded-full bg-gray-100 p-2 text-gray-600">
          <UserRound aria-hidden="true" size={16} />
        </span>
      )}
      <div className="min-w-0">
        <p className="break-words font-semibold">
          {owner.id ? (
            <Link href={`/students/${owner.id}${postId ? `?post=${postId}` : ""}`} className="underline-offset-2 hover:text-(--color-scarlet) hover:underline">{name}</Link>
          ) : name}
        </p>
        {(owner.major || owner.year) && (
          <p className="mt-0.5 break-words text-gray-600">
            {[owner.major, owner.year && owner.year[0].toUpperCase() + owner.year.slice(1)].filter(Boolean).join(" · ")}
          </p>
        )}
      </div>
    </div>
  );
}
