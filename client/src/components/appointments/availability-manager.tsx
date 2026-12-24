"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  LoaderCircle,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Banner, Field, inputClass, textareaClass } from "@/components/admin/admin-feedback";
import { useAppointmentCatalog } from "@/components/appointments/use-appointment-catalog";
import {
  ApiError,
  createDoctorAvailabilityRule,
  createOwnAvailabilityRule,
  deleteAvailabilityRule,
  listDoctorAvailabilityRules,
  listOwnAvailabilityRules,
  patchAvailabilityRule,
  type AvailabilityPatch,
  type AvailabilityRule,
  type Pagination,
} from "@/lib/appointment-api";
import {
  buildAvailabilityCreatePayload,
  buildAvailabilityPatchPayload,
  DAY_NAMES,
  EMPTY_AVAILABILITY_FORM,
  formatInTimeZone,
  getAppointmentErrorGuidance,
  toAvailabilityFormState,
  validateAvailabilityForm,
  type AvailabilityFormState,
  type FormErrors,
} from "@/lib/appointment-form";
import { authClient } from "@/lib/auth-client";
import { getSessionRole } from "@/lib/session";

const PAGE_LIMIT = 10;

type DeleteConfirm = { ruleId: string; label: string } | null;

function describeRule(rule: AvailabilityRule): string {
  if (rule.ruleType === "recurring") {
    return `${DAY_NAMES[rule.dayOfWeek ?? 0]} · ${rule.startTime ?? "--:--"}–${rule.endTime ?? "--:--"} · ${rule.slotDurationMinutes ?? "?"} min slots`;
  }
  const label =
    rule.exceptionType === "leave"
      ? "Full-day leave"
      : rule.exceptionType === "blocked_slots"
        ? "Blocked slots"
        : "Additional slots";
  const time = rule.startTime && rule.endTime ? ` · ${rule.startTime}–${rule.endTime}` : "";
  const duration = rule.slotDurationMinutes ? ` · ${rule.slotDurationMinutes} min slots` : "";
  return `${label} · ${rule.date ?? "unknown date"}${time}${duration}`;
}

