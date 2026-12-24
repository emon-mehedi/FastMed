"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarDays, Clock, LoaderCircle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Banner, Field, inputClass } from "@/components/admin/admin-feedback";
import { useAppointmentCatalog } from "@/components/appointments/use-appointment-catalog";
import {
  ApiError,
  getAvailableSlots,
  type AvailableSlot,
} from "@/lib/appointment-api";
import {
  addDaysToLocalDate,
  formatInTimeZone,
  formatInBrowserTimeZone,
  getAppointmentErrorGuidance,
  todayLocalDate,
  validateSlotQuery,
  type FormErrors,
} from "@/lib/appointment-form";

type SlotOption = { id: string; name: string };

type SlotPickerProps = {
  doctorId: string;
  clinicId: string;
  departmentId: string;
  clinicOptions?: SlotOption[];
  departmentOptions?: SlotOption[];
  lockedLocation?: boolean;
  selectedStartAt: string | null;
  onSelect: (slot: AvailableSlot | null) => void;
  onLocationChange?: (clinicId: string, departmentId: string) => void;
};

export function formatSlotTime(slot: AvailableSlot): string {
  return `${slot.localDate} · ${slot.localTime} (${slot.timezone})`;
}

export function SlotPicker({
  doctorId,
  clinicId,
  departmentId,
  clinicOptions,
  departmentOptions,
  lockedLocation = false,
  selectedStartAt,
  onSelect,
  onLocationChange,
}: SlotPickerProps) {
  const catalog = useAppointmentCatalog(true, false);
  const today = todayLocalDate();
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(() => addDaysToLocalDate(today, 6));
  const [slots, setSlots] = useState<AvailableSlot[]>([]);
  const [timezone, setTimezone] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<FormErrors>({});
  const [nonce, setNonce] = useState(0);

  const search = useCallback(async () => {
    const query = { clinicId, departmentId, from, to };
    const validation = validateSlotQuery(query);
    setErrors(validation);
    if (Object.keys(validation).length > 0) return;

    setLoading(true);
    setError(null);
    try {
      const result = await getAvailableSlots(doctorId, query);
      setSlots(result.slots);
      setTimezone(result.slots[0]?.timezone ?? catalog.clinicById.get(clinicId)?.timezone ?? null);
      if (selectedStartAt && !result.slots.some((slot) => slot.startAt === selectedStartAt)) {
        onSelect(null);
      }
    } catch (caught) {
      setSlots([]);
      setError(
        caught instanceof ApiError
          ? getAppointmentErrorGuidance(caught.status, caught.message)
          : "Available slots could not be loaded. Please try again.",
      );
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doctorId, clinicId, departmentId, from, to, nonce]);

  useEffect(() => {
    if (!clinicId || !departmentId) return;
    const timer = window.setTimeout(() => {
      void search();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [clinicId, departmentId, search]);

  const groupedByDate = useMemo(() => {
    const groups = new Map<string, AvailableSlot[]>();
    for (const slot of slots) {
      const entries = groups.get(slot.localDate) ?? [];
      entries.push(slot);
      groups.set(slot.localDate, entries);
    }
    return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [slots]);

  const resolvedClinics = clinicOptions ?? catalog.clinics.map((clinic) => ({
    id: clinic.id,
    name: clinic.name,
  }));
  const resolvedDepartments = departmentOptions ?? catalog.departmentsByClinic.get(clinicId)?.map((department) => ({
    id: department.id,
    name: department.name,
  })) ?? [];

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Clinic" htmlFor="slot-clinic">
          <select
            id="slot-clinic"
            className={inputClass}
            value={clinicId}
            disabled={lockedLocation || resolvedClinics.length === 0}
            onChange={(event) => {
              const nextClinic = event.target.value;
              const firstDepartment = (departmentOptions ?? catalog.departmentsByClinic.get(nextClinic))?.[0]?.id ?? "";
              onLocationChange?.(nextClinic, firstDepartment);
            }}
          >
            <option value="">Select clinic</option>
            {resolvedClinics.map((clinic) => (
              <option key={clinic.id} value={clinic.id}>
                {clinic.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Department" htmlFor="slot-department">
          <select
            id="slot-department"
            className={inputClass}
            value={departmentId}
            disabled={lockedLocation || resolvedDepartments.length === 0}
            onChange={(event) => onLocationChange?.(clinicId, event.target.value)}
          >
            <option value="">Select department</option>
            {resolvedDepartments.map((department) => (
              <option key={department.id} value={department.id}>
                {department.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="From (clinic local date)" htmlFor="slot-from" error={errors.from}>
          <input
            id="slot-from"
            type="date"
            className={inputClass}
            value={from}
            onChange={(event) => setFrom(event.target.value)}
          />
        </Field>
        <Field label="To (clinic local date)" htmlFor="slot-to" error={errors.to}>
          <input
            id="slot-to"
            type="date"
            className={inputClass}
            value={to}
            onChange={(event) => setTo(event.target.value)}
          />
        </Field>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {timezone ? `Times shown in clinic timezone (${timezone}).` : "Times shown in clinic timezone."} Up to 31 days per search.
        </p>
        <Button type="button" variant="outline" size="sm" onClick={() => setNonce((current) => current + 1)} disabled={loading || !clinicId || !departmentId}>
          <RefreshCw data-icon="inline-start" className={loading ? "animate-spin" : ""} aria-hidden="true" />
          Search slots
        </Button>
      </div>

      {catalog.error ? <Banner type="warning" message={catalog.error} /> : null}
      {error ? <Banner type="error" message={error} /> : null}

      {loading ? (
        <div className="flex items-center gap-3 rounded-xl border border-border px-4 py-6 text-sm text-muted-foreground">
          <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
          Loading available slots...
        </div>
      ) : groupedByDate.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
          {error
            ? "Slots could not be loaded. Use Search slots to retry."
            : "No available slots for the selected clinic, department, and dates."}
        </div>
      ) : (
        <div className="space-y-4">
          {groupedByDate.map(([date, dateSlots]) => (
            <div key={date} className="space-y-2 rounded-xl border border-border px-4 py-3">
              <p className="flex items-center gap-2 text-sm font-medium text-foreground">
                <CalendarDays className="size-4 text-muted-foreground" aria-hidden="true" />
                {date}
              </p>
              <div className="flex flex-wrap gap-2">
                {dateSlots.map((slot) => {
                  const selected = selectedStartAt === slot.startAt;
                  return (
                    <Button
                      key={slot.slotKey}
                      type="button"
                      variant={selected ? "default" : "outline"}
                      size="sm"
                      onClick={() => onSelect(selected ? null : slot)}
                      aria-pressed={selected}
                      title={`Your time: ${formatInTimeZone(slot.startAt)} · ${slot.slotDurationMinutes} min`}
                    >
                      <Clock data-icon="inline-start" aria-hidden="true" />
                      {slot.localTime}
                    </Button>
                  );
                })}
              </div>
            </div>
          ))}
          {selectedStartAt ? (
            <p className="text-xs text-muted-foreground">
              Selected (clinic time): {formatInTimeZone(selectedStartAt, timezone ?? undefined)} ·
              Your local time: {formatInBrowserTimeZone(selectedStartAt)}
            </p>
          ) : null}
        </div>
      )}
    </div>
  );
}
