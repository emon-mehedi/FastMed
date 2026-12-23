"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, ArrowLeft, CheckCircle2, ChevronLeft, ChevronRight, LoaderCircle, Pencil, Plus, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import {
  ApiError,
  createDepartment,
  getClinic,
  listDepartments,
  patchDepartment,
  type Clinic,
  type Department,
  type DepartmentInput,
  type DepartmentPatch,
  type Pagination,
} from "@/lib/admin-api";

type DepartmentFormState = {
  name: string;
  description: string;
  isActive: boolean;
};

type FieldErrors = Partial<Record<keyof DepartmentFormState, string>>;

const EMPTY_FORM: DepartmentFormState = { name: "", description: "", isActive: true };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
function getSessionRole(session: unknown): string | null {
  if (!isRecord(session)) return null;
  const user = session.user;
  if (!isRecord(user)) return null;
  return typeof user.role === "string" ? user.role : null;
}
function normalize(value: string) { return value.trim(); }
function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.message.trim()) return error.message;
  return "Something went wrong. Please try again.";
}

function Banner({ type, message }: { type: "success" | "error"; message: string }) {
  const Icon = type === "success" ? CheckCircle2 : AlertCircle;
  return (
    <div role={type === "error" ? "alert" : "status"} aria-live="polite"
      className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-sm ${type === "success" ? "border-emerald-500/30 bg-emerald-500/5 text-foreground" : "border-destructive/30 bg-destructive/5 text-foreground"}`}>
      <Icon className={`mt-0.5 size-4 shrink-0 ${type === "success" ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"}`} aria-hidden="true" />
      <p>{message}</p>
    </div>
  );
}

const inputClass = "h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none ring-ring/50 transition-shadow placeholder:text-muted-foreground/70 focus-visible:ring-3 disabled:cursor-not-allowed disabled:opacity-60";
const textareaClass = "min-h-24 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground outline-none ring-ring/50 transition-shadow placeholder:text-muted-foreground/70 focus-visible:ring-3 disabled:cursor-not-allowed disabled:opacity-60";

function Field({ label, htmlFor, error, hint, children }: { label: string; htmlFor: string; error?: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-sm font-medium text-foreground">{label}</label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}

function toForm(department: Department): DepartmentFormState {
  return { name: department.name, description: department.description ?? "", isActive: department.isActive };
}

function validate(form: DepartmentFormState): FieldErrors {
  const errors: FieldErrors = {};
  const name = normalize(form.name);
  if (!name) errors.name = "Department name is required.";
  else if (name.length > 120) errors.name = "Department name must be 120 characters or fewer.";
  const description = normalize(form.description);
  if (description.length > 1000) errors.description = "Description must be 1000 characters or fewer.";
  return errors;
}

function toPayload(form: DepartmentFormState): DepartmentInput {
  const description = normalize(form.description);
  return {
    name: normalize(form.name),
    ...(description ? { description } : {}),
    isActive: form.isActive,
  };
}

function toPatch(form: DepartmentFormState, initial: DepartmentFormState): DepartmentPatch {
  const patch: DepartmentPatch = {};
  if (normalize(form.name) !== normalize(initial.name)) patch.name = normalize(form.name);
  if (normalize(form.description) !== normalize(initial.description)) patch.description = normalize(form.description) || null;
  if (form.isActive !== initial.isActive) patch.isActive = form.isActive;
  return patch;
}

export function DepartmentsManager({ clinicId }: { clinicId: string }) {
  const { data: session, isPending: sessionPending } = authClient.useSession();
  const role = getSessionRole(session);
  const isAdmin = role === "admin";
  const isAuthenticated = !!session?.user;

  const [clinic, setClinic] = useState<Clinic | null>(null);
  const [clinicError, setClinicError] = useState<string | null>(null);
  const [loadingClinic, setLoadingClinic] = useState(false);

  const [departments, setDepartments] = useState<Department[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [page, setPage] = useState(1);
  const [includeInactive, setIncludeInactive] = useState(true);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [mode, setMode] = useState<"create" | "edit" | null>(null);
  const [editing, setEditing] = useState<Department | null>(null);
  const [form, setForm] = useState<DepartmentFormState>(EMPTY_FORM);
  const [initialForm, setInitialForm] = useState<DepartmentFormState>(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadClinic = useCallback(async () => {
    setLoadingClinic(true);
    setClinicError(null);
    try {
      const result = await getClinic(clinicId, true);
      setClinic(result.clinic);
    } catch (error) {
      setClinicError(getErrorMessage(error));
    } finally {
      setLoadingClinic(false);
    }
  }, [clinicId]);

  const loadDepartments = useCallback(async (targetPage: number, showInactive: boolean) => {
    setLoading(true);
    setLoadError(null);
    try {
      const result = await listDepartments(clinicId, { page: targetPage, limit: 10, includeInactive: showInactive });
      setDepartments(result.departments);
      setPagination(result.pagination);
    } catch (error) {
      setLoadError(getErrorMessage(error));
    } finally {
      setLoading(false);
    }
  }, [clinicId]);

  useEffect(() => {
    if (sessionPending || !isAuthenticated || !isAdmin) return;
    const timer = window.setTimeout(() => {
      void loadClinic();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [sessionPending, isAuthenticated, isAdmin, loadClinic]);

  useEffect(() => {
    if (sessionPending || !isAuthenticated || !isAdmin) return;
    const timer = window.setTimeout(() => {
      void loadDepartments(page, includeInactive);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [sessionPending, isAuthenticated, isAdmin, page, includeInactive, loadDepartments]);

  const hasChanges = useMemo(() => JSON.stringify(form) !== JSON.stringify(initialForm), [form, initialForm]);

  function updateField<K extends keyof DepartmentFormState>(key: K, value: DepartmentFormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
    setFieldErrors((prev) => { const next = { ...prev }; delete next[key]; return next; });
    setSaveError(null); setSuccessMessage(null);
  }

  function openCreate() {
    setMode("create"); setEditing(null); setForm(EMPTY_FORM); setInitialForm(EMPTY_FORM); setFieldErrors({}); setSaveError(null); setSuccessMessage(null);
  }
  function openEdit(department: Department) {
    const next = toForm(department);
    setMode("edit"); setEditing(department); setForm(next); setInitialForm(next); setFieldErrors({}); setSaveError(null); setSuccessMessage(null);
  }
  function closeForm() {
    if (saving) return;
    setMode(null); setEditing(null); setForm(EMPTY_FORM); setInitialForm(EMPTY_FORM); setFieldErrors({}); setSaveError(null);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaveError(null); setSuccessMessage(null);
    const errors = validate(form);
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setSaveError("Please fix the highlighted fields before saving.");
      return;
    }
    setSaving(true);
    try {
      if (mode === "create") {
        await createDepartment(clinicId, toPayload(form));
        setSuccessMessage("Department created successfully.");
        closeForm();
        setPage(1);
        await loadDepartments(1, includeInactive);
      } else if (mode === "edit" && editing) {
        const patch = toPatch(form, initialForm);
        if (Object.keys(patch).length === 0) {
          setSuccessMessage("No changes to save.");
          setSaving(false);
          return;
        }
        await patchDepartment(clinicId, editing.id, patch);
        setSuccessMessage("Department updated successfully.");
        closeForm();
        await loadDepartments(page, includeInactive);
      }
    } catch (error) {
      setSaveError(getErrorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  if (sessionPending) {
    return <div className="rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-sm"><div className="flex items-center gap-3 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" /><p>Loading your session...</p></div></div>;
  }
  if (!isAuthenticated) {
    return (
      <div className="rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-sm">
        <p className="text-sm font-medium text-muted-foreground">Account required</p>
        <h2 className="mt-2 text-xl font-semibold tracking-tight">Sign in to manage departments</h2>
        <p className="mt-2 text-sm text-muted-foreground">An admin account is required.</p>
        <div className="mt-5"><Link href="/" className="inline-flex items-center justify-center rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/80">Go to sign in</Link></div>
      </div>
    );
  }
  if (!isAdmin) {
    return <div className="rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-sm"><Banner type="error" message="Admin access is required to manage clinics and departments." /></div>;
  }

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/clinics" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden="true" />Back to clinics
        </Link>
      </div>

      {clinicError ? <Banner type="error" message={clinicError} /> : null}
      {successMessage ? <Banner type="success" message={successMessage} /> : null}
      {loadError ? <Banner type="error" message={loadError} /> : null}

      <div className="rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-sm">
        {loadingClinic && !clinic ? (
          <div className="flex items-center gap-3 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" /><p>Loading clinic...</p></div>
        ) : clinic ? (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p className="text-sm font-medium text-muted-foreground">Clinic</p>
              <h2 className="mt-1 text-xl font-semibold tracking-tight">{clinic.name}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{clinic.address.line1}, {clinic.address.city}, {clinic.address.countryCode} · {clinic.timezone}</p>
            </div>
            <span className={`inline-flex w-fit rounded-full px-2 py-0.5 text-xs font-medium ${clinic.isActive ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : "bg-muted text-muted-foreground"}`}>
              {clinic.isActive ? "Active clinic" : "Inactive clinic"}
            </span>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Clinic details unavailable.</p>
        )}
      </div>

      <div className="rounded-2xl border border-border bg-card text-card-foreground shadow-sm">
        <div className="flex flex-col gap-4 border-b border-border px-6 py-5 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-sm font-medium text-muted-foreground">Department catalog</p>
            <h2 className="mt-1 text-xl font-semibold tracking-tight">Departments</h2>
            <p className="mt-2 text-sm text-muted-foreground">Manage departments for this clinic. Deactivate instead of deleting records.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2 text-sm text-muted-foreground">
              <input type="checkbox" checked={includeInactive} onChange={(e) => { setPage(1); setIncludeInactive(e.target.checked); }} className="size-4 rounded border-input" />
              Show inactive
            </label>
            <Button type="button" variant="outline" onClick={() => void loadDepartments(page, includeInactive)} disabled={loading}>
              <RefreshCw data-icon="inline-start" className={loading ? "animate-spin" : ""} aria-hidden="true" />Refresh
            </Button>
            <Button type="button" onClick={openCreate}><Plus data-icon="inline-start" aria-hidden="true" />New department</Button>
          </div>
        </div>

        <div className="px-6 py-5">
          {loading && departments.length === 0 ? (
            <div className="flex items-center gap-3 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" /><p>Loading departments...</p></div>
          ) : departments.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">No departments found for this clinic.</div>
          ) : (
            <div className="space-y-3">
              {departments.map((department) => (
                <div key={department.id} className="flex flex-col gap-3 rounded-xl border border-border px-4 py-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium text-foreground">{department.name}</p>
                      <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${department.isActive ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : "bg-muted text-muted-foreground"}`}>
                        {department.isActive ? "Active" : "Inactive"}
                      </span>
                    </div>
                    {department.description ? <p className="mt-1 text-sm text-muted-foreground">{department.description}</p> : <p className="mt-1 text-sm text-muted-foreground">No description.</p>}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => openEdit(department)}><Pencil data-icon="inline-start" aria-hidden="true" />Edit</Button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {pagination ? (
            <div className="mt-5 flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-muted-foreground">Page {pagination.page} of {Math.max(pagination.totalPages, 1)} · {pagination.total} total</p>
              <div className="flex gap-2">
                <Button type="button" variant="outline" size="sm" disabled={loading || page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}><ChevronLeft data-icon="inline-start" aria-hidden="true" />Previous</Button>
                <Button type="button" variant="outline" size="sm" disabled={loading || (pagination.totalPages > 0 && page >= pagination.totalPages)} onClick={() => setPage((p) => p + 1)}>Next<ChevronRight data-icon="inline-end" aria-hidden="true" /></Button>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {mode ? (
        <form className="rounded-2xl border border-border bg-card text-card-foreground shadow-sm" onSubmit={handleSubmit} noValidate>
          <div className="border-b border-border px-6 py-5">
            <p className="text-sm font-medium text-muted-foreground">{mode === "create" ? "Create department" : "Edit department"}</p>
            <h2 className="mt-1 text-xl font-semibold tracking-tight">{mode === "create" ? "New department" : editing?.name ?? "Department"}</h2>
            <p className="mt-2 text-sm text-muted-foreground">Departments belong to this clinic. Use active/inactive to deactivate without deleting.</p>
          </div>
          <div className="space-y-5 px-6 py-6">
            {saveError ? <Banner type="error" message={saveError} /> : null}
            <Field label="Department name" htmlFor="departmentName" error={fieldErrors.name}>
              <input id="departmentName" className={inputClass} value={form.name} onChange={(e) => updateField("name", e.target.value)} maxLength={120} disabled={saving} required />
            </Field>
            <Field label="Description" htmlFor="departmentDescription" error={fieldErrors.description} hint="Optional. Max 1000 characters.">
              <textarea id="departmentDescription" className={textareaClass} value={form.description} onChange={(e) => updateField("description", e.target.value)} maxLength={1000} disabled={saving} />
            </Field>
            <label className="inline-flex items-center gap-2 text-sm font-medium text-foreground">
              <input type="checkbox" checked={form.isActive} onChange={(e) => updateField("isActive", e.target.checked)} disabled={saving} className="size-4 rounded border-input" />
              Department is active
            </label>
          </div>
          <div className="flex flex-col gap-3 border-t border-border px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-muted-foreground">{mode === "edit" && editing ? `Department ID: ${editing.id}` : "New department"}</p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button type="button" variant="outline" onClick={closeForm} disabled={saving}>Cancel</Button>
              <Button type="submit" disabled={saving || (mode === "edit" && !hasChanges)}>
                {saving ? (<><LoaderCircle data-icon="inline-start" className="animate-spin" aria-hidden="true" />Saving...</>) : (mode === "create" ? "Create department" : "Save changes")}
              </Button>
            </div>
          </div>
        </form>
      ) : null}
    </div>
  );
}
