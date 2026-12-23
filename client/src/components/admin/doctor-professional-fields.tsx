"use client";

import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, inputClass, textareaClass } from "@/components/admin/admin-feedback";
import type { DoctorFormErrors, DoctorFormQualification, DoctorFormState } from "@/lib/doctor-form";

type Props = {
  form: DoctorFormState;
  onChange: (next: DoctorFormState) => void;
  errors: DoctorFormErrors;
  disabled?: boolean;
  idPrefix?: string;
};

const EMPTY_QUALIFICATION: DoctorFormQualification = {
  degree: "",
  institution: "",
  year: "",
  documentUrl: "",
};

export function DoctorProfessionalFields({
  form,
  onChange,
  errors,
  disabled = false,
  idPrefix = "doctor",
}: Props) {
  function updateField<K extends keyof DoctorFormState>(key: K, value: DoctorFormState[K]) {
    onChange({ ...form, [key]: value });
  }

  function updateQualification(index: number, key: keyof DoctorFormQualification, value: string) {
    const qualifications = form.qualifications.map((item, i) =>
      i === index ? { ...item, [key]: value } : item,
    );
    onChange({ ...form, qualifications });
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="License number" htmlFor={`${idPrefix}-licenseNumber`} error={errors.licenseNumber}>
          <input
            id={`${idPrefix}-licenseNumber`}
            className={inputClass}
            value={form.licenseNumber}
            onChange={(event) => updateField("licenseNumber", event.target.value)}
            maxLength={64}
            disabled={disabled}
            required
          />
        </Field>
        <Field
          label="License country"
          htmlFor={`${idPrefix}-licenseCountry`}
          error={errors.licenseCountry}
          hint="2-letter ISO 3166-1 alpha-2 code, e.g. US."
        >
          <input
            id={`${idPrefix}-licenseCountry`}
            className={inputClass}
            value={form.licenseCountry}
            onChange={(event) => updateField("licenseCountry", event.target.value.toUpperCase())}
            maxLength={2}
            placeholder="US"
            disabled={disabled}
            required
          />
        </Field>
        <Field
          label="Consultation fee (minor units)"
          htmlFor={`${idPrefix}-feeMinor`}
          error={errors["consultationFee.minor"]}
          hint="Integer in minor units, e.g. 4999 = 49.99 USD."
        >
          <input
            id={`${idPrefix}-feeMinor`}
            inputMode="numeric"
            className={inputClass}
            value={form.consultationFeeMinor}
            onChange={(event) => updateField("consultationFeeMinor", event.target.value)}
            disabled={disabled}
            required
          />
        </Field>
        <Field
          label="Fee currency"
          htmlFor={`${idPrefix}-feeCurrency`}
          error={errors["consultationFee.currency"]}
          hint="3-letter ISO 4217 alpha-3 code, e.g. USD."
        >
          <input
            id={`${idPrefix}-feeCurrency`}
            className={inputClass}
            value={form.consultationFeeCurrency}
            onChange={(event) => updateField("consultationFeeCurrency", event.target.value.toUpperCase())}
            maxLength={3}
            placeholder="USD"
            disabled={disabled}
            required
          />
        </Field>
        <Field
          label="Slot duration (minutes)"
          htmlFor={`${idPrefix}-slotDuration`}
          error={errors.slotDurationMinutes}
          hint="Integer between 1 and 480."
        >
          <input
            id={`${idPrefix}-slotDuration`}
            inputMode="numeric"
            className={inputClass}
            value={form.slotDurationMinutes}
            onChange={(event) => updateField("slotDurationMinutes", event.target.value)}
            disabled={disabled}
            required
          />
        </Field>
        <Field
          label="Years of experience"
          htmlFor={`${idPrefix}-experience`}
          error={errors.yearsOfExperience}
          hint="Optional non-negative integer. Leave blank to clear when editing."
        >
          <input
            id={`${idPrefix}-experience`}
            inputMode="numeric"
            className={inputClass}
            value={form.yearsOfExperience}
            onChange={(event) => updateField("yearsOfExperience", event.target.value)}
            disabled={disabled}
          />
        </Field>
      </div>

      <Field
        label="Bio"
        htmlFor={`${idPrefix}-bio`}
        error={errors.bio}
        hint="Optional, up to 2000 characters. Leave blank to clear when editing."
      >
        <textarea
          id={`${idPrefix}-bio`}
          className={textareaClass}
          value={form.bio}
          onChange={(event) => updateField("bio", event.target.value)}
          maxLength={2000}
          disabled={disabled}
        />
      </Field>

      <fieldset className="space-y-4 rounded-xl border border-border p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <legend className="text-sm font-medium text-foreground">Qualifications</legend>
            <p className="mt-1 text-sm text-muted-foreground">
              Optional. When saving, the qualification list is replaced with the rows below.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onChange({ ...form, qualifications: [...form.qualifications, { ...EMPTY_QUALIFICATION }] })}
            disabled={disabled}
          >
            <Plus data-icon="inline-start" aria-hidden="true" />Add qualification
          </Button>
        </div>

        {form.qualifications.length === 0 ? (
          <p className="text-sm text-muted-foreground">No qualifications added.</p>
        ) : (
          <div className="space-y-3">
            {form.qualifications.map((item, index) => {
              const prefix = `qualifications.${index}`;
              return (
                <div key={index} className="grid gap-3 rounded-lg border border-border p-3 sm:grid-cols-2 sm:items-end">
                  <Field label="Degree" htmlFor={`${idPrefix}-degree-${index}`} error={errors[`${prefix}.degree`]}>
                    <input
                      id={`${idPrefix}-degree-${index}`}
                      className={inputClass}
                      value={item.degree}
                      onChange={(event) => updateQualification(index, "degree", event.target.value)}
                      maxLength={200}
                      disabled={disabled}
                      required
                    />
                  </Field>
                  <Field label="Institution" htmlFor={`${idPrefix}-institution-${index}`} error={errors[`${prefix}.institution`]}>
                    <input
                      id={`${idPrefix}-institution-${index}`}
                      className={inputClass}
                      value={item.institution}
                      onChange={(event) => updateQualification(index, "institution", event.target.value)}
                      maxLength={200}
                      disabled={disabled}
                      required
                    />
                  </Field>
                  <Field label="Year" htmlFor={`${idPrefix}-year-${index}`} error={errors[`${prefix}.year`]}>
                    <input
                      id={`${idPrefix}-year-${index}`}
                      inputMode="numeric"
                      className={inputClass}
                      value={item.year}
                      onChange={(event) => updateQualification(index, "year", event.target.value)}
                      placeholder="2016"
                      disabled={disabled}
                      required
                    />
                  </Field>
                  <Field
                    label="Document URL"
                    htmlFor={`${idPrefix}-documentUrl-${index}`}
                    error={errors[`${prefix}.documentUrl`]}
                    hint="Optional HTTPS URL."
                  >
                    <input
                      id={`${idPrefix}-documentUrl-${index}`}
                      type="url"
                      className={inputClass}
                      value={item.documentUrl}
                      onChange={(event) => updateQualification(index, "documentUrl", event.target.value)}
                      placeholder="https://example.com/credential.pdf"
                      disabled={disabled}
                    />
                  </Field>
                  <div className="sm:col-span-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        onChange({
                          ...form,
                          qualifications: form.qualifications.filter((_, i) => i !== index),
                        })
                      }
                      disabled={disabled}
                      aria-label={`Remove qualification ${index + 1}`}
                    >
                      <Trash2 data-icon="inline-start" aria-hidden="true" />Remove qualification
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </fieldset>
    </div>
  );
}
