"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

type AuthMode = "sign-in" | "sign-up";

type ToastState = {
  type: "success" | "error";
  message: string;
} | null;

function getErrorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === "object") {
    const maybeError = error as { message?: unknown; statusText?: unknown };
    if (typeof maybeError.message === "string" && maybeError.message.trim()) {
      return maybeError.message;
    }
    if (typeof maybeError.statusText === "string" && maybeError.statusText.trim()) {
      return maybeError.statusText;
    }
  }
  return fallback;
}

const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

export function AuthPanel() {
  const { data: session, isPending, error: sessionError, refetch } = authClient.useSession();
  const [mode, setMode] = useState<AuthMode>("sign-in");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [checkingApi, setCheckingApi] = useState(false);
  const [toast, setToast] = useState<ToastState>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setToast(null);
    setSubmitting(true);

    try {
      if (mode === "sign-up") {
        const result = await authClient.signUp.email({
          name: name.trim(),
          email: email.trim(),
          password,
        });
        if (result.error) {
          setToast({ type: "error", message: getErrorMessage(result.error, "Unable to create account.") });
          return;
        }
        setToast({ type: "success", message: "Account created. You are signed in." });
        setPassword("");
        await refetch();
        return;
      }

      const result = await authClient.signIn.email({
        email: email.trim(),
        password,
      });
      if (result.error) {
        setToast({ type: "error", message: getErrorMessage(result.error, "Unable to sign in.") });
        return;
      }
      setToast({ type: "success", message: "Signed in successfully." });
      setPassword("");
      await refetch();
    } catch (error) {
      setToast({ type: "error", message: getErrorMessage(error, "Authentication request failed.") });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerifyApiAccess() {
    setToast(null);
    setCheckingApi(true);
    try {
      const tokenResult = await authClient.token();
      if (tokenResult.error || !tokenResult.data?.token) {
        setToast({ type: "error", message: getErrorMessage(tokenResult.error, "Unable to get access token.") });
        return;
      }

      const response = await fetch(`${apiBaseUrl}/api/me`, {
        headers: {
          Authorization: `Bearer ${tokenResult.data.token}`,
        },
      });

      const payload = (await response.json().catch(() => null)) as
        | { user?: { email?: string | null; role?: string }; error?: { message?: string } }
        | null;

      if (!response.ok) {
        setToast({ type: "error", message: payload?.error?.message ?? "Protected API request failed." });
        return;
      }

      setToast({
        type: "success",
        message: `Protected API access confirmed for ${payload?.user?.email ?? "current user"} (${payload?.user?.role ?? "unknown role"}).`,
      });
    } catch (error) {
      setToast({ type: "error", message: getErrorMessage(error, "Protected API request failed.") });
    } finally {
      setCheckingApi(false);
    }
  }

  async function handleSignOut() {
    setToast(null);
    setSubmitting(true);
    try {
      const result = await authClient.signOut();
      if (result.error) {
        setToast({ type: "error", message: getErrorMessage(result.error, "Unable to sign out.") });
        return;
      }
      setName("");
      setEmail("");
      setPassword("");
      setToast({ type: "success", message: "Signed out." });
      await refetch();
    } catch (error) {
      setToast({ type: "error", message: getErrorMessage(error, "Unable to sign out.") });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGoogleSignIn() {
    setToast(null);
    setSubmitting(true);
    try {
      const result = await authClient.signIn.social({
        provider: "google",
        callbackURL: window.location.origin,
      });
      if (result.error) {
        setToast({
          type: "error",
          message: getErrorMessage(result.error, "Google sign-in is not available."),
        });
        setSubmitting(false);
      }
      // On success Better Auth redirects the browser.
    } catch (error) {
      setToast({ type: "error", message: getErrorMessage(error, "Google sign-in failed.") });
      setSubmitting(false);
    }
  }

  return (
    <section className="w-full max-w-md rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-sm">
      <div className="mb-4">
        <p className="text-sm font-medium text-muted-foreground">Account</p>
        <h2 className="mt-1 text-xl font-semibold tracking-tight">
          {session?.user ? "You are signed in" : mode === "sign-in" ? "Sign in to FastMed" : "Create your account"}
        </h2>
      </div>

      {toast ? (
        <div className="pointer-events-none fixed right-4 top-4 z-50 max-w-sm">
          <div
            role="status"
            aria-live="polite"
            className={`pointer-events-auto rounded-lg border px-4 py-3 text-sm shadow-lg ${
              toast.type === "success"
                ? "border-emerald-500/30 bg-background text-foreground"
                : "border-destructive/30 bg-background text-destructive"
            }`}
          >
            <p className="font-medium">{toast.type === "success" ? "Success" : "Error"}</p>
            <p className="mt-1 text-muted-foreground">{toast.message}</p>
          </div>
        </div>
      ) : null}

      {sessionError ? (
        <div className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          Unable to load session.
        </div>
      ) : null}

      {isPending ? (
        <p className="text-sm text-muted-foreground">Loading session...</p>
      ) : session?.user ? (
        <div className="space-y-4">
          <div className="rounded-lg bg-muted/50 px-3 py-3 text-sm">
            <p className="font-medium">{session.user.name || "FastMed user"}</p>
            <p className="text-muted-foreground">{session.user.email}</p>
          </div>
          <div className="flex flex-col gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={handleVerifyApiAccess}
              disabled={submitting || checkingApi}
            >
              {checkingApi ? "Checking API access..." : "Verify protected API access"}
            </Button>
            <Button type="button" variant="ghost" onClick={handleSignOut} disabled={submitting || checkingApi}>
              {submitting ? "Signing out..." : "Sign out"}
            </Button>
            <Link
              href="/profile"
              className="inline-flex items-center justify-center rounded-lg px-2.5 py-2 text-sm font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              Manage profile
            </Link>
          </div>
        </div>
      ) : (
        <form className="space-y-4" onSubmit={handleSubmit}>
          {mode === "sign-up" ? (
            <label className="block text-sm">
              <span className="mb-1.5 block font-medium">Name</span>
              <input
                className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none ring-ring/50 focus-visible:ring-3"
                name="name"
                type="text"
                autoComplete="name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={submitting}
              />
            </label>
          ) : null}

          <label className="block text-sm">
            <span className="mb-1.5 block font-medium">Email</span>
            <input
              className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none ring-ring/50 focus-visible:ring-3"
              name="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={submitting}
            />
          </label>

          <label className="block text-sm">
            <span className="mb-1.5 block font-medium">Password</span>
            <input
              className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none ring-ring/50 focus-visible:ring-3"
              name="password"
              type="password"
              autoComplete={mode === "sign-up" ? "new-password" : "current-password"}
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={submitting}
            />
          </label>

          <div className="flex flex-col gap-2">
            <Button type="submit" disabled={submitting}>
              {submitting ? "Please wait..." : mode === "sign-in" ? "Sign in" : "Create account"}
            </Button>
            <Button type="button" variant="outline" onClick={handleGoogleSignIn} disabled={submitting}>
              Continue with Google
            </Button>
          </div>

          <p className="text-sm text-muted-foreground">
            {mode === "sign-in" ? "No account yet?" : "Already have an account?"}{" "}
            <button
              type="button"
              className="font-medium text-foreground underline-offset-4 hover:underline"
              onClick={() => {
                setToast(null);
    
                setMode(mode === "sign-in" ? "sign-up" : "sign-in");
              }}
              disabled={submitting}
            >
              {mode === "sign-in" ? "Create one" : "Sign in"}
            </button>
          </p>
        </form>
      )}
    </section>
  );
}
