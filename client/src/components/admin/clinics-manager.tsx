"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, Building2, CheckCircle2, ChevronLeft, ChevronRight, LoaderCircle, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import {
  ApiError,
  createClinic,
  listClinics,
  patchClinic,
  type Clinic,
  type ClinicHoliday,
  type ClinicInput,
  type ClinicPatch,
  type Pagination,
} from "@/lib/admin-api";

type ClinicFormState = {
  name: string;
  timezone: string;
  phone: string;
  email: string;
  isActive: boolean;
  addressLine1: string;
  addressLine2: string;
  addressCity: string;
  addressRegion: string;
  addressPostalCode: string;
  addressCountryCode: string;
  holidays: Array<{ date: string; name: string; isActive: boolean }>;
};

type FieldErrors = Partial<Record<string, string>>;

const EMPTY_FORM: ClinicFormState = {
  name: "",
  timezone: "",
  phone: "",
  email: "",
  isActive: true,
  addressLine1: "",
  addressLine2: "",
  addressCity: "",
  addressRegion: "",
  addressPostalCode: "",
  addressCountryCode: "",
  holidays: [],
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function getSessionRole(session: unknown): string | null {
  if (!isRecord(session)) return null;
  const user = session.user;
  if (!isRecord(user)) return null;
  return typeof user.role === "string" ? user.role : null;
}

function toForm(clinic: Clinic): ClinicFormState {
  return {
    name: clinic.name,
    timezone: clinic.timezone,
    phone: clinic.phone ?? "",
    email: clinic.email ?? "",
    isActive: clinic.isActive,
    addressLine1: clinic.address.line1,
    addressLine2: clinic.address.line2 ?? "",
    addressCity: clinic.address.city,
    addressRegion: clinic.address.region ?? "",
    addressPostalCode: clinic.address.postalCode,
    addressCountryCode: clinic.address.countryCode,
    holidays: clinic.holidays.map((h) => ({ ...h })),
  };
}

function normalize(value: string) {
  return value.trim();
}

function isValidTimezone(value: string) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}
function isValidPhone(value: string) { return /^\+[1-9]\d{1,14}$/.test(value); }
function isValidEmail(value: string) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value); }
function isValidCountryCode(value: string) { return /^[A-Z]{2}$/.test(value); }
function isValidDate(value: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const y = Number(m[1]); const mo = Number(m[2]); const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

function validate(form: ClinicFormState): FieldErrors {
  const errors: FieldErrors = {};
  const name = normalize(form.name);
  if (!name) errors.name = "Clinic name is required.";
  else if (name.length > 120) errors.name = "Clinic name must be 120 characters or fewer.";

  const tz = normalize(form.timezone);
  if (!tz) errors.timezone = "Timezone is required.";
  else if (!isValidTimezone(tz)) errors.timezone = "Timezone must be a valid IANA timezone.";

  const phone = normalize(form.phone);
  if (phone && !isValidPhone(phone)) errors.phone = "Phone must be in E.164 format (e.g. +15551234567).";

  const email = normalize(form.email);
  if (email && !isValidEmail(email)) errors.email = "Email must be a valid email address.";

  const line1 = normalize(form.addressLine1);
  const line2 = normalize(form.addressLine2);
  const city = normalize(form.addressCity);
  const region = normalize(form.addressRegion);
  const postalCode = normalize(form.addressPostalCode);
  const countryCode = normalize(form.addressCountryCode).toUpperCase();
  if (!line1) errors.addressLine1 = "Address line 1 is required.";
  else if (line1.length > 120) errors.addressLine1 = "Address line 1 must be 120 characters or fewer.";
  if (line2.length > 120) errors.addressLine2 = "Address line 2 must be 120 characters or fewer.";
  if (!city) errors.addressCity = "City is required.";
  else if (city.length > 120) errors.addressCity = "City must be 120 characters or fewer.";
  if (region.length > 120) errors.addressRegion = "Region must be 120 characters or fewer.";
  if (!postalCode) errors.addressPostalCode = "Postal code is required.";
  else if (postalCode.length > 32) errors.addressPostalCode = "Postal code must be 32 characters or fewer.";
  if (!countryCode) errors.addressCountryCode = "Country code is required.";
  else if (!isValidCountryCode(countryCode)) errors.addressCountryCode = "Country code must be a 2-letter ISO code (e.g. US).";

  form.holidays.forEach((h, i) => {
    const d = normalize(h.date);
    const hn = normalize(h.name);
    if (!d || !isValidDate(d)) errors[`holiday.${i}.date`] = "Date must be YYYY-MM-DD.";
    if (!hn) errors[`holiday.${i}.name`] = "Holiday name is required.";
    else if (hn.length > 120) errors[`holiday.${i}.name`] = "Holiday name must be 120 characters or fewer.";
  });

  return errors;
}

function toPayload(form: ClinicFormState): ClinicInput {
  const line2 = normalize(form.addressLine2);
  const region = normalize(form.addressRegion);
  const phone = normalize(form.phone);
  const email = normalize(form.email).toLowerCase();
  return {
    name: normalize(form.name),
    timezone: normalize(form.timezone),
    ...(phone ? { phone } : {}),
    ...(email ? { email } : {}),
    isActive: form.isActive,
    address: {
      line1: normalize(form.addressLine1),
      ...(line2 ? { line2 } : {}),
      city: normalize(form.addressCity),
      ...(region ? { region } : {}),
      postalCode: normalize(form.addressPostalCode),
      countryCode: normalize(form.addressCountryCode).toUpperCase(),
    },
    holidays: form.holidays.map((h) => ({ date: normalize(h.date), name: normalize(h.name), isActive: h.isActive })),
  };
}

function toPatch(form: ClinicFormState, initial: ClinicFormState): ClinicPatch {
  const patch: ClinicPatch = {};
  const n = (v: string) => normalize(v);
  if (n(form.name) !== n(initial.name)) patch.name = n(form.name);
  if (n(form.timezone) !== n(initial.timezone)) patch.timezone = n(form.timezone);
  if (n(form.phone) !== n(initial.phone)) patch.phone = n(form.phone) || null;
  if (n(form.email).toLowerCase() !== n(initial.email).toLowerCase()) patch.email = n(form.email).toLowerCase() || null;
  if (form.isActive !== initial.isActive) patch.isActive = form.isActive;

  const addrNow = {
    line1: n(form.addressLine1), line2: n(form.addressLine2), city: n(form.addressCity),
    region: n(form.addressRegion), postalCode: n(form.addressPostalCode), countryCode: n(form.addressCountryCode).toUpperCase(),
  };
  const addrInit = {
    line1: n(initial.addressLine1), line2: n(initial.addressLine2), city: n(initial.addressCity),
    region: n(initial.addressRegion), postalCode: n(initial.addressPostalCode), countryCode: n(initial.addressCountryCode).toUpperCase(),
  };
  if (JSON.stringify(addrNow) !== JSON.stringify(addrInit)) {
    patch.address = {
      line1: addrNow.line1,
      ...(addrNow.line2 ? { line2: addrNow.line2 } : {}),
      city: addrNow.city,
      ...(addrNow.region ? { region: addrNow.region } : {}),
      postalCode: addrNow.postalCode,
      countryCode: addrNow.countryCode,
    };
  }

  const holidaysNow = form.holidays.map((h) => ({ date: n(h.date), name: n(h.name), isActive: h.isActive }));
  const holidaysInit = initial.holidays.map((h) => ({ date: n(h.date), name: n(h.name), isActive: h.isActive }));
  if (JSON.stringify(holidaysNow) !== JSON.stringify(holidaysInit)) patch.holidays = holidaysNow;

  return patch;
}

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

function Field({ label, htmlFor, error, hint, children, className }: { label: string; htmlFor: string; error?: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={className ?? "space-y-1.5"}>
      <label htmlFor={htmlFor} className="block text-sm font-medium text-foreground">{label}</label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}

export function ClinicsManager() {
  const { data: session, isPending: sessionPending } = authClient.useSession();
  const role = getSessionRole(session);
  const isAdmin = role === "admin";

  const [clinics, setClinics] = useState<Clinic[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [page, setPage] = useState(1);
  const [includeInactive, setIncludeInactive] = useState(true);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [mode, setMode] = useState<"create" | "edit" | null>(null);
  const [editingClinic, setEditingClinic] = useState<Clinic | null>(null);
  const [form, setForm] = useState<ClinicFormState>(EMPTY_FORM);
  const [initialForm, setInitialForm] = useState<ClinicFormState>(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const isAuthenticated = !!session?.user;

  const loadClinics = useCallback(async (targetPage: number, showInactive: boolean) => {
    setLoading(true);
    setLoadError(null);
    try {
      const result = await listClinics({ page: targetPage, limit: 10, includeInactive: showInactive });
      setClinics(result.clinics);
      setPagination(result.pagination);
    } catch (error) {
      setLoadError(getErrorMessage(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (sessionPending || !isAuthenticated || !isAdmin) return;
    const timer = window.setTimeout(() => {
      void loadClinics(page, includeInactive);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [sessionPending, isAuthenticated, isAdmin, page, includeInactive, loadClinics]);

  const hasChanges = useMemo(() => JSON.stringify(form) !== JSON.stringify(initialForm), [form, initialForm]);

  function updateField<K extends keyof ClinicFormState>(key: K, value: ClinicFormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
    setFieldErrors((prev) => { const next = { ...prev }; delete next[key]; return next; });
    setSaveError(null); setSuccessMessage(null);
  }

  function updateHoliday(index: number, key: keyof ClinicHoliday, value: string | boolean) {
    setForm((prev) => {
      const holidays = prev.holidays.map((h, i) => (i === index ? { ...h, [key]: value } : h));
      return { ...prev, holidays };
    });
    setFieldErrors((prev) => { const next = { ...prev }; delete next[`holiday.${index}.${String(key)}`]; return next; });
    setSaveError(null); setSuccessMessage(null);
  }

  function addHoliday() {
    setForm((prev) => ({ ...prev, holidays: [...prev.holidays, { date: "", name: "", isActive: true }] }));
  }
  function removeHoliday(index: number) {
    setForm((prev) => ({ ...prev, holidays: prev.holidays.filter((_, i) => i !== index) }));
    setFieldErrors({});
  }

  function openCreate() {
    setMode("create"); setEditingClinic(null); setForm(EMPTY_FORM); setInitialForm(EMPTY_FORM);
    setFieldErrors({}); setSaveError(null); setSuccessMessage(null);
  }
  function openEdit(clinic: Clinic) {
    const next = toForm(clinic);
    setMode("edit"); setEditingClinic(clinic); setForm(next); setInitialForm(next);
    setFieldErrors({}); setSaveError(null); setSuccessMessage(null);
  }
  function closeForm() {
    if (saving) return;
    setMode(null); setEditingClinic(null); setForm(EMPTY_FORM); setInitialForm(EMPTY_FORM); setFieldErrors({}); setSaveError(null);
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
        await createClinic(toPayload(form));
        setSuccessMessage("Clinic created successfully.");
        closeForm();
        setPage(1);
        await loadClinics(1, includeInactive);
      } else if (mode === "edit" && editingClinic) {
        const patch = toPatch(form, initialForm);
        if (Object.keys(patch).length === 0) {
          setSuccessMessage("No changes to save.");
          setSaving(false);
          return;
        }
        await patchClinic(editingClinic.id, patch);
        setSuccessMessage("Clinic updated successfully.");
        closeForm();
        await loadClinics(page, includeInactive);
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
        <h2 className="mt-2 text-xl font-semibold tracking-tight">Sign in to manage clinics</h2>
        <p className="mt-2 text-sm text-muted-foreground">An admin account is required.</p>
        <div className="mt-5"><Link href="/" className="inline-flex items-center justify-center rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/80">Go to sign in</Link></div>
      </div>
    );
  }
  if (!isAdmin) {
    return (
      <div className="rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-sm">
        <Banner type="error" message="Admin access is required to manage clinics and departments." />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {successMessage ? <Banner type="success" message={successMessage} /> : null}
      {loadError ? <Banner type="error" message={loadError} /> : null}

      <div className="rounded-2xl border border-border bg-card text-card-foreground shadow-sm">
        <div className="flex flex-col gap-4 border-b border-border px-6 py-5 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-sm font-medium text-muted-foreground">Clinic catalog</p>
            <h2 className="mt-1 text-xl font-semibold tracking-tight">Clinics</h2>
            <p className="mt-2 text-sm text-muted-foreground">Create and manage clinics. Deactivate instead of deleting records.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2 text-sm text-muted-foreground">
              <input type="checkbox" checked={includeInactive} onChange={(e) => { setPage(1); setIncludeInactive(e.target.checked); }} className="size-4 rounded border-input" />
              Show inactive
            </label>
            <Button type="button" variant="outline" onClick={() => void loadClinics(page, includeInactive)} disabled={loading}>
              <RefreshCw data-icon="inline-start" className={loading ? "animate-spin" : ""} aria-hidden="true" />Refresh
            </Button>
            <Button type="button" onClick={openCreate}><Plus data-icon="inline-start" aria-hidden="true" />New clinic</Button>
          </div>
        </div>

        <div className="px-6 py-5">
          {loading && clinics.length === 0 ? (
            <div className="flex items-center gap-3 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" /><p>Loading clinics...</p></div>
          ) : clinics.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">No clinics found.</div>
          ) : (
            <div className="space-y-3">
              {clinics.map((clinic) => (
                <div key={clinic.id} className="flex flex-col gap-3 rounded-xl border border-border px-4 py-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium text-foreground">{clinic.name}</p>
                      <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${clinic.isActive ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : "bg-muted text-muted-foreground"}`}>
                        {clinic.isActive ? "Active" : "Inactive"}
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">{clinic.address.line1}, {clinic.address.city}, {clinic.address.countryCode}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{clinic.timezone}{clinic.email ? ` · ${clinic.email}` : ""}{clinic.phone ? ` · ${clinic.phone}` : ""}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => openEdit(clinic)}><Pencil data-icon="inline-start" aria-hidden="true" />Edit</Button>
                    <Link href={`/admin/clinics/${clinic.id}/departments`} className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1.5 text-[0.8rem] font-medium text-foreground hover:bg-muted">
                      <Building2 className="size-3.5" aria-hidden="true" />Departments
                    </Link>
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
            <p className="text-sm font-medium text-muted-foreground">{mode === "create" ? "Create clinic" : "Edit clinic"}</p>
            <h2 className="mt-1 text-xl font-semibold tracking-tight">{mode === "create" ? "New clinic" : editingClinic?.name ?? "Clinic"}</h2>
            <p className="mt-2 text-sm text-muted-foreground">All changes are validated by the server. Use active/inactive to deactivate a clinic without deleting it.</p>
          </div>

          <div className="space-y-6 px-6 py-6">
            {saveError ? <Banner type="error" message={saveError} /> : null}

            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Clinic name" htmlFor="clinicName" error={fieldErrors.name}><input id="clinicName" className={inputClass} value={form.name} onChange={(e) => updateField("name", e.target.value)} maxLength={120} disabled={saving} required /></Field>
              <Field label="Timezone" htmlFor="clinicTimezone" error={fieldErrors.timezone} hint="IANA timezone, e.g. America/New_York."><input id="clinicTimezone" className={inputClass} value={form.timezone} onChange={(e) => updateField("timezone", e.target.value)} placeholder="America/New_York" disabled={saving} required /></Field>
              <Field label="Phone" htmlFor="clinicPhone" error={fieldErrors.phone} hint="Optional. E.164 format."><input id="clinicPhone" className={inputClass} value={form.phone} onChange={(e) => updateField("phone", e.target.value)} placeholder="+15551234567" disabled={saving} /></Field>
              <Field label="Email" htmlFor="clinicEmail" error={fieldErrors.email} hint="Optional."><input id="clinicEmail" type="email" className={inputClass} value={form.email} onChange={(e) => updateField("email", e.target.value)} placeholder="clinic@example.com" disabled={saving} /></Field>
            </div>

            <label className="inline-flex items-center gap-2 text-sm font-medium text-foreground">
              <input type="checkbox" checked={form.isActive} onChange={(e) => updateField("isActive", e.target.checked)} disabled={saving} className="size-4 rounded border-input" />
              Clinic is active
            </label>

            <fieldset className="space-y-5 rounded-xl border border-border p-4 sm:p-5">
              <legend className="px-1 text-sm font-medium text-foreground">Address</legend>
              <div className="grid gap-5 sm:grid-cols-2">
                <div className="sm:col-span-2"><Field label="Address line 1" htmlFor="line1" error={fieldErrors.addressLine1}><input id="line1" className={inputClass} value={form.addressLine1} onChange={(e) => updateField("addressLine1", e.target.value)} disabled={saving} /></Field></div>
                <div className="sm:col-span-2"><Field label="Address line 2" htmlFor="line2" error={fieldErrors.addressLine2} hint="Optional."><input id="line2" className={inputClass} value={form.addressLine2} onChange={(e) => updateField("addressLine2", e.target.value)} disabled={saving} /></Field></div>
                <Field label="City" htmlFor="city" error={fieldErrors.addressCity}><input id="city" className={inputClass} value={form.addressCity} onChange={(e) => updateField("addressCity", e.target.value)} disabled={saving} /></Field>
                <Field label="Region / State" htmlFor="region" error={fieldErrors.addressRegion} hint="Optional."><input id="region" className={inputClass} value={form.addressRegion} onChange={(e) => updateField("addressRegion", e.target.value)} disabled={saving} /></Field>
                <Field label="Postal code" htmlFor="postalCode" error={fieldErrors.addressPostalCode}><input id="postalCode" className={inputClass} value={form.addressPostalCode} onChange={(e) => updateField("addressPostalCode", e.target.value)} disabled={saving} /></Field>
                <Field label="Country code" htmlFor="countryCode" error={fieldErrors.addressCountryCode} hint="2-letter ISO code, e.g. US."><input id="countryCode" className={inputClass} value={form.addressCountryCode} onChange={(e) => updateField("addressCountryCode", e.target.value.toUpperCase())} maxLength={2} disabled={saving} /></Field>
              </div>
            </fieldset>

            <fieldset className="space-y-4 rounded-xl border border-border p-4 sm:p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <legend className="text-sm font-medium text-foreground">Holidays</legend>
                  <p className="mt-1 text-sm text-muted-foreground">Optional. Saving replaces the clinic holiday list with the rows below.</p>
                </div>
                <Button type="button" variant="outline" size="sm" onClick={addHoliday} disabled={saving}><Plus data-icon="inline-start" aria-hidden="true" />Add holiday</Button>
              </div>
              {form.holidays.length === 0 ? (
                <p className="text-sm text-muted-foreground">No holidays added.</p>
              ) : (
                <div className="space-y-3">
                  {form.holidays.map((holiday, index) => (
                    <div key={index} className="grid gap-3 rounded-lg border border-border p-3 sm:grid-cols-[160px_1fr_auto_auto] sm:items-end">
                      <Field label="Date" htmlFor={`holiday-date-${index}`} error={fieldErrors[`holiday.${index}.date`]}>
                        <input id={`holiday-date-${index}`} type="date" className={inputClass} value={holiday.date} onChange={(e) => updateHoliday(index, "date", e.target.value)} disabled={saving} />
                      </Field>
                      <Field label="Name" htmlFor={`holiday-name-${index}`} error={fieldErrors[`holiday.${index}.name`]}>
                        <input id={`holiday-name-${index}`} className={inputClass} value={holiday.name} onChange={(e) => updateHoliday(index, "name", e.target.value)} disabled={saving} maxLength={120} />
                      </Field>
                      <label className="inline-flex h-10 items-center gap-2 text-sm text-foreground">
                        <input type="checkbox" checked={holiday.isActive} onChange={(e) => updateHoliday(index, "isActive", e.target.checked)} disabled={saving} className="size-4 rounded border-input" />
                        Active
                      </label>
                      <Button type="button" variant="ghost" size="sm" onClick={() => removeHoliday(index)} disabled={saving} aria-label={`Remove holiday ${index + 1}`}>
                        <Trash2 data-icon="inline-start" aria-hidden="true" />Remove
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </fieldset>
          </div>

          <div className="flex flex-col gap-3 border-t border-border px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-muted-foreground">{mode === "edit" && editingClinic ? `Clinic ID: ${editingClinic.id}` : "New clinic"}</p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button type="button" variant="outline" onClick={closeForm} disabled={saving}>Cancel</Button>
              <Button type="submit" disabled={saving || (mode === "edit" && !hasChanges)}>
                {saving ? (<><LoaderCircle data-icon="inline-start" className="animate-spin" aria-hidden="true" />Saving...</>) : (mode === "create" ? "Create clinic" : "Save changes")}
              </Button>
            </div>
          </div>
        </form>
      ) : null}
    </div>
  );
}
