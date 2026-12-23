"use client";

import { useEffect, useState } from "react";
import { AlertCircle, Check, CheckCircle2, Copy, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/admin-api";
import { getDoctorApiErrorGuidance } from "@/lib/doctor-form";

export const inputClass =
  "h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none ring-ring/50 transition-shadow placeholder:text-muted-foreground/70 focus-visible:ring-3 disabled:cursor-not-allowed disabled:opacity-60";

export const textareaClass =
  "min-h-24 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground outline-none ring-ring/50 transition-shadow placeholder:text-muted-foreground/70 focus-visible:ring-3 disabled:cursor-not-allowed disabled:opacity-60";

export function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.message.trim()) return error.message;
  return "Something went wrong. Please try again.";
}

export function Banner({ type, message }: { type: "success" | "error" | "warning" | "info"; message: string }) {
  const Icon = type === "success" ? CheckCircle2 : type === "info" ? Info : AlertCircle;
  const tone =
    type === "success"
      ? "border-emerald-500/30 bg-emerald-500/5 text-foreground"
      : type === "warning"
        ? "border-amber-500/40 bg-amber-500/5 text-foreground"
        : type === "info"
          ? "border-border bg-muted/40 text-foreground"
          : "border-destructive/30 bg-destructive/5 text-foreground";
  const iconTone =
    type === "success"
      ? "text-emerald-600 dark:text-emerald-400"
      : type === "warning"
        ? "text-amber-600 dark:text-amber-400"
        : type === "info"
          ? "text-muted-foreground"
          : "text-destructive";

  return (
    <div
      role={type === "error" ? "alert" : "status"}
      aria-live="polite"
      className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-sm ${tone}`}
    >
      <Icon className={`mt-0.5 size-4 shrink-0 ${iconTone}`} aria-hidden="true" />
      <p>{message}</p>
    </div>
  );
}

export function ErrorGuidanceBanner({ error, status }: { error: unknown; status?: number }) {
  const message = getErrorMessage(error);
  const effectiveStatus = status ?? (error instanceof ApiError ? error.status : 0);
  const guidance = getDoctorApiErrorGuidance(effectiveStatus, message);

  return (
    <div
      role="alert"
      aria-live="polite"
      className="flex items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-foreground"
    >
      <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
      <div className="space-y-1">
        <p className="font-medium">{guidance.headline}</p>
        <p className="text-muted-foreground">{guidance.detail}</p>
        {effectiveStatus ? <p className="text-xs text-muted-foreground">Status: {effectiveStatus}</p> : null}
      </div>
    </div>
  );
}

export function Field({
  label,
  htmlFor,
  error,
  hint,
  children,
  className,
}: {
  label: string;
  htmlFor: string;
  error?: string;
  hint?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={className ?? "space-y-1.5"}>
      <label htmlFor={htmlFor} className="block text-sm font-medium text-foreground">
        {label}
      </label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}

export function CopyButton({ value, label = "Copy user ID" }: { value: string; label?: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    if (state === "idle") return;
    const timer = window.setTimeout(() => setState("idle"), 2500);
    return () => window.clearTimeout(timer);
  }, [state]);

  async function handleCopy() {
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard unavailable");
      }
      await navigator.clipboard.writeText(value);
      setState("copied");
    } catch {
      setState("failed");
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" variant="outline" size="sm" onClick={() => void handleCopy()} aria-label={label}>
        {state === "copied" ? (
          <Check className="size-3.5" aria-hidden="true" />
        ) : (
          <Copy className="size-3.5" aria-hidden="true" />
        )}
        {state === "copied" ? "Copied" : "Copy user ID"}
      </Button>
      {state === "failed" ? (
        <span role="status" className="text-xs text-destructive">
          Copy unavailable — select the ID manually.
        </span>
      ) : null}
    </div>
  );
}
