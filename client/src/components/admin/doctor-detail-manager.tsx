"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Clock, LoaderCircle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Banner, CopyButton, ErrorGuidanceBanner, Field, inputClass } from "@/components/admin/admin-feedback";
import { ClinicAssignmentsEditor } from "@/components/admin/clinic-assignments-editor";
import { DoctorAssignmentsSummary } from "@/components/admin/doctor-assignments-summary";
import { DoctorProfessionalFields } from "@/components/admin/doctor-professional-fields";
import { useAdminCatalog } from "@/components/admin/use-admin-catalog";
import { authClient } from "@/lib/auth-client";
import {
  ApiError,
  getDoctor,
  patchDoctor,
  retryDoctorPromotion,
  type Doctor,
} from "@/lib/admin-api";
import {
  buildDoctorPatchPayload,
  formatConsultationFee,
  toDoctorFormState,
  validateDoctorForm,
  type DoctorFormErrors,
  type DoctorFormState,
} from "@/lib/doctor-form";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function getSessionRole(session: unknown): string | null {
  if (!isRecord(session)) return null;
  const user = session.user;
  if (!isRecord(user)) return null;
  return typeof user.role === "string" ? user.role : null;
}

type ActionFeedback = {
  kind: "success" | "error";
  message?: string;
  error?: unknown;
  status?: number;
};

