"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, LoaderCircle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Banner } from "@/components/admin/admin-feedback";
import { AppointmentActions } from "@/components/appointments/appointment-actions";
import { StatusBadge } from "@/components/appointments/status-badge";
import { useAppointmentCatalog } from "@/components/appointments/use-appointment-catalog";
import { ApiError, getAppointment, type Appointment } from "@/lib/appointment-api";
import {
  formatAppointmentRange,
  formatConsultationFee,
  formatInBrowserTimeZone,
  formatInTimeZone,
  formatUtcTimestamp,
  getAppointmentErrorGuidance,
} from "@/lib/appointment-form";
import { authClient } from "@/lib/auth-client";
import { getSessionRole } from "@/lib/session";

export function AppointmentDetail({ appointmentId }: { appointmentId: string }) {
  const router = useRouter();
  const { data: session, isPending: sessionPending } = authClient.useSession();
  const role = getSessionRole(session);
  const catalog = useAppointmentCatalog(!!session?.user, role === "admin");

  const [appointment, setAppointment] = useState<Appointment | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await getAppointment(appointmentId);
      setAppointment(result.appointment);
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? getAppointmentErrorGuidance(caught.status, caught.message)
          : "Appointment details could not be loaded. Please try again.",
      );
    } finally {
      setLoading(false);
    }
  }, [appointmentId]);

  useEffect(() => {
    if (sessionPending || !session?.user) return;
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [sessionPending, session?.user, load, nonce]);

  if (sessionPending) {
    return (
      <div className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground shadow-sm">
        <LoaderCircle className="mr-2 inline size-4 animate-spin" aria-hidden="true" />
        Loading your session...
      </div>
    );
  }
  if (!session?.user) {
    return (
      <div className="rounded-2xl border border-border bg-card p-6 shadow-sm">
        <p className="text-sm font-medium text-muted-foreground">Account required</p>
        <h2 className="mt-2 text-xl font-semibold">Sign in to view appointment details</h2>
        <div className="mt-5">
          <Link
            href="/"
            className="inline-flex items-center justify-center rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/80"
          >
            Go to sign in
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Link
        href="/appointments"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Back to appointments
      </Link>

      {successMessage ? <Banner type="success" message={successMessage} /> : null}
      {catalog.error ? <Banner type="warning" message={catalog.error} /> : null}
      {error ? <Banner type="error" message={error} /> : null}

      {loading && !appointment ? (
        <div className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground shadow-sm">
          <LoaderCircle className="mr-2 inline size-4 animate-spin" aria-hidden="true" />
          Loading appointment details...
        </div>
      ) : !appointment ? (
        <div className="rounded-2xl border border-border bg-card p-6 shadow-sm">
          <p className="text-sm text-muted-foreground">
            {error ? "Appointment details could not be loaded." : "Appointment not found."}
          </p>
          <Button type="button" variant="outline" className="mt-4" onClick={() => setNonce((current) => current + 1)}>
            <RefreshCw data-icon="inline-start" aria-hidden="true" />
            Retry
          </Button>
        </div>
      ) : (
        <section className="space-y-6 rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-sm">
          <div className="flex flex-col gap-3 border-b border-border pb-5 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={appointment.status} />
                <span className="text-sm text-muted-foreground">Appointment {appointment.id}</span>
              </div>
              <h2 className="text-xl font-semibold tracking-tight">
                {formatAppointmentRange(appointment.startAt, appointment.endAt, appointment.timezone)}
              </h2>
              <p className="text-sm text-muted-foreground">
                Your local time: {formatInBrowserTimeZone(appointment.startAt)} · {appointment.slotDurationMinutes} min
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loading}
              onClick={() => setNonce((current) => current + 1)}
            >
              <RefreshCw data-icon="inline-start" className={loading ? "animate-spin" : ""} aria-hidden="true" />
              Refresh
            </Button>
          </div>

          {appointment.status === "pending" && appointment.holdExpiresAt ? (
            <Banner
              type="warning"
              message={`This booking is on hold until ${formatInTimeZone(appointment.holdExpiresAt, appointment.timezone)}. If the hold expires, the slot may be released to other patients.`}
            />
          ) : null}

          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs font-medium text-muted-foreground">Clinic</dt>
              <dd className="mt-1 text-foreground">
                {catalog.clinicById.get(appointment.clinicId)?.name ?? appointment.clinicId}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-muted-foreground">Department</dt>
              <dd className="mt-1 text-foreground">
                {catalog.departmentById.get(appointment.departmentId)?.name ?? appointment.departmentId}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-muted-foreground">Doctor profile</dt>
              <dd className="mt-1 font-mono text-xs text-foreground">{appointment.doctorId}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-muted-foreground">Patient user ID</dt>
              <dd className="mt-1 break-all font-mono text-xs text-foreground">
                {appointment.patientUserId}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-muted-foreground">Consultation fee</dt>
              <dd className="mt-1 text-foreground">
                {formatConsultationFee(appointment.fee.minor, appointment.fee.currency)}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-muted-foreground">Consultation mode</dt>
              <dd className="mt-1 text-foreground">
                {appointment.consultationMode === "video"
                  ? "Video"
                  : appointment.consultationMode === "in_person"
                    ? "In person"
                    : "Not specified"}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-muted-foreground">Clinic timezone</dt>
              <dd className="mt-1 text-foreground">{appointment.timezone}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-muted-foreground">Created</dt>
              <dd className="mt-1 text-foreground">{formatUtcTimestamp(appointment.createdAt)}</dd>
            </div>
          </dl>

          {appointment.reasonForVisit ? (
            <div className="space-y-1">
              <p className="text-xs font-medium text-muted-foreground">Reason for visit</p>
              <p className="text-sm text-foreground">{appointment.reasonForVisit}</p>
            </div>
          ) : null}

          {appointment.cancellation ? (
            <div className="space-y-1 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3">
              <p className="text-sm font-medium text-foreground">Cancellation</p>
              <p className="text-xs text-muted-foreground">
                {appointment.cancellation.reason} · {formatUtcTimestamp(appointment.cancellation.cancelledAt)}
              </p>
            </div>
          ) : null}

          <div className="border-t border-border pt-5">
            <AppointmentActions
              appointment={appointment}
              role={role}
              onUpdated={(updated, message) => {
                if (updated.id !== appointmentId) {
                  // Rescheduling atomically replaces the appointment with a new ID.
                  router.replace(`/appointments/${updated.id}`);
                  return;
                }
                setAppointment(updated);
                setSuccessMessage(message);
              }}
            />
          </div>

          <div className="space-y-3 border-t border-border pt-5">
            <h3 className="text-sm font-semibold text-foreground">Status history</h3>
            {appointment.statusHistory.length === 0 ? (
              <p className="text-sm text-muted-foreground">No status changes recorded yet.</p>
            ) : (
              <ol className="space-y-2">
                {appointment.statusHistory.map((entry, index) => (
                  <li key={`${entry.changedAt}-${index}`} className="rounded-lg border border-border px-3 py-2 text-xs text-muted-foreground">
                    <p className="text-foreground">
                      {entry.from ? `${entry.from} → ` : ""}
                      {entry.to} · {entry.reason ?? "No reason recorded"}
                    </p>
                    <p className="mt-1">
                      {formatUtcTimestamp(entry.changedAt)}
                      {entry.changedByUserId ? ` · by ${entry.changedByUserId}` : " · by system"}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
