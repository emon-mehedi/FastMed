"use client";

import { useState } from "react";
import { LoaderCircle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Banner, ErrorGuidanceBanner, Field, inputClass } from "@/components/admin/admin-feedback";
import { ClinicAssignmentsEditor } from "@/components/admin/clinic-assignments-editor";
import { DoctorProfessionalFields } from "@/components/admin/doctor-professional-fields";
import { ApiError, createDoctor, type Doctor } from "@/lib/admin-api";
import {
  buildDoctorCreatePayload,
  EMPTY_DOCTOR_FORM,
  getDoctorApiErrorGuidance,
  validateDoctorForm,
  type AssignmentCatalogLookup,
  type CatalogEntry,
  type DoctorFormErrors,
  type DoctorFormState,
} from "@/lib/doctor-form";

type Props = {
  catalog: AssignmentCatalogLookup;
  clinics: CatalogEntry[];
  departmentsByClinic: Map<string, CatalogEntry[]>;
  catalogLoading: boolean;
  catalogError: string | null;
  onReloadCatalog: () => void;
  onCreated: (doctor: Doctor, promoted: boolean) => void;
  onCancel: () => void;
};

export function DoctorOnboardingForm({
  catalog,
  clinics,
  departmentsByClinic,
  catalogLoading,
  catalogError,
  onReloadCatalog,
  onCreated,
  onCancel,
}: Props) {
  const [form, setForm] = useState<DoctorFormState>(EMPTY_DOCTOR_FORM);
  const [fieldErrors, setFieldErrors] = useState<DoctorFormErrors>({});
  const [submitError, setSubmitError] = useState<unknown>(null);
  const [submitStatus, setSubmitStatus] = useState<number | undefined>(undefined);
  const [submitting, setSubmitting] = useState(false);

  function updateForm(next: DoctorFormState) {
    setForm(next);
    setFieldErrors({});
    setSubmitError(null);
    setSubmitStatus(undefined);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError(null);
    setSubmitStatus(undefined);

    const errors = validateDoctorForm(form, { mode: "create", catalog });
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setSubmitError("Please fix the highlighted fields before onboarding.");
      return;
    }

    setSubmitting(true);
    try {
      const payload = buildDoctorCreatePayload(form);
      const result = await createDoctor(payload);
      onCreated(result.doctor, result.promoted);
    } catch (error) {
      // Preserve form data. Never automatically retry ambiguous onboarding responses.
      setSubmitError(error);
      setSubmitStatus(error instanceof ApiError ? error.status : 0);
    } finally {
      setSubmitting(false);
    }
  }

  const ambiguous =
    typeof submitError === "object" &&
    submitError !== null &&
    getDoctorApiErrorGuidance(submitStatus ?? 0, "").ambiguous;

  return (
    <form
      className="rounded-2xl border border-border bg-card text-card-foreground shadow-sm"
      onSubmit={(event) => void handleSubmit(event)}
      noValidate
    >
      <div className="border-b border-border px-6 py-5">
        <p className="text-sm font-medium text-muted-foreground">Provider onboarding</p>
        <h2 className="mt-1 text-xl font-semibold tracking-tight">Onboard existing user as doctor</h2>
        <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
          Enter the existing Better Auth user ID manually. Onboarding creates the doctor profile and promotes the user role
          only after the profile exists. Roles are never accepted from this form.
        </p>
      </div>

      <div className="space-y-6 px-6 py-6">
        {catalogError ? (
          <Banner
            type="warning"
            message={`${catalogError} Reload the catalog before assigning clinics and departments.`}
          />
        ) : null}
        {catalogError ? (
          <Button type="button" variant="outline" size="sm" onClick={onReloadCatalog} disabled={catalogLoading}>
            <RefreshCw data-icon="inline-start" className={catalogLoading ? "animate-spin" : ""} aria-hidden="true" />
            Reload catalog
          </Button>
        ) : null}

        {typeof submitError === "string" ? <Banner type="error" message={submitError} /> : null}
        {submitError && typeof submitError !== "string" ? (
          <ErrorGuidanceBanner error={submitError} status={submitStatus} />
        ) : null}
        {ambiguous ? (
          <Banner
            type="warning"
            message="Submission was not automatically retried. If a 503 or connection error occurred, check the doctor list first, then use Retry role promotion on the doctor's detail page if the profile exists."
          />
        ) : null}

        <Field
          label="Existing Better Auth user ID"
          htmlFor="onboard-targetUserId"
          error={fieldErrors.targetUserId}
          hint="Manual entry only; no user directory or search is available. The target account must currently have the patient role."
        >
          <input
            id="onboard-targetUserId"
            className={inputClass}
            value={form.targetUserId}
            onChange={(event) => updateForm({ ...form, targetUserId: event.target.value })}
            maxLength={256}
            disabled={submitting}
            required
          />
        </Field>

        <DoctorProfessionalFields
          form={form}
          onChange={updateForm}
          errors={fieldErrors}
          disabled={submitting}
          idPrefix="onboard"
        />

        <ClinicAssignmentsEditor
          assignments={form.clinicAssignments}
          onChange={(next) => updateForm({ ...form, clinicAssignments: next })}
          clinics={clinics}
          departmentsByClinic={departmentsByClinic}
          errors={fieldErrors}
          disabled={submitting}
          idPrefix="onboard"
        />

        <label className="inline-flex items-center gap-2 text-sm font-medium text-foreground">
          <input
            type="checkbox"
            className="size-4 rounded border-input"
            checked={form.isActive}
            onChange={(event) => updateForm({ ...form, isActive: event.target.checked })}
            disabled={submitting}
          />
          Doctor profile is active
        </label>

        <Banner
          type="info"
          message="If onboarding returns 503 or the connection drops, the outcome may be ambiguous. Do not resubmit blindly; check the doctor list and use the explicit Retry role promotion action on the detail page if needed."
        />
      </div>

      <div className="flex flex-col gap-3 border-t border-border px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-muted-foreground">Form data is preserved if the request fails.</p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button type="button" variant="outline" onClick={onCancel} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" disabled={submitting}>
            {submitting ? (
              <>
                <LoaderCircle data-icon="inline-start" className="animate-spin" aria-hidden="true" />Onboarding...
              </>
            ) : (
              "Onboard doctor"
            )}
          </Button>
        </div>
      </div>
    </form>
  );
}
