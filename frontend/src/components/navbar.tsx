"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { UserRound } from "lucide-react";
import { useEffect, useRef, useState } from "react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

export function Navbar({ login = false, avatarUrl }: { login?: boolean; avatarUrl?: string | null }) {
  const pathname = usePathname();
  const opportunityActive = pathname === "/opportunities" || pathname.startsWith("/opportunities/");
  const postActive = pathname === "/posts" || pathname.startsWith("/posts/");
  const requestsActive = pathname === "/requests";
  const profileActive = pathname === "/profile";
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState("");
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const profileButtonRef = useRef<HTMLButtonElement>(null);
  const [savedAvatarUrl, setSavedAvatarUrl] = useState<string | null>(null);
  const photo = avatarUrl === undefined ? savedAvatarUrl : avatarUrl;

  useEffect(() => {
    if (login || avatarUrl !== undefined) return;

    const controller = new AbortController();
    fetch(`${API_URL}/api/me/`, {
      credentials: "include",
      cache: "no-store",
      signal: controller.signal,
    })
      .then((response) => response.ok ? response.json() : null)
      .then((profile: { avatar_url?: string | null } | null) => {
        if (!controller.signal.aborted) setSavedAvatarUrl(profile?.avatar_url ?? null);
      })
      .catch(() => {
        if (!controller.signal.aborted) setSavedAvatarUrl(null);
      });

    return () => controller.abort();
  }, [avatarUrl, login, pathname]);

  async function signOut() {
    if (signingOut) return;
    setSigningOut(true);
    setSignOutError("");

    try {
      const csrf = await fetch(`${API_URL}/api/auth/csrf/`, { credentials: "include" });
      if (!csrf.ok) throw new Error();
      const { csrf_token: token } = await csrf.json();
      const response = await fetch(`${API_URL}/api/auth/logout/`, {
        method: "POST",
        credentials: "include",
        headers: { "X-CSRFToken": token },
      });
      if (!response.ok) throw new Error();
      window.location.replace("/login");
    } catch {
      setSignOutError("Could not sign out. Please try again.");
      setSigningOut(false);
    }
  }

  useEffect(() => {
    if (!isProfileMenuOpen) {
      return;
    }

    function handleOutsideClick(event: MouseEvent) {
      if (
        profileMenuRef.current &&
        !profileMenuRef.current.contains(event.target as Node)
      ) {
        setIsProfileMenuOpen(false);
      }
    }

    function handleEscapeKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsProfileMenuOpen(false);
        if (profileMenuRef.current?.contains(event.target as Node)) {
          profileButtonRef.current?.focus();
        }
      }
    }

    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleEscapeKey);

    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleEscapeKey);
    };
  }, [isProfileMenuOpen]);

  return (
    <nav className={`flex w-full flex-wrap items-center justify-between gap-5 px-5 py-5 sm:px-8 ${login ? "" : "border-b border-gray-200"}`}>
      <Link href="/" className="flex items-center gap-3">
        <span className="text-xl font-bold">
          Knight<span className="text-(--color-scarlet)">Connect</span>
        </span>
      </Link>

      {login ? (
        <span className="text-sm font-medium text-gray-500">Rutgers University</span>
      ) : (
        <div className="flex flex-wrap items-center gap-6 text-sm font-medium">
          <Link
            href="/opportunities"
            aria-current={opportunityActive ? "page" : undefined}
            className={opportunityActive
              ? "text-(--color-scarlet)"
              : "text-gray-600 transition hover:text-(--color-scarlet)"}
          >
            Opportunity
          </Link>
          <Link
            href="/posts"
            aria-current={postActive ? "page" : undefined}
            className={postActive ? "text-(--color-scarlet)" : "text-gray-600 transition hover:text-(--color-scarlet)"}
          >
            Post
          </Link>

          <Link
            href="/requests"
            aria-current={requestsActive ? "page" : undefined}
            className={
              requestsActive
                ? "text-(--color-scarlet)"
                : "text-gray-600 transition hover:text-(--color-scarlet)"
            }
          >
            Requests
          </Link>

          <div ref={profileMenuRef} className="relative">
            <button
              ref={profileButtonRef}
              type="button"
              aria-label="Profile"
              aria-expanded={isProfileMenuOpen}
              onClick={() => setIsProfileMenuOpen((open) => !open)}
              className={`flex h-12 w-12 items-center justify-center rounded-full bg-gray-200 text-(--color-nav-icon) ${profileActive ? "ring-2 ring-(--color-scarlet)" : ""} transition hover:bg-gray-300`}
            >
              {photo ? (
                <Image src={photo} alt="" width={48} height={48}
                  className="size-12 rounded-full object-cover" unoptimized />
              ) : <UserRound aria-hidden="true" size={20} />}
            </button>

            {isProfileMenuOpen && (
              <div className="absolute right-0 z-10 mt-2 w-48 rounded-md border border-gray-200 bg-white shadow-lg">
                <Link
                  href="/profile"
                  aria-current={profileActive ? "page" : undefined}
                  onClick={() => setIsProfileMenuOpen(false)}
                  className="block px-4 py-2 text-sm text-gray-700 hover:bg-gray-100"
                >
                  View Profile
                </Link>
                <button
                  type="button"
                  onClick={signOut}
                  disabled={signingOut}
                  className="block w-full px-4 py-2 text-left text-sm text-gray-700 hover:bg-gray-100 disabled:opacity-60"
                >
                  {signingOut ? "Signing out…" : "Sign out"}
                </button>
                {signOutError && <p role="alert" className="px-4 pb-2 text-xs text-red-700">{signOutError}</p>}
              </div>
            )}
          </div>
        </div>
      )}
    </nav>
  );
}