export function AvailabilityManager({ doctorId }: { doctorId?: string }) {
  const { data: session, isPending: sessionPending } = authClient.useSession();
  const role = getSessionRole(session);
  const isAuthenticated = !!session?.user;
  const canManage = doctorId ? role === "admin" : role === "doctor";
  const catalog = useAppointmentCatalog(canManage, doctorId !== undefined);

  const [rules, setRules] = useState<AvailabilityRule[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [page, setPage] = useState(1);
  const [includeInactive, setIncludeInactive] = useState(true);
  const [clinicFilter, setClinicFilter] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<AvailabilityRule | null>(null);
  const [form, setForm] = useState<AvailabilityFormState>(EMPTY_AVAILABILITY_FORM);
  const [errors, setErrors] = useState<FormErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<DeleteConfirm>(null);
  const [deleting, setDeleting] = useState(false);

  const loadRules = useCallback(
    async (targetPage: number, showInactive: boolean, clinicId: string) => {
      setLoading(true);
      setLoadError(null);
      try {
        const params = {
          page: targetPage,
          limit: PAGE_LIMIT,
          includeInactive: showInactive,
          ...(clinicId ? { clinicId } : {}),
        };
        const result = doctorId
          ? await listDoctorAvailabilityRules(doctorId, params)
          : await listOwnAvailabilityRules(params);
        setRules(result.rules);
        setPagination(result.pagination);
      } catch (error) {
        setLoadError(
          error instanceof ApiError
            ? getAppointmentErrorGuidance(error.status, error.message)
            : "Availability rules could not be loaded. Please try again.",
        );
      } finally {
        setLoading(false);
      }
    },
    [doctorId],
  );

  useEffect(() => {
    if (sessionPending || !canManage) return;
    const timer = window.setTimeout(() => {
      void loadRules(page, includeInactive, clinicFilter);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [sessionPending, canManage, page, includeInactive, clinicFilter, loadRules, reloadNonce]);

  function refresh() {
    setActionError(null);
    setReloadNonce((current) => current + 1);
  }

  function openCreate() {
    setEditingRule(null);
    setForm({ ...EMPTY_AVAILABILITY_FORM, clinicId: catalog.clinics[0]?.id ?? "" });
    setErrors({});
    setFormError(null);
    setSuccessMessage(null);
    setEditorOpen(true);
  }

  function openEdit(rule: AvailabilityRule) {
    setEditingRule(rule);
    setForm(toAvailabilityFormState(rule));
    setErrors({});
    setFormError(null);
    setSuccessMessage(null);
    setEditorOpen(true);
  }

  function closeEditor() {
    setEditorOpen(false);
    setEditingRule(null);
    setErrors({});
    setFormError(null);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const validation = validateAvailabilityForm(form);
    setErrors(validation);
    if (Object.keys(validation).length > 0) return;

    setSaving(true);
    try {
      if (editingRule) {
        const patch: AvailabilityPatch = buildAvailabilityPatchPayload(
          form,
          toAvailabilityFormState(editingRule),
          true,
        );
        if (Object.keys(patch).length === 0) {
          setFormError("No fields were changed.");
          return;
        }
        await patchAvailabilityRule(editingRule.id, patch);
        setSuccessMessage("Availability rule updated.");
      } else {
        const payload = buildAvailabilityCreatePayload(form);
        if (doctorId) await createDoctorAvailabilityRule(doctorId, payload);
        else await createOwnAvailabilityRule(payload);
        setSuccessMessage("Availability rule created.");
      }
      closeEditor();
      setPage(1);
      refresh();
    } catch (error) {
      setFormError(
        error instanceof ApiError
          ? getAppointmentErrorGuidance(error.status, error.message)
          : "The rule could not be saved. Please try again.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(rule: AvailabilityRule) {
    setActionError(null);
    setSuccessMessage(null);
    try {
      await patchAvailabilityRule(rule.id, { isActive: !rule.isActive });
      setSuccessMessage(rule.isActive ? "Rule deactivated." : "Rule activated.");
      refresh();
    } catch (error) {
      setActionError(
        error instanceof ApiError
          ? getAppointmentErrorGuidance(error.status, error.message)
          : "Rule status could not be updated.",
      );
    }
  }

  async function handleDelete(ruleId: string) {
    setActionError(null);
    setDeleting(true);
    try {
      await deleteAvailabilityRule(ruleId);
      setDeleteConfirm(null);
      setSuccessMessage("Availability rule deleted.");
      refresh();
    } catch (error) {
      setActionError(
        error instanceof ApiError
          ? getAppointmentErrorGuidance(error.status, error.message)
          : "The rule could not be deleted.",
      );
    } finally {
      setDeleting(false);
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
        <h2 className="mt-2 text-xl font-semibold">Sign in to manage availability</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          A signed-in doctor or admin account is required.
        </p>
      </div>
    );
  }
  if (!canManage) {
    return <Banner type="error" message="Doctor or administrator access is required to manage availability." />;
  }

  const isException = form.ruleType === "exception";
  const usesTimes =
    !isException || form.exceptionType === "blocked_slots" || form.exceptionType === "additional_slots";
  const usesDuration = !isException || form.exceptionType === "additional_slots";

  return (
    <div className="space-y-6">
      {successMessage ? <Banner type="success" message={successMessage} /> : null}
      {actionError ? <Banner type="error" message={actionError} /> : null}
      {catalog.error ? <Banner type="warning" message={catalog.error} /> : null}
      {loadError ? <Banner type="error" message={loadError} /> : null}

      <section className="rounded-2xl border border-border bg-card text-card-foreground shadow-sm">
        <div className="flex flex-col gap-4 border-b border-border px-6 py-5 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-sm font-medium text-muted-foreground">Schedule rules</p>
            <h2 className="mt-1 text-xl font-semibold tracking-tight">Availability</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Set recurring clinic hours and date exceptions (leave, blocked, or additional slots).
              Times follow each clinic&apos;s timezone.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={refresh}
              disabled={loading}
            >
              <RefreshCw data-icon="inline-start" className={loading ? "animate-spin" : ""} aria-hidden="true" />
              Refresh
            </Button>
            <Button type="button" onClick={openCreate} disabled={catalog.loading}>
              <Plus data-icon="inline-start" aria-hidden="true" />
              Add rule
            </Button>
          </div>
        </div>

        <div className="flex flex-col gap-3 border-b border-border px-6 py-4 sm:flex-row sm:items-end">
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
            Include inactive rules
          </label>
          <Field label="Clinic filter" htmlFor="availability-clinic-filter" className="sm:max-w-xs sm:flex-1">
            <select
              id="availability-clinic-filter"
              className={inputClass}
              value={clinicFilter}
              onChange={(event) => {
                setPage(1);
                setClinicFilter(event.target.value);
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
        </div>

        <div className="px-6 py-5">
          {loading && rules.length === 0 ? (
            <div className="flex items-center gap-3 text-sm text-muted-foreground">
              <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
              Loading availability rules...
            </div>
          ) : rules.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
              {loadError
                ? "Availability rules could not be loaded. Use Refresh to try again."
                : "No availability rules match the selected filters. Add a recurring schedule to start accepting bookings."}
            </div>
          ) : (
            <div className="space-y-3">
              {rules.map((rule) => {
                const clinic = catalog.clinicById.get(rule.clinicId);
                const validRange =
                  rule.validFrom || rule.validUntil
                    ? ` · ${rule.validFrom ? formatInTimeZone(rule.validFrom, rule.timezone) : "open"} → ${
                        rule.validUntil ? formatInTimeZone(rule.validUntil, rule.timezone) : "open"
                      }`
                    : "";
                return (
                  <article
                    key={rule.id}
                    className="flex flex-col gap-3 rounded-xl border border-border px-4 py-4 sm:flex-row sm:items-start sm:justify-between"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground">
                          <CalendarClock className="size-4 text-muted-foreground" aria-hidden="true" />
                          {rule.ruleType === "recurring" ? "Recurring schedule" : "Date exception"}
                        </span>
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${rule.isActive ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : "bg-muted text-muted-foreground"}`}
                        >
                          {rule.isActive ? "Active" : "Inactive"}
                        </span>
                      </div>
                      <p className="text-sm text-foreground">{describeRule(rule)}</p>
                      <p className="text-xs text-muted-foreground">
                        {clinic?.name ?? rule.clinicId} · {rule.timezone}
                        {validRange}
                      </p>
                      {rule.reason ? (
                        <p className="text-xs text-muted-foreground">Reason: {rule.reason}</p>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button type="button" variant="outline" size="sm" onClick={() => openEdit(rule)}>
                        <Pencil data-icon="inline-start" aria-hidden="true" />
                        Edit
                      </Button>
                      <Button type="button" variant="outline" size="sm" onClick={() => void handleToggleActive(rule)}>
                        {rule.isActive ? "Deactivate" : "Activate"}
                      </Button>
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        onClick={() =>
                          setDeleteConfirm({ ruleId: rule.id, label: describeRule(rule) })
                        }
                      >
                        <Trash2 data-icon="inline-start" aria-hidden="true" />
                        Delete
                      </Button>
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

      {editorOpen ? (
        <section className="rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-sm">
          <div className="mb-5">
            <h3 className="text-lg font-semibold tracking-tight">
              {editingRule ? "Edit availability rule" : "Add availability rule"}
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Recurring rules define weekly hours; exceptions override a single local date.
            </p>
          </div>
          {formError ? <div className="mb-4"><Banner type="error" message={formError} /></div> : null}
          <form className="space-y-4" onSubmit={(event) => void handleSubmit(event)} noValidate>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Rule type" htmlFor="rule-type">
                <select
                  id="rule-type"
                  className={inputClass}
                  value={form.ruleType}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      ruleType: event.target.value as AvailabilityFormState["ruleType"],
                      exceptionType: event.target.value === "exception" ? "leave" : "",
                    }))
                  }
                >
                  <option value="recurring">Recurring weekly schedule</option>
                  <option value="exception">Date exception</option>
                </select>
              </Field>
              <Field label="Clinic" htmlFor="rule-clinic" error={errors.clinicId}>
                <select
                  id="rule-clinic"
                  className={inputClass}
                  value={form.clinicId}
                  onChange={(event) => setForm((current) => ({ ...current, clinicId: event.target.value }))}
                >
                  <option value="">Select clinic</option>
                  {catalog.clinics
                    .filter((clinic) => clinic.isActive || clinic.id === form.clinicId)
                    .map((clinic) => (
                      <option key={clinic.id} value={clinic.id}>
                        {clinic.name}{clinic.isActive ? "" : " (inactive)"}
                      </option>
                    ))}
                </select>
              </Field>
              {isException ? (
                <Field label="Local date" htmlFor="rule-date" error={errors.date}>
                  <input
                    id="rule-date"
                    type="date"
                    className={inputClass}
                    value={form.date}
                    onChange={(event) => setForm((current) => ({ ...current, date: event.target.value }))}
                  />
                </Field>
              ) : (
                <Field label="Day of week" htmlFor="rule-day" error={errors.dayOfWeek}>
                  <select
                    id="rule-day"
                    className={inputClass}
                    value={form.dayOfWeek}
                    onChange={(event) => setForm((current) => ({ ...current, dayOfWeek: event.target.value }))}
                  >
                    {DAY_NAMES.map((name, index) => (
                      <option key={name} value={String(index)}>
                        {name}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
            </div>

            {isException ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Exception type" htmlFor="rule-exception-type" error={errors.exceptionType}>
                  <select
                    id="rule-exception-type"
                    className={inputClass}
                    value={form.exceptionType}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        exceptionType: event.target.value as AvailabilityFormState["exceptionType"],
                      }))
                    }
                  >
                    <option value="leave">Leave (suppress all slots)</option>
                    <option value="blocked_slots">Blocked slots (remove overlapping)</option>
                    <option value="additional_slots">Additional slots (add/override)</option>
                  </select>
                </Field>
              </div>
            ) : null}

            {usesTimes ? (
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Start time (clinic local)" htmlFor="rule-start" error={errors.startTime}>
                  <input
                    id="rule-start"
                    type="time"
                    className={inputClass}
                    value={form.startTime}
                    onChange={(event) => setForm((current) => ({ ...current, startTime: event.target.value }))}
                  />
                </Field>
                <Field label="End time (clinic local)" htmlFor="rule-end" error={errors.endTime}>
                  <input
                    id="rule-end"
                    type="time"
                    className={inputClass}
                    value={form.endTime}
                    onChange={(event) => setForm((current) => ({ ...current, endTime: event.target.value }))}
                  />
                </Field>
                {usesDuration ? (
                  <Field
                    label="Slot duration (minutes)"
                    htmlFor="rule-duration"
                    error={errors.slotDurationMinutes}
                  >
                    <input
                      id="rule-duration"
                      type="number"
                      min={1}
                      max={480}
                      className={inputClass}
                      value={form.slotDurationMinutes}
                      onChange={(event) =>
                        setForm((current) => ({ ...current, slotDurationMinutes: event.target.value }))
                      }
                    />
                  </Field>
                ) : null}
              </div>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Valid from (optional)"
                htmlFor="rule-valid-from"
                hint="In your browser's local time; stored as an ISO instant."
                error={errors.validFrom}
              >
                <input
                  id="rule-valid-from"
                  type="datetime-local"
                  className={inputClass}
                  value={form.validFrom}
                  onChange={(event) => setForm((current) => ({ ...current, validFrom: event.target.value }))}
                />
              </Field>
              <Field label="Valid until (optional)" htmlFor="rule-valid-until" error={errors.validUntil}>
                <input
                  id="rule-valid-until"
                  type="datetime-local"
                  className={inputClass}
                  value={form.validUntil}
                  onChange={(event) => setForm((current) => ({ ...current, validUntil: event.target.value }))}
                />
              </Field>
            </div>

            {isException ? (
              <Field label="Reason (optional)" htmlFor="rule-reason" error={errors.reason}>
                <textarea
                  id="rule-reason"
                  className={textareaClass}
                  maxLength={500}
                  value={form.reason}
                  onChange={(event) => setForm((current) => ({ ...current, reason: event.target.value }))}
                />
              </Field>
            ) : null}

            {editingRule ? (
              <label className="inline-flex items-center gap-2 text-sm text-foreground">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(event) => setForm((current) => ({ ...current, isActive: event.target.checked }))}
                  className="size-4 rounded border-input"
                />
                Rule is active
              </label>
            ) : null}

            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={saving}>
                {saving ? "Saving..." : editingRule ? "Save changes" : "Create rule"}
              </Button>
              <Button type="button" variant="outline" onClick={closeEditor} disabled={saving}>
                Cancel
              </Button>
            </div>
          </form>
        </section>
      ) : null}

      {deleteConfirm ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-rule-title"
          className="rounded-2xl border border-destructive/30 bg-card p-6 text-card-foreground shadow-sm"
        >
          <h3 id="delete-rule-title" className="text-lg font-semibold">
            Delete this availability rule?
          </h3>
          <p className="mt-2 text-sm text-muted-foreground">
            {deleteConfirm.label}. Existing appointments are unaffected, but future slots will no
            longer be generated from this rule.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button
              type="button"
              variant="destructive"
              disabled={deleting}
              onClick={() => void handleDelete(deleteConfirm.ruleId)}
            >
              {deleting ? "Deleting..." : "Delete rule"}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={deleting}
              onClick={() => setDeleteConfirm(null)}
            >
              Keep rule
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
