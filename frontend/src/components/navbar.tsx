"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { UserRound } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { api, API_URL, ApiError } from "@/lib/api";

type Me = { avatar_url: string | null; pending_requests?: number };

/**
 * `avatarUrl` overrides the saved picture, for a page that is changing it. Change `refreshKey`
 * to re-read the number of waiting requests after answering one.
 */
export function Navbar({ login = false, avatarUrl, refreshKey }: {
  login?: boolean;
  avatarUrl?: string | null;
  refreshKey?: number;
}) {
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
  const profileMenuId = useId();
  const [me, setMe] = useState<Me>();
  const [signedOut, setSignedOut] = useState(false);
  const photo = avatarUrl === undefined ? me?.avatar_url : avatarUrl;
  const waiting = me?.pending_requests ?? 0;

  // Runs again whenever its page is shown, so the badge is current after each navigation.
  useEffect(() => {
    if (login) return;

    const controller = new AbortController();
    api<Me>("me/", { signal: controller.signal })
      .then((profile) => {
        if (controller.signal.aborted) return;
        setMe(profile);
        setSignedOut(false);
      })
      .catch((error) => {
        if (controller.signal.aborted || !(error instanceof ApiError && error.signedOut)) return;
        setMe(undefined);
        setSignedOut(true);
      });

    return () => controller.abort();
  }, [login, pathname, refreshKey]);

  // The page stays mounted when it is hidden, so close the menu on the way out.
  useLayoutEffect(() => () => setIsProfileMenuOpen(false), []);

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
    <nav aria-label="Main" className={`flex w-full flex-wrap items-center justify-between gap-x-5 gap-y-3 px-5 py-5 sm:px-8 ${login ? "" : "border-b border-gray-200"}`}>
      <Link href="/" className="flex items-center gap-3">
        <span className="text-xl font-bold">
          Knight<span className="text-(--color-scarlet)">Connect</span>
        </span>
      </Link>

      {login ? (
        <span className="text-sm font-medium text-gray-600">Rutgers University</span>
      ) : (
        <div className="flex w-full items-center justify-between gap-4 text-sm font-medium sm:w-auto sm:gap-6">
          <Link
            href="/opportunities"
            aria-current={opportunityActive ? "page" : undefined}
            className={`py-3 ${opportunityActive
              ? "text-(--color-scarlet)"
              : "text-gray-600 transition hover:text-(--color-scarlet)"}`}
          >
            Opportunity
          </Link>
          <Link
            href="/posts"
            aria-current={postActive ? "page" : undefined}
            className={`py-3 ${postActive ? "text-(--color-scarlet)" : "text-gray-600 transition hover:text-(--color-scarlet)"}`}
          >
            Post
          </Link>

          <Link
            href="/requests"
            aria-current={requestsActive ? "page" : undefined}
            className={`flex items-center gap-1.5 py-3 ${
              requestsActive
                ? "text-(--color-scarlet)"
                : "text-gray-600 transition hover:text-(--color-scarlet)"
            }`}
          >
            Requests
            {waiting > 0 && (
              <>
                <span aria-hidden="true"
                  className="grid h-5 min-w-5 place-items-center rounded-full bg-(--color-scarlet) px-1.5 text-xs font-bold text-white">
                  {waiting > 99 ? "99+" : waiting}
                </span>
                <span className="sr-only">, {waiting} waiting for your answer</span>
              </>
            )}
          </Link>

          {signedOut ? (
            <Link
              href={pathname === "/" ? "/login" : `/login?next=${encodeURIComponent(pathname)}`}
              className="flex h-12 items-center text-(--color-scarlet) hover:text-(--color-scarlet-dark)"
            >
              Sign in
            </Link>
          ) : (
            <div ref={profileMenuRef} className="relative"
              onBlur={(event) => {
                const next = event.relatedTarget;
                if (next && !event.currentTarget.contains(next)) setIsProfileMenuOpen(false);
              }}>
              <button
                ref={profileButtonRef}
                type="button"
                aria-label="Profile"
                aria-expanded={isProfileMenuOpen}
                aria-controls={isProfileMenuOpen ? profileMenuId : undefined}
                onClick={() => setIsProfileMenuOpen((open) => !open)}
                className={`flex h-12 w-12 items-center justify-center rounded-full bg-gray-200 text-(--color-nav-icon) ${profileActive ? "ring-2 ring-(--color-scarlet)" : ""} transition hover:bg-gray-300`}
              >
                {photo ? (
                  <Image src={photo} alt="" width={48} height={48}
                    className="size-12 rounded-full object-cover" unoptimized />
                ) : <UserRound aria-hidden="true" size={20} />}
              </button>

              {isProfileMenuOpen && (
                <div id={profileMenuId} className="absolute right-0 z-10 mt-2 w-48 rounded-md border border-gray-200 bg-white shadow-lg">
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
          )}
        </div>
      )}
    </nav>
  );
}
