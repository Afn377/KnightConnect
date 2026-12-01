import { UserRound } from "lucide-react";

export type Poster = {
  display_name: string;
  major: string | null;
  year: string | null;
};

export function OpportunityPoster({ owner }: { owner: Poster }) {
  return (
    <div className="flex items-center gap-2 text-xs">
      <span className="shrink-0 rounded-full bg-gray-100 p-2 text-gray-600">
        <UserRound aria-hidden="true" size={16} />
      </span>
      <div className="min-w-0">
        <p className="break-words font-semibold">{owner.display_name || "Rutgers Student"}</p>
        {(owner.major || owner.year) && (
          <p className="mt-0.5 text-gray-500">
            {[owner.major, owner.year && owner.year[0].toUpperCase() + owner.year.slice(1)].filter(Boolean).join(" · ")}
          </p>
        )}
      </div>
    </div>
  );
}
