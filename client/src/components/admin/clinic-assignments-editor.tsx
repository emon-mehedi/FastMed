"use client";

import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, inputClass } from "@/components/admin/admin-feedback";
import {
  createAssignmentKey,
  type CatalogEntry,
  type DoctorFormAssignment,
  type DoctorFormErrors,
} from "@/lib/doctor-form";

type Props = {
  assignments: DoctorFormAssignment[];
  onChange: (next: DoctorFormAssignment[]) => void;
  clinics: CatalogEntry[];
  departmentsByClinic: Map<string, CatalogEntry[]>;
  errors: DoctorFormErrors;
  disabled?: boolean;
  idPrefix?: string;
};

export function ClinicAssignmentsEditor({
  assignments,
  onChange,
  clinics,
  departmentsByClinic,
  errors,
  disabled = false,
  idPrefix = "assignment",
}: Props) {
  const clinicById = new Map(clinics.map((clinic) => [clinic.id, clinic]));

  function updateRow(index: number, patch: Partial<DoctorFormAssignment>) {
    onChange(assignments.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  function addRow() {
    const used = new Set(assignments.map((row) => row.clinicId));
    const nextClinic = clinics.find((clinic) => !used.has(clinic.id));
    const row: DoctorFormAssignment = {
      key: createAssignmentKey(),
      clinicId: nextClinic?.id ?? "",
      departmentIds: [],
      primary: !assignments.some((item) => item.primary && item.isActive) && nextClinic?.isActive !== false,
      isActive: nextClinic?.isActive !== false,
      effectiveFrom: "",
      effectiveTo: "",
    };
    onChange([...assignments, row]);
  }

  function removeRow(index: number) {
    onChange(assignments.filter((_, i) => i !== index));
  }

  function selectClinic(index: number, clinicId: string) {
    const clinic = clinicById.get(clinicId);
    const inactiveClinic = clinic?.isActive === false || (clinic === undefined && clinicId !== "");
    updateRow(index, {
      clinicId,
      departmentIds: [],
      isActive: inactiveClinic ? false : assignments[index].isActive,
      primary: inactiveClinic ? false : assignments[index].primary,
    });
  }

  function toggleDepartment(index: number, departmentId: string) {
    const row = assignments[index];
    const selected = new Set(row.departmentIds);
    if (selected.has(departmentId)) selected.delete(departmentId);
    else selected.add(departmentId);

    const departments = departmentsByClinic.get(row.clinicId) ?? [];
    const departmentById = new Map(departments.map((entry) => [entry.id, entry]));
    const hasInactiveDepartment = [...selected].some((id) => departmentById.get(id)?.isActive === false);

    updateRow(index, {
      departmentIds: [...selected],
      ...(hasInactiveDepartment ? { isActive: false, primary: false } : {}),
    });
  }

  function setPrimary(index: number, checked: boolean) {
    onChange(
      assignments.map((row, i) => {
        if (i === index) return { ...row, primary: checked };
        return checked ? { ...row, primary: false } : row;
      }),
    );
  }

  function rowHasInactiveReference(row: DoctorFormAssignment): boolean {
    const clinic = clinicById.get(row.clinicId);
    if (row.clinicId && !clinic) return true;
    if (clinic && !clinic.isActive) return true;
    const departments = departmentsByClinic.get(row.clinicId);
    if (!departments) return false;
    const departmentById = new Map(departments.map((entry) => [entry.id, entry]));
    return row.departmentIds.some((id) => departmentById.get(id)?.isActive === false);
  }

  return (
    <fieldset className="space-y-4 rounded-xl border border-border p-4 sm:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <legend className="text-sm font-medium text-foreground">Clinic assignments</legend>
          <p className="mt-1 text-sm text-muted-foreground">
            Saving sends the complete assignment list as a replacement. Each clinic may appear once, and at most one active
            assignment can be primary. Active assignments require an active clinic and active departments.
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={addRow} disabled={disabled}>
          <Plus data-icon="inline-start" aria-hidden="true" />Add assignment
        </Button>
      </div>

      {errors.clinicAssignments ? <p className="text-xs text-destructive">{errors.clinicAssignments}</p> : null}

      {assignments.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
          No clinic assignments. Add at least one clinic and department.
        </p>
      ) : (
        <div className="space-y-4">
          {assignments.map((row, index) => {
            const prefix = `clinicAssignments.${index}`;
            const usedByOthers = new Set(assignments.filter((_, i) => i !== index).map((item) => item.clinicId));
            const availableClinics = clinics.filter(
              (clinic) => clinic.id === row.clinicId || !usedByOthers.has(clinic.id),
            );
            const currentClinic = clinicById.get(row.clinicId);
            const catalogDepartments = departmentsByClinic.get(row.clinicId) ?? [];
            const departmentById = new Map(catalogDepartments.map((entry) => [entry.id, entry]));
            const missingSelectedDepartments = row.departmentIds.filter((id) => !departmentById.has(id));
            const inactiveRef = rowHasInactiveReference(row);
            const activeBlocked = inactiveRef || !row.clinicId;

            return (
              <div key={row.key} className="space-y-4 rounded-lg border border-border p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium text-foreground">Assignment {index + 1}</p>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => removeRow(index)}
                    disabled={disabled}
                    aria-label={`Remove assignment ${index + 1}`}
                  >
                    <Trash2 data-icon="inline-start" aria-hidden="true" />Remove
                  </Button>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <Field
                    label="Clinic"
                    htmlFor={`${idPrefix}-clinic-${index}`}
                    error={errors[`${prefix}.clinicId`]}
                    hint={
                      currentClinic
                        ? currentClinic.isActive
                          ? `Selected clinic: ${currentClinic.name}`
                          : `${currentClinic.name} is inactive; this assignment must remain inactive.`
                        : row.clinicId
                          ? `Clinic not in catalog (ID: ${row.clinicId}).`
                          : "Select a clinic from the catalog."
                    }
                  >
                    <select
                      id={`${idPrefix}-clinic-${index}`}
                      className={inputClass}
                      value={row.clinicId}
                      onChange={(event) => selectClinic(index, event.target.value)}
                      disabled={disabled}
                    >
                      <option value="">Select clinic...</option>
                      {row.clinicId && !currentClinic ? <option value={row.clinicId}>{row.clinicId} (not in catalog)</option> : null}
                      {availableClinics.map((clinic) => (
                        <option key={clinic.id} value={clinic.id}>
                          {clinic.name}{clinic.isActive ? "" : " (inactive)"}
                        </option>
                      ))}
                    </select>
                  </Field>

                  <div className="space-y-2">
                    <p className="text-sm font-medium text-foreground">Flags</p>
                    <div className="flex flex-wrap items-center gap-4">
                      <label className="inline-flex items-center gap-2 text-sm text-foreground">
                        <input
                          type="checkbox"
                          className="size-4 rounded border-input"
                          checked={row.primary}
                          onChange={(event) => setPrimary(index, event.target.checked)}
                          disabled={disabled || !row.isActive || activeBlocked}
                        />
                        Primary
                      </label>
                      <label className="inline-flex items-center gap-2 text-sm text-foreground">
                        <input
                          type="checkbox"
                          className="size-4 rounded border-input"
                          checked={row.isActive}
                          onChange={(event) =>
                            updateRow(index, {
                              isActive: event.target.checked,
                              ...(event.target.checked ? {} : { primary: false }),
                            })
                          }
                          disabled={disabled || activeBlocked}
                        />
                        Active assignment
                      </label>
                    </div>
                    {errors[`${prefix}.isActive`] ? (
                      <p className="text-xs text-destructive">{errors[`${prefix}.isActive`]}</p>
                    ) : null}
                    {inactiveRef ? (
                      <p className="text-xs text-amber-600 dark:text-amber-400">
                        This assignment references an inactive or unavailable clinic or department and must stay inactive.
                      </p>
                    ) : null}
                  </div>
                </div>

                <Field
                  label="Departments"
                  htmlFor={`${idPrefix}-department-${index}`}
                  error={errors[`${prefix}.departmentIds`]}
                  hint="Select one or more departments belonging to the selected clinic."
                >
                  <div id={`${idPrefix}-department-${index}`} className="grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-2">
                    {catalogDepartments.length === 0 && missingSelectedDepartments.length === 0 ? (
                      <p className="text-sm text-muted-foreground">
                        {row.clinicId ? "No departments available in the catalog for this clinic." : "Select a clinic first."}
                      </p>
                    ) : null}
                    {missingSelectedDepartments.map((id) => (
                      <label key={id} className="inline-flex items-center gap-2 text-sm text-foreground">
                        <input
                          type="checkbox"
                          className="size-4 rounded border-input"
                          checked
                          onChange={() => toggleDepartment(index, id)}
                          disabled={disabled}
                        />
                        <span className="break-all">{id} (not in catalog)</span>
                      </label>
                    ))}
                    {catalogDepartments.map((department) => (
                      <label key={department.id} className="inline-flex items-center gap-2 text-sm text-foreground">
                        <input
                          type="checkbox"
                          className="size-4 rounded border-input"
                          checked={row.departmentIds.includes(department.id)}
                          onChange={() => toggleDepartment(index, department.id)}
                          disabled={disabled}
                        />
                        <span>
                          {department.name}
                          {department.isActive ? "" : " (inactive)"}
                        </span>
                      </label>
                    ))}
                  </div>
                </Field>

                <div className="grid gap-4 sm:grid-cols-2">
                  <Field
                    label="Effective from (local time)"
                    htmlFor={`${idPrefix}-from-${index}`}
                    error={errors[`${prefix}.effectiveFrom`]}
                    hint="Optional. Converted from browser local time to UTC ISO 8601."
                  >
                    <input
                      id={`${idPrefix}-from-${index}`}
                      type="datetime-local"
                      step="any"
                      className={inputClass}
                      value={row.effectiveFrom}
                      onChange={(event) => updateRow(index, { effectiveFrom: event.target.value })}
                      disabled={disabled}
                    />
                  </Field>
                  <Field
                    label="Effective to (local time)"
                    htmlFor={`${idPrefix}-to-${index}`}
                    error={errors[`${prefix}.effectiveTo`]}
                    hint="Optional. Must be after effective from."
                  >
                    <input
                      id={`${idPrefix}-to-${index}`}
                      type="datetime-local"
                      step="any"
                      className={inputClass}
                      value={row.effectiveTo}
                      onChange={(event) => updateRow(index, { effectiveTo: event.target.value })}
                      disabled={disabled}
                    />
                  </Field>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </fieldset>
  );
}
