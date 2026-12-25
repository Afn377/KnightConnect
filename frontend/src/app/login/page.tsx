
"use client";

import { Navbar } from "@/components/navbar";
import { api, ApiError } from "@/lib/api";
import Link from "next/link";
import { FormEvent, Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { safeNextPath } from "./next-path";

const RESEND_SECONDS = 30;

type LoginStep = "email" | "code";
type Student = { email: string; display_name: string };

/** New students fill in their profile first; the profile page can send them on to `next`. */
function destination(student: Student, next: string | null) {
  if (student.display_name) return next ?? "/opportunities";
  return next && next !== "/profile" ? `/profile?next=${encodeURIComponent(next)}` : "/profile";
}

function authError(error: unknown) {
  if (!(error instanceof ApiError)) return "Something went wrong. Please try again.";
  if (error.status !== 429) return error.message;
  const minutes = Math.ceil(Number(error.message.match(/(\d+) second/)?.[1]) / 60);
  return `Too many tries. Please wait ${minutes ? `${minutes} ${minutes === 1 ? "minute" : "minutes"}` : "a while"} and try again.`;
}

function LoginForm() {
  const next = safeNextPath(useSearchParams().get("next"));
  const codeInput = useRef<HTMLInputElement>(null);

  const [signedIn, setSignedIn] = useState<Student>();
  const [step, setStep] = useState<LoginStep>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [changingEmail, setChangingEmail] = useState(false);
  const [resendIn, setResendIn] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    api<Student>("me/", { signal: controller.signal })
      .then((student) => {
        if (!controller.signal.aborted) setSignedIn(student);
      })
      // Signed out, or unreachable: either way the form is what to show.
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!resendIn) return;
    const timer = setTimeout(() => setResendIn(resendIn - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendIn]);

  async function requestCode(address: string) {
    setError("");
    setMessage("");
    setLoading(true);

    try {
      await api("auth/request-code/", { method: "POST", body: JSON.stringify({ email: address }) });
      setEmail(address);
      setCode("");
      setStep("code");
      setResendIn(RESEND_SECONDS);
      setMessage("We emailed you a code. If it isn’t there in a minute, check your spam folder.");
      codeInput.current?.focus();
    } catch (err) {
      setError(err instanceof ApiError && err.status >= 500
        ? "We couldn’t email your code. Please try again in a few minutes."
        : authError(err));
    } finally {
      setLoading(false);
    }
  }

  async function signOut() {
    setError("");
    setLoading(true);
    try {
      await api("auth/logout/", { method: "POST" });
      window.location.reload();
    } catch (err) {
      setError(authError(err));
      setLoading(false);
    }
  }

  async function handleRequestCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");

    const normalizedEmail = email.trim().toLowerCase();

    if (
      !normalizedEmail.endsWith("@rutgers.edu") &&
      !normalizedEmail.endsWith("@scarletmail.rutgers.edu")
    ) {
      setError("Please enter a valid Rutgers email address.");
      return;
    }

    await requestCode(normalizedEmail);
  }

  async function handleVerifyCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");

    if (!/^\d{6}$/.test(code)) {
      setError("Please enter the six-digit verification code.");
      return;
    }

    setLoading(true);

    try {
      const { user } = await api<{ user: Student }>("auth/verify-code/", {
        method: "POST",
        body: JSON.stringify({ email, code }),
      });
      // A full page load, so nothing of the account used before in this tab stays in memory.
      // Stay busy until it replaces this page.
      window.location.replace(destination(user, next));
    } catch (err) {
      setError(authError(err));
      setLoading(false);
      codeInput.current?.select();
    }
  }

  if (signedIn) {
    return (
      <>
        <h1 className="text-3xl font-bold tracking-tight">You’re already signed in</h1>
        <p className="mt-3 break-words text-sm leading-6 text-gray-600">
          Signed in as {signedIn.display_name ? `${signedIn.display_name} (${signedIn.email})` : signedIn.email}.
        </p>
        {error && (
          <div role="alert" className="mt-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}
        <Link
          href={destination(signedIn, next)}
          className="mt-7 block w-full rounded-xl bg-[#CC0033] px-5 py-3 text-center font-semibold text-white transition hover:bg-[#a9002a]"
        >
          Continue
        </Link>
        <button
          type="button"
          onClick={() => void signOut()}
          disabled={loading}
          className="mt-5 w-full text-sm font-semibold text-[#CC0033] hover:underline disabled:opacity-60"
        >
          {loading ? "Signing out…" : "Sign out and use a different account"}
        </button>
      </>
    );
  }

  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">
        {step === "email" ? "Welcome to KnightConnect" : "Check your email"}
      </h1>

      <p className="mt-3 text-sm leading-6 text-gray-600">
        {step === "email"
          ? "Connect with Rutgers students, discover hackathons, and find your next teammate."
          : `Enter the six-digit verification code for ${email}.`}
      </p>

      {error && (
        <div
          role="alert"
          className="mt-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {error}
        </div>
      )}

      {message && (
        <div
          role="status"
          className="mt-6 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800"
        >
          {message}
        </div>
      )}

      {step === "email" ? (
        <form key="email" onSubmit={handleRequestCode} className="mt-7 space-y-5">
          <div>
            <label
              htmlFor="email"
              className="mb-2 block text-sm font-semibold"
            >
              Rutgers email
            </label>

            <input
              id="email"
              type="email"
              autoComplete="email"
              autoFocus={changingEmail}
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="netid@scarletmail.rutgers.edu"
              className="w-full rounded-xl border border-gray-300 px-4 py-3 text-sm outline-none placeholder:text-gray-500 transition focus:border-[#CC0033] focus:ring-2 focus:ring-red-100"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-[#CC0033] px-5 py-3 font-semibold text-white transition hover:bg-[#a9002a] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading ? "Sending code..." : "Continue with Rutgers Email"}
          </button>
        </form>
      ) : (
        <form key="code" onSubmit={handleVerifyCode} className="mt-7 space-y-5">
          <div>
            <label
              htmlFor="code"
              className="mb-2 block text-sm font-semibold"
            >
              Verification code
            </label>

            <input
              ref={codeInput}
              id="code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              required
              value={code}
              onChange={(event) =>
                setCode(event.target.value.replace(/\D/g, "").slice(0, 6))
              }
              placeholder="123456"
              className="w-full rounded-xl border border-gray-300 px-4 py-3 text-center text-2xl font-bold tracking-[0.4em] outline-none transition focus:border-[#CC0033] focus:ring-2 focus:ring-red-100"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-[#CC0033] px-5 py-3 font-semibold text-white transition hover:bg-[#a9002a] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading ? "Verifying..." : "Verify & Sign In"}
          </button>

          <button
            type="button"
            onClick={() => void requestCode(email)}
            disabled={loading || resendIn > 0}
            className="w-full text-sm font-semibold text-[#CC0033] hover:underline disabled:text-gray-600 disabled:no-underline"
          >
            {resendIn > 0 ? `Send a new code in ${resendIn}s` : "Send a new code"}
          </button>

          <button
            type="button"
            onClick={() => {
              setChangingEmail(true);
              setStep("email");
              setCode("");
              setError("");
              setMessage("");
            }}
            className="w-full text-sm font-semibold text-[#CC0033] hover:underline"
          >
            Use a different email
          </button>
        </form>
      )}
    </>
  );
}

/** A fresh form for each visit; pages stay mounted after you leave them. */
function Login() {
  const { bfcacheId } = useRouter();
  return <LoginForm key={bfcacheId} />;
}

export default function LoginPage() {
  return (
    <main className="min-h-screen bg-[#f8f8fa] text-gray-900">
      <header className="border-b border-gray-200 bg-white">
        <Navbar login />
      </header>

      <div className="flex min-h-[calc(100vh-85px)] items-center justify-center px-5 py-12">
        <div className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-8 shadow-sm sm:p-10">
          <div className="mb-7 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#CC0033] text-2xl font-bold text-white">
            K
          </div>

          <Suspense fallback={<p role="status" className="text-sm text-gray-600">Loading…</p>}>
            <Login />
          </Suspense>

          <div className="mt-8 border-t border-gray-100 pt-6">
            <p className="text-center text-xs leading-5 text-gray-500">
              Exclusively for the Rutgers community.
              <br />
              Your email is used to verify your student account.
            </p>
          </div>
        </div>
      </div>
    </main>
  );
}
