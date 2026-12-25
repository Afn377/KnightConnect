import Image from "next/image";

function getInitials(name: string) {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part.charAt(0))
      .join("")
      .toUpperCase() || "KC"
  );
}

/** A student's picture, or their initials. Decorative: the name is always written next to it. */
export function StudentAvatar({ name, url, size = 44 }: { name: string; url?: string | null; size?: number }) {
  return (
    <span aria-hidden="true" style={{ width: size, height: size, fontSize: size * 0.32 }}
      className="flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-(--color-scarlet-soft) font-bold text-(--color-scarlet)">
      {url ? (
        <Image src={url} alt="" width={size} height={size} className="size-full object-cover" unoptimized />
      ) : getInitials(name)}
    </span>
  );
}
