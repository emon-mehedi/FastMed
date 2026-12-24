"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { listClinics, listDepartments, type Clinic, type Department } from "@/lib/admin-api";

const PAGE_LIMIT = 100;

/** Loads clinics/departments by active state for appointment filtering and slot browsing. */
export function useAppointmentCatalog(enabled: boolean, includeInactive = false) {
  const [clinics, setClinics] = useState<Clinic[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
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
        const allClinics: Clinic[] = [];
        let clinicPage = 1;
        let clinicTotalPages = 1;
        do {
          const result = await listClinics({
            page: clinicPage,
            limit: PAGE_LIMIT,
            includeInactive,
          });
          if (cancelled) return;
          allClinics.push(...result.clinics);
          clinicTotalPages = Math.max(result.pagination.totalPages, 1);
          clinicPage += 1;
        } while (clinicPage <= clinicTotalPages);

        const allDepartments: Department[] = [];
        let departmentFailures = 0;
        for (const clinic of allClinics) {
          let departmentPage = 1;
          let departmentTotalPages = 1;
          try {
            do {
              const result = await listDepartments(clinic.id, {
                page: departmentPage,
                limit: PAGE_LIMIT,
                includeInactive,
              });
              if (cancelled) return;
              allDepartments.push(...result.departments);
              departmentTotalPages = Math.max(result.pagination.totalPages, 1);
              departmentPage += 1;
            } while (departmentPage <= departmentTotalPages);
          } catch {
            departmentFailures += 1;
          }
        }

        if (cancelled) return;
        setClinics(allClinics);
        setDepartments(allDepartments);
        if (departmentFailures > 0) {
          setError(`Departments could not be loaded for ${departmentFailures} clinic(s).`);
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
  }, [enabled, includeInactive, nonce]);

  const clinicById = useMemo(() => new Map(clinics.map((clinic) => [clinic.id, clinic])), [clinics]);
  const departmentById = useMemo(
    () => new Map(departments.map((department) => [department.id, department])),
    [departments],
  );
  const departmentsByClinic = useMemo(() => {
    const map = new Map<string, Department[]>();
    for (const department of departments) {
      const entries = map.get(department.clinicId) ?? [];
      entries.push(department);
      map.set(department.clinicId, entries);
    }
    return map;
  }, [departments]);

  return {
    clinics,
    departments,
    clinicById,
    departmentById,
    departmentsByClinic,
    loading,
    error,
    reload,
  };
}
