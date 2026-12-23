"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  LoaderCircle,
  Plus,
  RefreshCw,
  Stethoscope,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Banner, CopyButton, ErrorGuidanceBanner } from "@/components/admin/admin-feedback";
import { DoctorAssignmentsSummary } from "@/components/admin/doctor-assignments-summary";
import { DoctorOnboardingForm } from "@/components/admin/doctor-onboarding-form";
import { useAdminCatalog } from "@/components/admin/use-admin-catalog";
import { authClient } from "@/lib/auth-client";
import { ApiError, listDoctors, type Doctor, type Pagination } from "@/lib/admin-api";
import { formatConsultationFee } from "@/lib/doctor-form";

const PAGE_LIMIT = 10;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function getSessionRole(session: unknown): string | null {
  if (!isRecord(session)) return null;
  const user = session.user;
  if (!isRecord(user)) return null;
  return typeof user.role === "string" ? user.role : null;
}

export function DoctorsManager() {
  const { data: session, isPending: sessionPending } = authClient.useSession();
  const isAuthenticated = !!session?.user;
  const isAdmin = getSessionRole(session) === "admin";

  const catalog = useAdminCatalog(isAdmin);

  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [page, setPage] = useState(1);
  const [includeInactive, setIncludeInactive] = useState(true);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [loadStatus, setLoadStatus] = useState<number | undefined>(undefined);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [createdDoctorId, setCreatedDoctorId] = useState<string | null>(null);

  const loadDoctors = useCallback(async (targetPage: number, showInactive: boolean) => {
    setLoading(true);
    setLoadError(null);
    setLoadStatus(undefined);
    try {
      const result = await listDoctors({ page: targetPage, limit: PAGE_LIMIT, includeInactive: showInactive });
      setDoctors(result.doctors);
      setPagination(result.pagination);
    } catch (error) {
      setLoadError(error);
      setLoadStatus(error instanceof ApiError ? error.status : 0);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (sessionPending || !isAuthenticated || !isAdmin) return;
    const timer = window.setTimeout(() => {
      void loadDoctors(page, includeInactive);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [sessionPending, isAuthenticated, isAdmin, page, includeInactive, loadDoctors, reloadNonce]);

  if (sessionPending) {
    return (
      <div className="rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-sm">
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
          <p>Loading your session...</p>
        </div>
      </div>
    );
  }
  if (!isAuthenticated) {
    return (
      <div className="rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-sm">
        <p className="text-sm font-medium text-muted-foreground">Account required</p>
        <h2 className="mt-2 text-xl font-semibold tracking-tight">Sign in to manage doctors</h2>
        <p className="mt-2 text-sm text-muted-foreground">An admin account is required.</p>
        <div className="mt-5">
          <Link href="/" className="inline-flex items-center justify-center rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/80">
            Go to sign in
          </Link>
        </div>
      </div>
    );
  }
  if (!isAdmin) {
    return (
      <div className="rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-sm">
        <Banner type="error" message="Admin access is required to manage doctors and provider onboarding." />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {successMessage ? (
        <div className="space-y-2">
          <Banner type="success" message={successMessage} />
          {createdDoctorId ? (
            <Link href={`/admin/doctors/${createdDoctorId}`} className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">
              Open doctor details <ArrowUpRight className="size-4" aria-hidden="true" />
            </Link>
          ) : null}
        </div>
      ) : null}
      {catalog.error ? <Banner type="warning" message={`${catalog.error} Use Reload catalog in the onboarding form to refresh names.`} /> : null}
      {loadError ? <ErrorGuidanceBanner error={loadError} status={loadStatus} /> : null}

      <div className="rounded-2xl border border-border bg-card text-card-foreground shadow-sm">
        <div className="flex flex-col gap-4 border-b border-border px-6 py-5 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-sm font-medium text-muted-foreground">Provider directory</p>
            <h2 className="mt-1 text-xl font-semibold tracking-tight">Doctors</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Review doctor profiles and clinic assignments, or onboard an existing Better Auth user.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2 text-sm text-muted-foreground">
              <input
                type="checkbox"
                checked={includeInactive}
                onChange={(event) => {
                  setPage(1);
                  setIncludeInactive(event.target.checked);
                }}
                className="size-4 rounded border-input"
              />
              Include inactive
            </label>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setLoadError(null);
                setReloadNonce((current) => current + 1);
              }}
              disabled={loading}
            >
              <RefreshCw data-icon="inline-start" className={loading ? "animate-spin" : ""} aria-hidden="true" />
              Retry
            </Button>
            <Button type="button" onClick={() => { setShowOnboarding(true); setSuccessMessage(null); }}>
              <Plus data-icon="inline-start" aria-hidden="true" />
              Onboard doctor
            </Button>
          </div>
        </div>

        <div className="px-6 py-5">
          {loading && doctors.length === 0 ? (
            <div className="flex items-center gap-3 text-sm text-muted-foreground">
              <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
              <p>Loading doctors...</p>
            </div>
          ) : doctors.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
              {loadError ? "Doctors could not be loaded. Use Retry to try again." : "No doctors found for the selected filter."}
            </div>
          ) : (
            <div className="space-y-4">
              {doctors.map((doctor) => (
                <article key={doctor.id} className="space-y-4 rounded-xl border border-border px-4 py-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-medium text-foreground">
                          License {doctor.licenseNumber} ({doctor.licenseCountry})
                        </p>
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${doctor.isActive ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : "bg-muted text-muted-foreground"}`}
                        >
                          {doctor.isActive ? "Active" : "Inactive"}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground">Doctor profile ID: {doctor.id}</p>
                      <p className="break-all font-mono text-xs text-muted-foreground">User ID: {doctor.userId}</p>
                      <div className="pt-1">
                        <CopyButton value={doctor.userId} />
                      </div>
                    </div>
                    <Link
                      href={`/admin/doctors/${doctor.id}`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1.5 text-[0.8rem] font-medium text-foreground hover:bg-muted"
                    >
                      <Stethoscope className="size-3.5" aria-hidden="true" />
                      View details
                    </Link>
                  </div>

                  <div className="grid gap-3 text-sm text-muted-foreground sm:grid-cols-3">
                    <p>Fee: <span className="text-foreground">{formatConsultationFee(doctor.consultationFee.minor, doctor.consultationFee.currency)}</span></p>
                    <p>Slot duration: <span className="text-foreground">{doctor.slotDurationMinutes} min</span></p>
                    <p>
                      Experience:{" "}
                      <span className="text-foreground">
                        {doctor.yearsOfExperience === null ? "Not specified" : `${doctor.yearsOfExperience} years`}
                      </span>
                    </p>
                  </div>

                  <div className="space-y-2 border-t border-border pt-3">
                    <p className="text-sm font-medium text-foreground">
                      Assignments ({doctor.clinicAssignments.length})
                    </p>
                    <DoctorAssignmentsSummary assignments={doctor.clinicAssignments} lookup={catalog.lookup} />
                  </div>
                </article>
              ))}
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
                  <ChevronLeft data-icon="inline-start" aria-hidden="true" />Previous
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={loading || (pagination.totalPages > 0 && page >= pagination.totalPages)}
                  onClick={() => setPage((current) => current + 1)}
                >
                  Next<ChevronRight data-icon="inline-end" aria-hidden="true" />
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {showOnboarding ? (
        <DoctorOnboardingForm
          catalog={catalog.lookup}
          clinics={catalog.clinics}
          departmentsByClinic={catalog.departmentsByClinic}
          catalogLoading={catalog.loading}
          catalogError={catalog.error}
          onReloadCatalog={catalog.reload}
          onCreated={(doctor, promoted) => {
            setShowOnboarding(false);
            setCreatedDoctorId(doctor.id);
            setSuccessMessage(
              promoted
                ? "Doctor onboarded and Better Auth role promotion confirmed."
                : "Doctor profile created. Check the doctor detail page for role promotion status.",
            );
            setPage(1);
            setReloadNonce((current) => current + 1);
          }}
          onCancel={() => setShowOnboarding(false)}
        />
      ) : null}
    </div>
  );
}