export function DoctorDetailManager({ doctorId }: { doctorId: string }) {
  const { data: session, isPending: sessionPending } = authClient.useSession();
  const isAuthenticated = !!session?.user;
  const isAdmin = getSessionRole(session) === "admin";
  const catalog = useAdminCatalog(isAdmin);

  const [doctor, setDoctor] = useState<Doctor | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [loadStatus, setLoadStatus] = useState<number | undefined>(undefined);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [form, setForm] = useState<DoctorFormState | null>(null);
  const [initialForm, setInitialForm] = useState<DoctorFormState | null>(null);
  const [fieldErrors, setFieldErrors] = useState<DoctorFormErrors>({});
  const [saveFeedback, setSaveFeedback] = useState<ActionFeedback | null>(null);
  const [saving, setSaving] = useState(false);

  const [confirmStatus, setConfirmStatus] = useState<"deactivate" | "reactivate" | null>(null);
  const [statusFeedback, setStatusFeedback] = useState<ActionFeedback | null>(null);
  const [statusChanging, setStatusChanging] = useState(false);

  const [promotionFeedback, setPromotionFeedback] = useState<ActionFeedback | null>(null);
  const [promoting, setPromoting] = useState(false);

  const hasChanges = useMemo(
    () => !!form && !!initialForm && JSON.stringify(form) !== JSON.stringify(initialForm),
    [form, initialForm],
  );
  const dirtyRef = useRef(false);
  useEffect(() => {
    dirtyRef.current = hasChanges;
  }, [hasChanges]);

  const loadDoctor = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setLoadStatus(undefined);
    try {
      const result = await getDoctor(doctorId, true);
      setDoctor(result.doctor);
      const nextForm = toDoctorFormState(result.doctor);
      setInitialForm(nextForm);
      if (!dirtyRef.current) setForm(nextForm);
    } catch (error) {
      setLoadError(error);
      setLoadStatus(error instanceof ApiError ? error.status : 0);
    } finally {
      setLoading(false);
    }
  }, [doctorId]);

  useEffect(() => {
    if (sessionPending || !isAuthenticated || !isAdmin) return;
    const timer = window.setTimeout(() => {
      void loadDoctor();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [sessionPending, isAuthenticated, isAdmin, loadDoctor, reloadNonce]);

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
        <h2 className="mt-2 text-xl font-semibold tracking-tight">Sign in to view doctor details</h2>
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
        <Banner type="error" message="Admin access is required to manage doctor profiles." />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/doctors" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden="true" />Back to doctors
        </Link>
      </div>

      {loadError ? (
        <div className="space-y-3 rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-sm">
          <ErrorGuidanceBanner error={loadError} status={loadStatus} />
          <Button
            type="button"
            variant="outline"
            onClick={() => setReloadNonce((current) => current + 1)}
            disabled={loading}
          >
            <RefreshCw data-icon="inline-start" className={loading ? "animate-spin" : ""} aria-hidden="true" />
            Retry loading doctor
          </Button>
        </div>
      ) : null}

      {loading && !doctor ? (
        <div className="flex items-center gap-3 rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground shadow-sm">
          <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
          <p>Loading doctor profile...</p>
        </div>
      ) : null}

      {doctor ? (
        <>
          <section className="rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-sm">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xl font-semibold tracking-tight">
                    License {doctor.licenseNumber} ({doctor.licenseCountry})
                  </h2>
                  <span
                    className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${doctor.isActive ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : "bg-muted text-muted-foreground"}`}
                  >
                    {doctor.isActive ? "Active profile" : "Inactive profile"}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground">Doctor profile ID: {doctor.id}</p>
                <p className="break-all font-mono text-xs text-muted-foreground">Better Auth user ID: {doctor.userId}</p>
                <div className="pt-1">
                  <CopyButton value={doctor.userId} />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href={`/admin/doctors/${doctor.id}/availability`}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-sm font-medium text-foreground hover:bg-muted"
                >
                  <Clock className="size-4" aria-hidden="true" />
                  Manage availability
                </Link>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setReloadNonce((current) => current + 1)}
                  disabled={loading}
                >
                  <RefreshCw data-icon="inline-start" className={loading ? "animate-spin" : ""} aria-hidden="true" />
                  Refresh
                </Button>
              </div>
            </div>

            <dl className="mt-5 grid gap-4 border-t border-border pt-5 text-sm sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <dt className="text-muted-foreground">Consultation fee</dt>
                <dd className="mt-1 font-medium text-foreground">
                  {formatConsultationFee(doctor.consultationFee.minor, doctor.consultationFee.currency)}
                </dd>
                <dd className="text-xs text-muted-foreground">{doctor.consultationFee.minor} minor units</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Slot duration</dt>
                <dd className="mt-1 font-medium text-foreground">{doctor.slotDurationMinutes} minutes</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Experience</dt>
                <dd className="mt-1 font-medium text-foreground">
                  {doctor.yearsOfExperience === null ? "Not specified" : `${doctor.yearsOfExperience} years`}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Created / Updated</dt>
                <dd className="mt-1 text-xs text-foreground">{new Date(doctor.createdAt).toLocaleString()}</dd>
                <dd className="text-xs text-muted-foreground">{new Date(doctor.updatedAt).toLocaleString()}</dd>
              </div>
            </dl>

            {doctor.bio ? (
              <div className="mt-5 border-t border-border pt-5">
                <p className="text-sm font-medium text-foreground">Bio</p>
                <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{doctor.bio}</p>
              </div>
            ) : null}

            {doctor.qualifications.length > 0 ? (
              <div className="mt-5 border-t border-border pt-5">
                <p className="text-sm font-medium text-foreground">Qualifications</p>
                <ul className="mt-2 space-y-2 text-sm text-muted-foreground">
                  {doctor.qualifications.map((qualification, index) => (
                    <li key={`${qualification.degree}-${index}`}>
                      <span className="text-foreground">{qualification.degree}</span> · {qualification.institution} ({qualification.year})
                      {qualification.documentUrl ? (
                        <>
                          {" · "}
                          <a
                            href={qualification.documentUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-primary hover:underline"
                          >
                            Credential document
                          </a>
                        </>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div className="mt-5 space-y-2 border-t border-border pt-5">
              <p className="text-sm font-medium text-foreground">Clinic assignments ({doctor.clinicAssignments.length})</p>
              <DoctorAssignmentsSummary assignments={doctor.clinicAssignments} lookup={catalog.lookup} />
            </div>
          </section>

          <section className="rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-sm">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h3 className="text-lg font-semibold tracking-tight">Edit professional information and assignments</h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  Only changed fields are sent. Saving clinic assignments replaces the entire assignment list.
                </p>
              </div>
            </div>

            {form && initialForm ? (
              <DoctorEditForm
                form={form}
                initialForm={initialForm}
                hasChanges={hasChanges}
                fieldErrors={fieldErrors}
                feedback={saveFeedback}
                saving={saving}
                catalog={catalog}
                onFormChange={(next) => {
                  setForm(next);
                  setFieldErrors({});
                  setSaveFeedback(null);
                }}
                onDiscard={() => {
                  setForm(initialForm);
                  setFieldErrors({});
                  setSaveFeedback(null);
                }}
                onSubmit={async () => {
                  setSaveFeedback(null);
                  const errors = validateDoctorForm(form, { mode: "edit", catalog: catalog.lookup });
                  if (Object.keys(errors).length > 0) {
                    setFieldErrors(errors);
                    setSaveFeedback({ kind: "error", message: "Please fix the highlighted fields before saving." });
                    return;
                  }
                  const patch = buildDoctorPatchPayload(form, initialForm);
                  if (Object.keys(patch).length === 0) {
                    setSaveFeedback({ kind: "success", message: "No changes to save." });
                    return;
                  }
                  setSaving(true);
                  try {
                    const result = await patchDoctor(doctorId, patch);
                    setDoctor(result.doctor);
                    const nextForm = toDoctorFormState(result.doctor);
                    setInitialForm(nextForm);
                    setForm(nextForm);
                    setFieldErrors({});
                    setSaveFeedback({ kind: "success", message: "Doctor profile updated successfully." });
                  } catch (error) {
                    setSaveFeedback({
                      kind: "error",
                      error,
                      status: error instanceof ApiError ? error.status : 0,
                    });
                  } finally {
                    setSaving(false);
                  }
                }}
              />
            ) : null}
          </section>

          <section className="rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-sm">
            <h3 className="text-lg font-semibold tracking-tight">Profile status</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Deactivation does <strong>not</strong> change the Better Auth role. Future doctor-only access checks require
              both the canonical doctor role and an active doctor profile.
            </p>

            {statusFeedback ? (
              statusFeedback.error !== undefined ? (
                <div className="mt-4">
                  <ErrorGuidanceBanner error={statusFeedback.error} status={statusFeedback.status} />
                </div>
              ) : (
                <div className="mt-4">
                  <Banner type="success" message={statusFeedback.message ?? "Status updated."} />
                </div>
              )
            ) : null}

            {confirmStatus ? (
              <div className="mt-4 space-y-3 rounded-xl border border-amber-500/40 bg-amber-500/5 p-4">
                <p className="text-sm font-medium text-foreground">
                  {confirmStatus === "deactivate" ? "Deactivate this doctor profile?" : "Reactivate this doctor profile?"}
                </p>
                <p className="text-sm text-muted-foreground">
                  {confirmStatus === "deactivate"
                    ? "The profile will be marked inactive and unavailable for new doctor-only actions. The Better Auth role remains doctor; no role editing is performed."
                    : "The profile will be marked active again. Your Better Auth role is unchanged by this action."}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant={confirmStatus === "deactivate" ? "destructive" : "default"}
                    disabled={statusChanging}
                    onClick={async () => {
                      const nextActive = confirmStatus === "reactivate";
                      setStatusChanging(true);
                      setStatusFeedback(null);
                      try {
                        const result = await patchDoctor(doctorId, { isActive: nextActive });
                        setDoctor(result.doctor);
                        setConfirmStatus(null);
                        setStatusFeedback({
                          kind: "success",
                          message: nextActive ? "Doctor profile reactivated." : "Doctor profile deactivated. The Better Auth role was not changed.",
                        });
                      } catch (error) {
                        setStatusFeedback({
                          kind: "error",
                          error,
                          status: error instanceof ApiError ? error.status : 0,
                        });
                      } finally {
                        setStatusChanging(false);
                      }
                    }}
                  >
                    {statusChanging ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : null}
                    {confirmStatus === "deactivate" ? "Confirm deactivation" : "Confirm reactivation"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={statusChanging}
                    onClick={() => setConfirmStatus(null)}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
              <div className="mt-4">
                <Button
                  type="button"
                  variant={doctor.isActive ? "destructive" : "default"}
                  onClick={() => {
                    setStatusFeedback(null);
                    setConfirmStatus(doctor.isActive ? "deactivate" : "reactivate");
                  }}
                >
                  {doctor.isActive ? "Deactivate doctor" : "Reactivate doctor"}
                </Button>
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-sm">
            <h3 className="text-lg font-semibold tracking-tight">Onboarding role promotion</h3>
            <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
              Use this explicit recovery action only for an incomplete onboarding where the linked Better Auth user still
              has the patient role. If the role is already doctor, the server reports no change; if the role cannot be
              promoted or the outcome is ambiguous, no automatic retry is performed.
            </p>

            {promotionFeedback ? (
              promotionFeedback.error !== undefined ? (
                <div className="mt-4 space-y-2">
                  <ErrorGuidanceBanner error={promotionFeedback.error} status={promotionFeedback.status} />
                  {promotionFeedback.status === 503 || !promotionFeedback.status ? (
                    <Banner
                      type="warning"
                      message="Promotion was not automatically retried. Verify the account state before manually retrying."
                    />
                  ) : null}
                </div>
              ) : (
                <div className="mt-4">
                  <Banner type="success" message={promotionFeedback.message ?? "Promotion state confirmed."} />
                </div>
              )
            ) : null}

            <div className="mt-4">
              <Button
                type="button"
                variant="outline"
                disabled={promoting}
                onClick={async () => {
                  setPromoting(true);
                  setPromotionFeedback(null);
                  try {
                    const result = await retryDoctorPromotion(doctorId);
                    setDoctor(result.doctor);
                    setPromotionFeedback({
                      kind: "success",
                      message: result.promoted
                        ? "Role promotion completed and confirmed."
                        : "Already promoted to doctor; no change was needed.",
                    });
                  } catch (error) {
                    setPromotionFeedback({
                      kind: "error",
                      error,
                      status: error instanceof ApiError ? error.status : 0,
                    });
                  } finally {
                    setPromoting(false);
                  }
                }}
              >
                {promoting ? <LoaderCircle data-icon="inline-start" className="animate-spin" aria-hidden="true" /> : null}
                Retry role promotion
              </Button>
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}

function DoctorEditForm({
  form,
  initialForm,
  hasChanges,
  fieldErrors,
  feedback,
  saving,
  catalog,
  onFormChange,
  onDiscard,
  onSubmit,
}: {
  form: DoctorFormState;
  initialForm: DoctorFormState;
  hasChanges: boolean;
  fieldErrors: DoctorFormErrors;
  feedback: ActionFeedback | null;
  saving: boolean;
  catalog: ReturnType<typeof useAdminCatalog>;
  onFormChange: (next: DoctorFormState) => void;
  onDiscard: () => void;
  onSubmit: () => Promise<void>;
}) {
  return (
    <form
      className="mt-5 space-y-6 border-t border-border pt-5"
      onSubmit={(event) => {
        event.preventDefault();
        void onSubmit();
      }}
      noValidate
    >
      {feedback?.kind === "error" && feedback.message ? <Banner type="error" message={feedback.message} /> : null}
      {feedback?.kind === "error" && feedback.error !== undefined ? (
        <ErrorGuidanceBanner error={feedback.error} status={feedback.status} />
      ) : null}
      {feedback?.kind === "success" ? <Banner type="success" message={feedback.message ?? "Saved."} /> : null}

      {catalog.error ? (
        <div className="space-y-2">
          <Banner
            type="warning"
            message={`${catalog.error} Assignment names may be incomplete; saved references are validated by the server.`}
          />
          <Button type="button" variant="outline" size="sm" onClick={catalog.reload} disabled={catalog.loading}>
            <RefreshCw data-icon="inline-start" className={catalog.loading ? "animate-spin" : ""} aria-hidden="true" />
            Reload catalog
          </Button>
        </div>
      ) : null}

      <Field label="Linked Better Auth user ID" htmlFor="edit-targetUserId" hint="Read-only. The user ID and role cannot be edited here.">
        <input id="edit-targetUserId" className={inputClass} value={initialForm.targetUserId} readOnly disabled />
      </Field>

      <DoctorProfessionalFields form={form} onChange={onFormChange} errors={fieldErrors} disabled={saving} idPrefix="edit" />

      <ClinicAssignmentsEditor
        assignments={form.clinicAssignments}
        onChange={(next) => onFormChange({ ...form, clinicAssignments: next })}
        clinics={catalog.clinics}
        departmentsByClinic={catalog.departmentsByClinic}
        errors={fieldErrors}
        disabled={saving}
        idPrefix="edit"
      />

      <Banner
        type="info"
        message="Clearing Bio or Years of experience sends an explicit null to remove the stored value. Qualifications and clinic assignments are replaced in full when changed."
      />

      <div className="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-muted-foreground">Form data is preserved if saving fails.</p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button type="button" variant="outline" onClick={onDiscard} disabled={saving || !hasChanges}>
            Discard changes
          </Button>
          <Button type="submit" disabled={saving || !hasChanges}>
            {saving ? <LoaderCircle data-icon="inline-start" className="animate-spin" aria-hidden="true" /> : null}
            Save changes
          </Button>
        </div>
      </div>
    </form>
  );
}
