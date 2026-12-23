"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, LoaderCircle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import {
  fetchCurrentProfile,
  patchCurrentProfile,
  ProfileApiError,
  type ProfilePatch,
  type UserProfile,
} from "@/lib/profile-api";

type FormState = {
  displayName: string;
  phone: string;
  avatarUrl: string;
  dateOfBirth: string;
  timezone: string;
  preferredLanguage: string;
  addressLine1: string;
  addressLine2: string;
  addressCity: string;
  addressRegion: string;
  addressPostalCode: string;
  addressCountryCode: string;
};

type FieldErrors = Partial<Record<keyof FormState | "form", string>>;

const EMPTY_FORM: FormState = {
  displayName: "",
  phone: "",
  avatarUrl: "",
  dateOfBirth: "",
  timezone: "",
  preferredLanguage: "",
  addressLine1: "",
  addressLine2: "",
  addressCity: "",
  addressRegion: "",
  addressPostalCode: "",
  addressCountryCode: "",
};

function profileToForm(profile: UserProfile): FormState {
  return {
    displayName: profile.displayName ?? "",
    phone: profile.phone ?? "",
    avatarUrl: profile.avatarUrl ?? "",
    dateOfBirth: profile.dateOfBirth ?? "",
    timezone: profile.timezone ?? "",
    preferredLanguage: profile.preferredLanguage ?? "",
    addressLine1: profile.address?.line1 ?? "",
    addressLine2: profile.address?.line2 ?? "",
    addressCity: profile.address?.city ?? "",
    addressRegion: profile.address?.region ?? "",
    addressPostalCode: profile.address?.postalCode ?? "",
    addressCountryCode: profile.address?.countryCode ?? "",
  };
}

function normalize(value: string): string {
  return value.trim();
}

function isValidPhone(value: string): boolean {
  return /^\+[1-9]\d{1,14}$/.test(value);
}

function isValidHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname.length > 0;
  } catch {
    return false;
  }
}

function isValidTimezone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

function isValidLanguageTag(value: string): boolean {
  return /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/.test(value);
}

function isValidCountryCode(value: string): boolean {
  return /^[A-Z]{2}$/.test(value);
}

