"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { listClinics, listDepartments } from "@/lib/admin-api";
import type { AssignmentCatalogLookup, CatalogEntry } from "@/lib/doctor-form";

const PAGE_LIMIT = 100;

/** Loads active and inactive clinics/departments for admin assignment editing and name display. */
export function useAdminCatalog(enabled: boolean) {
  const [clinics, setClinics] = useState<CatalogEntry[]>([]);
  const [departmentsByClinic, setDepartmentsByClinic] = useState<Map<string, CatalogEntry[]>>(new Map());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  const reload = useCallback(() => setNonce((current) => current + 1), []);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError(null);
      try {
        const allClinics: CatalogEntry[] = [];
        let clinicPage = 1;
        let clinicTotalPages = 1;
        do {
          const result = await listClinics({ page: clinicPage, limit: PAGE_LIMIT, includeInactive: true });
          if (cancelled) return;
          allClinics.push(
            ...result.clinics.map((clinic) => ({
              id: clinic.id,
              name: clinic.name,
              isActive: clinic.isActive,
            })),
          );
          clinicTotalPages = Math.max(result.pagination.totalPages, 1);
          clinicPage += 1;
        } while (clinicPage <= clinicTotalPages);

        const departmentMap = new Map<string, CatalogEntry[]>();
        let departmentFailures = 0;
        for (const clinic of allClinics) {
          const departments: CatalogEntry[] = [];
          let departmentPage = 1;
          let departmentTotalPages = 1;
          try {
            do {
              const result = await listDepartments(clinic.id, {
                page: departmentPage,
                limit: PAGE_LIMIT,
                includeInactive: true,
              });
              if (cancelled) return;
              departments.push(
                ...result.departments.map((department) => ({
                  id: department.id,
                  name: department.name,
                  isActive: department.isActive,
                })),
              );
              departmentTotalPages = Math.max(result.pagination.totalPages, 1);
              departmentPage += 1;
            } while (departmentPage <= departmentTotalPages);
          } catch {
            departmentFailures += 1;
          }
          departmentMap.set(clinic.id, departments);
        }

        if (cancelled) return;
        setClinics(allClinics);
        setDepartmentsByClinic(departmentMap);
        if (departmentFailures > 0) {
          setError(
            `Department names could not be loaded for ${departmentFailures} clinic(s); department IDs are shown instead.`,
          );
        }
      } catch (caught) {
        if (cancelled) return;
        setError(caught instanceof Error ? caught.message : "Clinic catalog could not be loaded.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [enabled, nonce]);

  const lookup: AssignmentCatalogLookup = useMemo(
    () => ({
      clinics: new Map(clinics.map((clinic) => [clinic.id, clinic])),
      departmentsByClinic,
    }),
    [clinics, departmentsByClinic],
  );

  return { clinics, departmentsByClinic, lookup, loading, error, reload };
}
