"use client";
import { Eye, EyeOff } from "lucide-react";
import { useState } from "react";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui";

/** Only ever returns to a page of this site. */
function destination(): string {
  const next = new URLSearchParams(window.location.search).get("next") ?? "/";
  try { const url = new URL(next, window.location.origin); return url.origin === window.location.origin && next.startsWith("/") ? url.pathname + url.search : "/"; } catch { return "/"; }
}

export default function Login() {
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // Straight from the field, because browsers can fill in a saved password before this page is ready to notice.
    const password = new FormData(e.currentTarget).get("password");
    if (!password) { setError("Enter your password."); return; }
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) });
      if (res.ok) { window.location.replace(destination()); return; }
      setError((await res.json().catch(() => null))?.error ?? "Couldn't sign in. Try again.");
    } catch { setError("FinanceOS isn't answering. It may still be starting."); }
    setBusy(false);
  }

  return (
    <main className="flex min-h-dvh items-center justify-center p-4">
      <title>Sign in · FinanceOS</title>
      <form method="post" action="/api/auth/login" onSubmit={submit} className="w-full max-w-[380px] rounded-[24px] bg-panel p-7 sm:p-8">
        <Logo size={44} />
        <h1 className="mt-5 text-2xl tracking-tight">Welcome back</h1>
        <label htmlFor="password" className="mb-1.5 mt-6 block text-sm font-medium">Password</label>
        <div className="relative">
          <input id="password" name="password" type={shown ? "text" : "password"} autoComplete="current-password" autoFocus aria-invalid={error ? true : undefined} aria-describedby={error ? "login-error" : undefined} className="field !h-12 !pr-12" />
          <button type="button" aria-label={shown ? "Hide password" : "Show password"} onClick={() => setShown(!shown)} className="absolute right-1.5 top-1.5 inline-flex h-9 w-9 items-center justify-center rounded-lg text-ink-2 hover:bg-sunken">{shown ? <EyeOff size={18} /> : <Eye size={18} />}</button>
        </div>
        {error && <p id="login-error" role="alert" className="mt-2 text-sm text-bad">{error}</p>}
        <Button type="submit" variant="primary" busy={busy} className="mt-5 !h-12 w-full">Sign in</Button>
      </form>
    </main>
  );
}