function isValidDateOnly(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function isFutureDateOnly(value: string): boolean {
  const today = new Date();
  const todayUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const parsed = new Date(`${value}T00:00:00.000Z`).getTime();
  return parsed > todayUtc;
}

function validateForm(form: FormState): FieldErrors {
  const errors: FieldErrors = {};

  const displayName = normalize(form.displayName);
  if (displayName && displayName.length > 80) {
    errors.displayName = "Display name must be 80 characters or fewer.";
  }

  const phone = normalize(form.phone);
  if (phone && !isValidPhone(phone)) {
    errors.phone = "Phone number must be in E.164 format (for example, +15551234567).";
  }

  const avatarUrl = normalize(form.avatarUrl);
  if (avatarUrl && !isValidHttpsUrl(avatarUrl)) {
    errors.avatarUrl = "Avatar URL must be a valid HTTPS URL.";
  }

  const dateOfBirth = normalize(form.dateOfBirth);
  if (dateOfBirth) {
    if (!isValidDateOnly(dateOfBirth)) {
      errors.dateOfBirth = "Date of birth must be a valid date.";
    } else if (isFutureDateOnly(dateOfBirth)) {
      errors.dateOfBirth = "Date of birth cannot be in the future.";
    }
  }

  const timezone = normalize(form.timezone);
  if (timezone && !isValidTimezone(timezone)) {
    errors.timezone = "Timezone must be a valid IANA timezone (for example, America/New_York).";
  }

  const preferredLanguage = normalize(form.preferredLanguage);
  if (preferredLanguage && !isValidLanguageTag(preferredLanguage)) {
    errors.preferredLanguage = "Preferred language must be a valid BCP-47 tag (for example, en-US).";
  }

  const line1 = normalize(form.addressLine1);
  const line2 = normalize(form.addressLine2);
  const city = normalize(form.addressCity);
  const region = normalize(form.addressRegion);
  const postalCode = normalize(form.addressPostalCode);
  const countryCode = normalize(form.addressCountryCode).toUpperCase();
  const anyAddress = [line1, line2, city, region, postalCode, countryCode].some(Boolean);

  if (anyAddress) {
    if (!line1) errors.addressLine1 = "Address line 1 is required when an address is provided.";
    if (!city) errors.addressCity = "City is required when an address is provided.";
    if (!postalCode) errors.addressPostalCode = "Postal code is required when an address is provided.";
    if (!countryCode) {
      errors.addressCountryCode = "Country code is required when an address is provided.";
    } else if (!isValidCountryCode(countryCode)) {
      errors.addressCountryCode = "Country code must be a 2-letter ISO code (for example, US).";
    }
    if (line1.length > 120) errors.addressLine1 = "Address line 1 must be 120 characters or fewer.";
    if (line2.length > 120) errors.addressLine2 = "Address line 2 must be 120 characters or fewer.";
    if (city.length > 120) errors.addressCity = "City must be 120 characters or fewer.";
    if (region.length > 120) errors.addressRegion = "Region must be 120 characters or fewer.";
    if (postalCode.length > 32) errors.addressPostalCode = "Postal code must be 32 characters or fewer.";
  } else {
    if (line1.length > 120) errors.addressLine1 = "Address line 1 must be 120 characters or fewer.";
    if (line2.length > 120) errors.addressLine2 = "Address line 2 must be 120 characters or fewer.";
    if (city.length > 120) errors.addressCity = "City must be 120 characters or fewer.";
    if (region.length > 120) errors.addressRegion = "Region must be 120 characters or fewer.";
    if (postalCode.length > 32) errors.addressPostalCode = "Postal code must be 32 characters or fewer.";
  }

  return errors;
}

function buildPatch(form: FormState, initial: FormState): ProfilePatch {
  const patch: ProfilePatch = {};
  const setString = (
    key: "displayName" | "phone" | "avatarUrl" | "timezone" | "preferredLanguage",
    value: string,
    initialValue: string,
  ) => {
    if (value === initialValue) return;
    patch[key] = value === "" ? null : value;
  };

  const displayName = normalize(form.displayName);
  const phone = normalize(form.phone);
  const avatarUrl = normalize(form.avatarUrl);
  const dateOfBirth = normalize(form.dateOfBirth);
  const timezone = normalize(form.timezone);
  const preferredLanguage = normalize(form.preferredLanguage);

  setString("displayName", displayName, normalize(initial.displayName));
  setString("phone", phone, normalize(initial.phone));
  setString("avatarUrl", avatarUrl, normalize(initial.avatarUrl));
  if (dateOfBirth !== normalize(initial.dateOfBirth)) {
    patch.dateOfBirth = dateOfBirth === "" ? null : dateOfBirth;
  }
  setString("timezone", timezone, normalize(initial.timezone));
  setString("preferredLanguage", preferredLanguage, normalize(initial.preferredLanguage));

  const addressNow = {
    line1: normalize(form.addressLine1),
    line2: normalize(form.addressLine2),
    city: normalize(form.addressCity),
    region: normalize(form.addressRegion),
    postalCode: normalize(form.addressPostalCode),
    countryCode: normalize(form.addressCountryCode).toUpperCase(),
  };
  const addressInitial = {
    line1: normalize(initial.addressLine1),
    line2: normalize(initial.addressLine2),
    city: normalize(initial.addressCity),
    region: normalize(initial.addressRegion),
    postalCode: normalize(initial.addressPostalCode),
    countryCode: normalize(initial.addressCountryCode).toUpperCase(),
  };

  const addressChanged = (Object.keys(addressNow) as Array<keyof typeof addressNow>).some(
    (key) => addressNow[key] !== addressInitial[key],
  );

  if (addressChanged) {
    const anyAddress = Object.values(addressNow).some(Boolean);
    if (!anyAddress) {
      patch.address = null;
    } else {
      patch.address = {
        line1: addressNow.line1,
        ...(addressNow.line2 ? { line2: addressNow.line2 } : {}),
        city: addressNow.city,
        ...(addressNow.region ? { region: addressNow.region } : {}),
        postalCode: addressNow.postalCode,
        countryCode: addressNow.countryCode,
      };
    }
  }

  return patch;
}

function getErrorMessage(error: unknown): string {
  if (error instanceof ProfileApiError) return error.message;
  if (error instanceof Error && error.message.trim()) return error.message;
  return "Something went wrong. Please try again.";
}

function StatusBanner({
  type,
  message,
}: {
  type: "success" | "error";
  message: string;
}) {
  const Icon = type === "success" ? CheckCircle2 : AlertCircle;
  return (
    <div
      role={type === "error" ? "alert" : "status"}
      aria-live="polite"
      className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-sm ${
        type === "success"
          ? "border-emerald-500/30 bg-emerald-500/5 text-foreground"
          : "border-destructive/30 bg-destructive/5 text-foreground"
      }`}
    >
      <Icon
        className={`mt-0.5 size-4 shrink-0 ${type === "success" ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"}`}
        aria-hidden="true"
      />
      <p>{message}</p>
    </div>
  );
}

function Field({
  label,
  htmlFor,
  error,
  hint,
  children,
}: {
  label: string;
  htmlFor: string;
  error?: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-sm font-medium text-foreground">
        {label}
      </label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}

const inputClassName =
  "h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none ring-ring/50 transition-shadow placeholder:text-muted-foreground/70 focus-visible:ring-3 disabled:cursor-not-allowed disabled:opacity-60";

export function ProfileForm() {
  const { data: session, isPending: sessionPending } = authClient.useSession();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [initialForm, setInitialForm] = useState<FormState>(EMPTY_FORM);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  const isAuthenticated = !!session?.user;

  const loadProfile = useCallback(async () => {
    setLoadingProfile(true);
    setLoadError(null);
    try {
      const nextProfile = await fetchCurrentProfile();
      const nextForm = profileToForm(nextProfile);
      setProfile(nextProfile);
      setForm(nextForm);
      setInitialForm(nextForm);
      setFieldErrors({});
      setSaveError(null);
    } catch (error) {
      setLoadError(getErrorMessage(error));
    } finally {
      setLoadingProfile(false);
    }
  }, []);

  useEffect(() => {
    if (sessionPending || !isAuthenticated) return;
    const timer = window.setTimeout(() => {
      void loadProfile();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [sessionPending, isAuthenticated, loadProfile]);

  const hasChanges = useMemo(() => {
    return JSON.stringify(form) !== JSON.stringify(initialForm);
  }, [form, initialForm]);

  function updateField<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setSuccessMessage(null);
    setSaveError(null);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSuccessMessage(null);
    setSaveError(null);

    const errors = validateForm(form);
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setSaveError("Please fix the highlighted fields before saving.");
      return;
    }

    const patch = buildPatch(form, initialForm);
    if (Object.keys(patch).length === 0) {
      setSuccessMessage("No changes to save.");
      return;
    }

    setSaving(true);
    try {
      const updated = await patchCurrentProfile(patch);
      const nextForm = profileToForm(updated);
      setProfile(updated);
      setForm(nextForm);
      setInitialForm(nextForm);
      setFieldErrors({});
      setSuccessMessage("Your profile has been saved.");
    } catch (error) {
      setSaveError(getErrorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  function handleReset() {
    setForm(initialForm);
    setFieldErrors({});
    setSaveError(null);
    setSuccessMessage(null);
  }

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
        <h2 className="mt-2 text-xl font-semibold tracking-tight">Sign in to manage your profile</h2>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Your profile is available after you sign in.
        </p>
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

  if (loadingProfile) {
    return (
      <div className="rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-sm">
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
          <p>Loading your profile...</p>
        </div>
      </div>
    );
  }

  if (loadError && !profile) {
    return (
      <div className="rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-sm">
        <div className="space-y-4">
          <StatusBanner type="error" message={loadError} />
          <Button type="button" variant="outline" onClick={() => void loadProfile()}>
            <RefreshCw data-icon="inline-start" aria-hidden="true" />
            Try again
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form
      className="rounded-2xl border border-border bg-card text-card-foreground shadow-sm"
      onSubmit={handleSubmit}
      noValidate
    >
      <div className="border-b border-border px-6 py-5">
        <p className="text-sm font-medium text-muted-foreground">Personal profile</p>
        <h2 className="mt-1 text-xl font-semibold tracking-tight">Your information</h2>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Update the details you want to share with FastMed. Leave a field blank and save to clear it.
        </p>
      </div>

      <div className="space-y-6 px-6 py-6">
        {successMessage ? <StatusBanner type="success" message={successMessage} /> : null}
        {saveError ? <StatusBanner type="error" message={saveError} /> : null}

        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Display name" htmlFor="displayName" error={fieldErrors.displayName} hint="How your name appears in FastMed.">
            <input
              id="displayName"
              name="displayName"
              type="text"
              className={inputClassName}
              value={form.displayName}
              onChange={(e) => updateField("displayName", e.target.value)}
              maxLength={80}
              autoComplete="name"
              disabled={saving}
            />
          </Field>

          <Field label="Phone number" htmlFor="phone" error={fieldErrors.phone} hint="Use E.164 format, e.g. +15551234567.">
            <input
              id="phone"
              name="phone"
              type="tel"
              className={inputClassName}
              value={form.phone}
              onChange={(e) => updateField("phone", e.target.value)}
              autoComplete="tel"
              placeholder="+15551234567"
              disabled={saving}
            />
          </Field>

          <Field label="Avatar URL" htmlFor="avatarUrl" error={fieldErrors.avatarUrl} hint="A public HTTPS image URL.">
            <input
              id="avatarUrl"
              name="avatarUrl"
              type="url"
              className={inputClassName}
              value={form.avatarUrl}
              onChange={(e) => updateField("avatarUrl", e.target.value)}
              autoComplete="url"
              placeholder="https://example.com/avatar.jpg"
              disabled={saving}
            />
          </Field>

          <Field label="Date of birth" htmlFor="dateOfBirth" error={fieldErrors.dateOfBirth}>
            <input
              id="dateOfBirth"
              name="dateOfBirth"
              type="date"
              className={inputClassName}
              value={form.dateOfBirth}
              onChange={(e) => updateField("dateOfBirth", e.target.value)}
              disabled={saving}
            />
          </Field>

          <Field label="Timezone" htmlFor="timezone" error={fieldErrors.timezone} hint="IANA timezone, e.g. America/New_York.">
            <input
              id="timezone"
              name="timezone"
              type="text"
              className={inputClassName}
              value={form.timezone}
              onChange={(e) => updateField("timezone", e.target.value)}
              placeholder="America/New_York"
              disabled={saving}
            />
          </Field>

          <Field label="Preferred language" htmlFor="preferredLanguage" error={fieldErrors.preferredLanguage} hint="BCP-47 tag, e.g. en-US.">
            <input
              id="preferredLanguage"
              name="preferredLanguage"
              type="text"
              className={inputClassName}
              value={form.preferredLanguage}
              onChange={(e) => updateField("preferredLanguage", e.target.value)}
              placeholder="en-US"
              autoComplete="language"
              disabled={saving}
            />
          </Field>
        </div>

        <fieldset className="space-y-5 rounded-xl border border-border p-4 sm:p-5">
          <legend className="px-1 text-sm font-medium text-foreground">Address</legend>
          <p className="text-sm text-muted-foreground">
            Optional. To save an address, fill in line 1, city, postal code, and country code.
          </p>

          <div className="grid gap-5 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Field label="Address line 1" htmlFor="addressLine1" error={fieldErrors.addressLine1}>
                <input
                  id="addressLine1"
                  name="addressLine1"
                  type="text"
                  className={inputClassName}
                  value={form.addressLine1}
                  onChange={(e) => updateField("addressLine1", e.target.value)}
                  autoComplete="address-line1"
                  disabled={saving}
                />
              </Field>
            </div>

            <div className="sm:col-span-2">
              <Field label="Address line 2" htmlFor="addressLine2" error={fieldErrors.addressLine2} hint="Optional.">
                <input
                  id="addressLine2"
                  name="addressLine2"
                  type="text"
                  className={inputClassName}
                  value={form.addressLine2}
                  onChange={(e) => updateField("addressLine2", e.target.value)}
                  autoComplete="address-line2"
                  disabled={saving}
                />
              </Field>
            </div>

            <Field label="City" htmlFor="addressCity" error={fieldErrors.addressCity}>
              <input
                id="addressCity"
                name="addressCity"
                type="text"
                className={inputClassName}
                value={form.addressCity}
                onChange={(e) => updateField("addressCity", e.target.value)}
                autoComplete="address-level2"
                disabled={saving}
              />
            </Field>

            <Field label="Region / State" htmlFor="addressRegion" error={fieldErrors.addressRegion} hint="Optional.">
              <input
                id="addressRegion"
                name="addressRegion"
                type="text"
                className={inputClassName}
                value={form.addressRegion}
                onChange={(e) => updateField("addressRegion", e.target.value)}
                autoComplete="address-level1"
                disabled={saving}
              />
            </Field>

            <Field label="Postal code" htmlFor="addressPostalCode" error={fieldErrors.addressPostalCode}>
              <input
                id="addressPostalCode"
                name="addressPostalCode"
                type="text"
                className={inputClassName}
                value={form.addressPostalCode}
                onChange={(e) => updateField("addressPostalCode", e.target.value)}
                autoComplete="postal-code"
                disabled={saving}
              />
            </Field>

            <Field label="Country code" htmlFor="addressCountryCode" error={fieldErrors.addressCountryCode} hint="2-letter ISO code, e.g. US.">
              <input
                id="addressCountryCode"
                name="addressCountryCode"
                type="text"
                className={inputClassName}
                value={form.addressCountryCode}
                onChange={(e) => updateField("addressCountryCode", e.target.value.toUpperCase())}
                autoComplete="country"
                placeholder="US"
                maxLength={2}
                disabled={saving}
              />
            </Field>
          </div>
        </fieldset>
      </div>

      <div className="flex flex-col gap-3 border-t border-border px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-muted-foreground">
          {profile ? `Profile ID: ${profile.userId}` : "Signed in profile"}
        </p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button type="button" variant="outline" onClick={handleReset} disabled={saving || !hasChanges}>
            Reset changes
          </Button>
          <Button type="submit" disabled={saving || !hasChanges}>
            {saving ? (
              <>
                <LoaderCircle data-icon="inline-start" className="animate-spin" aria-hidden="true" />
                Saving...
              </>
            ) : (
              "Save profile"
            )}
          </Button>
        </div>
      </div>
    </form>
  );
}
