"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  ArrowUpRight,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Clock,
  LoaderCircle,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Banner, Field, inputClass } from "@/components/admin/admin-feedback";
import { AppointmentActions } from "@/components/appointments/appointment-actions";
import { StatusBadge } from "@/components/appointments/status-badge";
import { useAppointmentCatalog } from "@/components/appointments/use-appointment-catalog";
import {
  ApiError,
  listAppointments,
  type Appointment,
  type AppointmentStatus,
  type Pagination,
} from "@/lib/appointment-api";
import {
  formatAppointmentRange,
  formatConsultationFee,
  formatInBrowserTimeZone,
  formatInTimeZone,
  getAppointmentErrorGuidance,
  localDateTimeToIso,
  STATUS_LABELS,
} from "@/lib/appointment-form";
import { authClient } from "@/lib/auth-client";
import { getSessionRole } from "@/lib/session";

const PAGE_LIMIT = 10;
const ALL_STATUSES: AppointmentStatus[] = [
  "pending",
  "confirmed",
  "in_progress",
  "completed",
  "cancelled",
  "no_show",
];

export function AppointmentsDashboard() {
  const { data: session, isPending: sessionPending } = authClient.useSession();
  const role = getSessionRole(session);
  const isAuthenticated = !!session?.user;
  const allowed = role === "patient" || role === "doctor" || role === "admin";
  const catalog = useAppointmentCatalog(allowed, role === "admin");

  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [clinicId, setClinicId] = useState("");
  const [patientUserId, setPatientUserId] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const loadAppointments = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const fromResult = fromDate ? localDateTimeToIso(`${fromDate}T00:00`) : null;
      const toResult = toDate ? localDateTimeToIso(`${toDate}T23:59`) : null;
      const result = await listAppointments({
        page,
        limit: PAGE_LIMIT,
        ...(status ? { status: status as AppointmentStatus } : {}),
        ...(clinicId ? { clinicId } : {}),
        ...(role === "admin" && patientUserId.trim() ? { patientUserId: patientUserId.trim() } : {}),
        ...(fromResult?.ok && fromResult.iso ? { from: fromResult.iso } : {}),
        ...(toResult?.ok && toResult.iso ? { to: toResult.iso } : {}),
      });
      setAppointments(result.appointments);
      setPagination(result.pagination);
    } catch (error) {
      setLoadError(
        error instanceof ApiError
          ? getAppointmentErrorGuidance(error.status, error.message)
          : "Appointments could not be loaded. Please try again.",
      );
    } finally {
      setLoading(false);
    }
  }, [page, status, clinicId, patientUserId, fromDate, toDate, role]);

  useEffect(() => {
    if (sessionPending || !allowed) return;
    const timer = window.setTimeout(() => {
      void loadAppointments();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [sessionPending, allowed, loadAppointments, reloadNonce]);

  function refresh() {
    setReloadNonce((current) => current + 1);
  }

  function handleUpdated(updated: Appointment, message: string) {
    setSuccessMessage(message);
    if (appointments.some((entry) => entry.id === updated.id)) {
      setAppointments((current) =>
        current.map((entry) => (entry.id === updated.id ? updated : entry)),
      );
    } else {
      // Rescheduling creates a new appointment ID; reload to show the replacement.
      refresh();
    }
  }

  if (sessionPending) {
    return (
      <div className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground shadow-sm">
        <LoaderCircle className="mr-2 inline size-4 animate-spin" aria-hidden="true" />
        Loading your session...
      </div>
    );
  }
  if (!isAuthenticated) {
    return (
      <div className="rounded-2xl border border-border bg-card p-6 shadow-sm">
        <p className="text-sm font-medium text-muted-foreground">Account required</p>
        <h2 className="mt-2 text-xl font-semibold">Sign in to view appointments</h2>
        <p className="mt-2 text-sm text-muted-foreground">An authenticated account is required.</p>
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
  if (!allowed) {
    return (
      <Banner
        type="error"
        message="Appointment access is available to patient, doctor, and administrator accounts."
      />
    );
  }

  return (
    <div className="space-y-6">
      {successMessage ? <Banner type="success" message={successMessage} /> : null}
      {catalog.error ? <Banner type="warning" message={catalog.error} /> : null}
      {loadError ? <Banner type="error" message={loadError} /> : null}

      <section className="rounded-2xl border border-border bg-card text-card-foreground shadow-sm">
        <div className="flex flex-col gap-4 border-b border-border px-6 py-5 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-sm font-medium text-muted-foreground">
              {role === "patient" ? "Your bookings" : role === "doctor" ? "Your schedule" : "All bookings"}
            </p>
            <h2 className="mt-1 text-xl font-semibold tracking-tight">Appointments</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              {role === "admin"
                ? "Review and manage appointments across all clinics, doctors, and patients."
                : role === "doctor"
                  ? "Confirm, start, complete, or cancel appointments within your active clinic assignments."
                  : "Review upcoming and past bookings, manage holds, or reschedule."}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {role === "patient" ? (
              <Link
                href="/appointments/book"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-2.5 text-sm font-medium text-primary-foreground hover:bg-primary/80"
              >
                <CalendarPlus className="size-4" aria-hidden="true" />
                Book appointment
              </Link>
            ) : null}
            {role === "doctor" ? (
              <Link
                href="/availability"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-sm font-medium text-foreground hover:bg-muted"
              >
                <Clock className="size-4" aria-hidden="true" />
                Manage availability
              </Link>
            ) : null}
            <Button type="button" variant="outline" onClick={refresh} disabled={loading}>
              <RefreshCw data-icon="inline-start" className={loading ? "animate-spin" : ""} aria-hidden="true" />
              Refresh
            </Button>
          </div>
        </div>

        <div className="grid gap-3 border-b border-border px-6 py-4 sm:grid-cols-2 lg:grid-cols-5">
          <Field label="Status" htmlFor="appointment-status-filter">
            <select
              id="appointment-status-filter"
              className={inputClass}
              value={status}
              onChange={(event) => {
                setPage(1);
                setStatus(event.target.value);
              }}
            >
              <option value="">All statuses</option>
              {ALL_STATUSES.map((entry) => (
                <option key={entry} value={entry}>
                  {STATUS_LABELS[entry]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Clinic" htmlFor="appointment-clinic-filter">
            <select
              id="appointment-clinic-filter"
              className={inputClass}
              value={clinicId}
              onChange={(event) => {
                setPage(1);
                setClinicId(event.target.value);
              }}
            >
              <option value="">All clinics</option>
              {catalog.clinics.map((clinic) => (
                <option key={clinic.id} value={clinic.id}>
                  {clinic.name}{clinic.isActive ? "" : " (inactive)"}
                </option>
              ))}
            </select>
          </Field>
          <Field label="From (your local date)" htmlFor="appointment-from-filter">
            <input
              id="appointment-from-filter"
              type="date"
              className={inputClass}
              value={fromDate}
              onChange={(event) => {
                setPage(1);
                setFromDate(event.target.value);
              }}
            />
          </Field>
          <Field label="To (your local date)" htmlFor="appointment-to-filter">
            <input
              id="appointment-to-filter"
              type="date"
              className={inputClass}
              value={toDate}
              onChange={(event) => {
                setPage(1);
                setToDate(event.target.value);
              }}
            />
          </Field>
          {role === "admin" ? (
            <Field label="Patient user ID" htmlFor="appointment-patient-filter">
              <input
                id="appointment-patient-filter"
                type="text"
                className={inputClass}
                placeholder="Filter by user ID"
                value={patientUserId}
                onChange={(event) => {
                  setPage(1);
                  setPatientUserId(event.target.value);
                }}
              />
            </Field>
          ) : null}
        </div>

        <div className="px-6 py-5">
          {loading && appointments.length === 0 ? (
            <div className="flex items-center gap-3 text-sm text-muted-foreground">
              <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
              Loading appointments...
            </div>
          ) : appointments.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
              {loadError
                ? "Appointments could not be loaded. Use Refresh to try again."
                : role === "patient"
                  ? "No appointments yet. Book your first visit to get started."
                  : "No appointments match the selected filters."}
            </div>
          ) : (
            <div className="space-y-4">
              {appointments.map((appointment) => {
                const clinic = catalog.clinicById.get(appointment.clinicId);
                const department = catalog.departmentById.get(appointment.departmentId);
                return (
                  <article
                    key={appointment.id}
                    className="space-y-3 rounded-xl border border-border px-4 py-4"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <StatusBadge status={appointment.status} />
                          <p className="text-sm font-medium text-foreground">
                            {formatAppointmentRange(
                              appointment.startAt,
                              appointment.endAt,
                              appointment.timezone,
                            )}
                          </p>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Your local time: {formatInBrowserTimeZone(appointment.startAt)} · {appointment.slotDurationMinutes} min
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {clinic?.name ?? appointment.clinicId} · {department?.name ?? appointment.departmentId} · {appointment.timezone}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Fee: {formatConsultationFee(appointment.fee.minor, appointment.fee.currency)}
                          {appointment.consultationMode
                            ? ` · ${appointment.consultationMode === "video" ? "Video" : "In person"}`
                            : ""}
                          {role === "admin" ? ` · Patient: ${appointment.patientUserId}` : ""}
                          {role === "admin" ? ` · Doctor profile: ${appointment.doctorId}` : ""}
                        </p>
                        {appointment.status === "pending" && appointment.holdExpiresAt ? (
                          <p className="text-xs font-medium text-amber-700 dark:text-amber-400">
                            Hold expires: {formatInTimeZone(appointment.holdExpiresAt, appointment.timezone)}
                          </p>
                        ) : null}
                        {appointment.reasonForVisit ? (
                          <p className="text-xs text-muted-foreground">
                            Reason for visit: {appointment.reasonForVisit}
                          </p>
                        ) : null}
                        {appointment.cancellation ? (
                          <p className="text-xs text-muted-foreground">
                            Cancelled: {appointment.cancellation.reason}
                          </p>
                        ) : null}
                      </div>
                      <Link
                        href={`/appointments/${appointment.id}`}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1.5 text-[0.8rem] font-medium text-foreground hover:bg-muted"
                      >
                        Details
                        <ArrowUpRight className="size-3.5" aria-hidden="true" />
                      </Link>
                    </div>

                    <div className="border-t border-border pt-3">
                      <AppointmentActions
                        appointment={appointment}
                        role={role}
                        onUpdated={handleUpdated}
                      />
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {pagination ? (
            <div className="mt-5 flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-muted-foreground">
                Page {pagination.page} of {Math.max(pagination.totalPages, 1)} · {pagination.total} total
              </p>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={loading || page <= 1}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                >
                  <ChevronLeft data-icon="inline-start" aria-hidden="true" />
                  Previous
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={loading || (pagination.totalPages > 0 && page >= pagination.totalPages)}
                  onClick={() => setPage((current) => current + 1)}
                >
                  Next
                  <ChevronRight data-icon="inline-end" aria-hidden="true" />
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}
