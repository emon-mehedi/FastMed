"use client";

import { isoToLocalDateTime, type AssignmentCatalogLookup } from "@/lib/doctor-form";
import type { DoctorClinicAssignment } from "@/lib/admin-api";

function formatEffective(value: string | null | undefined): string {
  if (!value) return "—";
  const local = isoToLocalDateTime(value);
  return local ? `${local.replace("T", " ")} (local)` : value;
}

export function DoctorAssignmentsSummary({
  assignments,
  lookup,
}: {
  assignments: DoctorClinicAssignment[];
  lookup: AssignmentCatalogLookup;
}) {
  if (assignments.length === 0) {
    return <p className="text-sm text-muted-foreground">No clinic assignments.</p>;
  }

  return (
    <ul className="space-y-2">
      {assignments.map((assignment, index) => {
        const clinic = lookup.clinics.get(assignment.clinicId);
        const departments = lookup.departmentsByClinic.get(assignment.clinicId) ?? [];
        const departmentById = new Map(departments.map((entry) => [entry.id, entry]));
        const departmentLabels = assignment.departmentIds.map((id) => {
          const entry = departmentById.get(id);
          if (!entry) return `${id} (not in catalog)`;
          return `${entry.name}${entry.isActive ? "" : " (inactive)"}`;
        });

        return (
          <li key={`${assignment.clinicId}-${index}`} className="rounded-lg border border-border bg-background/50 px-3 py-2 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-foreground">
                {clinic ? `${clinic.name}${clinic.isActive ? "" : " (inactive clinic)"}` : `${assignment.clinicId} (not in catalog)`}
              </span>
              {assignment.primary ? (
                <span className="inline-flex rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                  Primary
                </span>
              ) : null}
              <span
                className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${assignment.isActive ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : "bg-muted text-muted-foreground"}`}
              >
                {assignment.isActive ? "Active assignment" : "Inactive assignment"}
              </span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">Departments: {departmentLabels.join(", ")}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Effective: {formatEffective(assignment.effectiveFrom)} → {formatEffective(assignment.effectiveTo)}
            </p>
            <p className="mt-1 font-mono text-[0.7rem] text-muted-foreground">
              Clinic ID: {assignment.clinicId} · Department IDs: {assignment.departmentIds.join(", ")}
            </p>
          </li>
        );
      })}
    </ul>
  );
}
