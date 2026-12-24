"use client";

import { useState } from "react";
import { CalendarClock, LoaderCircle, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Banner, Field, inputClass, textareaClass } from "@/components/admin/admin-feedback";
import { SlotPicker } from "@/components/appointments/slot-picker";
import {
  ApiError,
  cancelAppointment,
  changeAppointmentStatus,
  rescheduleAppointment,
  type Appointment,
  type AppointmentStatus,
  type AvailableSlot,
} from "@/lib/appointment-api";
import {
  buildReschedulePayload,
  canCancelAppointment,
  canRescheduleAppointment,
  formatInTimeZone,
  getAppointmentErrorGuidance,
  getStatusActions,
  STATUS_LABELS,
  validateActionReason,
  validateVisitFields,
} from "@/lib/appointment-form";

type AppointmentActionsProps = {
  appointment: Appointment;
  role: string | null;
  onUpdated: (appointment: Appointment, message: string) => void;
};

export function AppointmentActions({ appointment, role, onUpdated }: AppointmentActionsProps) {
  const [panel, setPanel] = useState<"idle" | "cancel" | "reschedule">("idle");
  const [cancelReason, setCancelReason] = useState("");
  const [selectedSlot, setSelectedSlot] = useState<AvailableSlot | null>(null);
  const [rescheduleReason, setRescheduleReason] = useState("");
  const [rescheduleMode, setRescheduleMode] = useState("");
  const [targetStatus, setTargetStatus] = useState<AppointmentStatus | "">("");
  const [statusReason, setStatusReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const statusActions = getStatusActions(appointment.status, role);
  const canCancel = canCancelAppointment(appointment.status, role);
  const canReschedule = canRescheduleAppointment(appointment.status, role);
  const hasActions = canCancel || canReschedule || statusActions.length > 0;

  if (!hasActions) return null;

  function openPanel(next: "cancel" | "reschedule") {
    setPanel((current) => (current === next ? "idle" : next));
    setError(null);
    setCancelReason("");
    setRescheduleReason("");
    setRescheduleMode("");
    setSelectedSlot(null);
    setTargetStatus("");
    setStatusReason("");
  }

  async function handleCancel() {
    setError(null);
    const reasonError = validateActionReason(cancelReason);
    if (reasonError) {
      setError(reasonError);
      return;
    }
    setBusy(true);
    try {
      const result = await cancelAppointment(appointment.id, cancelReason.trim() || undefined);
      setPanel("idle");
      onUpdated(result.appointment, "Appointment cancelled.");
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? getAppointmentErrorGuidance(caught.status, caught.message)
          : "The appointment could not be cancelled. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleStatusChange() {
    setError(null);
    if (!targetStatus) {
      setError("Select a target status.");
      return;
    }
    const reasonError = validateActionReason(statusReason);
    if (reasonError) {
      setError(reasonError);
      return;
    }
    setBusy(true);
    try {
      const result = await changeAppointmentStatus(appointment.id, {
        status: targetStatus,
        ...(statusReason.trim() ? { reason: statusReason.trim() } : {}),
      });
      setTargetStatus("");
      setStatusReason("");
      onUpdated(result.appointment, `Appointment marked as ${STATUS_LABELS[targetStatus].toLowerCase()}.`);
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? getAppointmentErrorGuidance(caught.status, caught.message)
          : "Status could not be updated. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleReschedule() {
    setError(null);
    if (!selectedSlot) {
      setError("Select a new time slot first.");
      return;
    }
    const reasonError = validateActionReason(rescheduleReason);
    if (reasonError) {
      setError(reasonError);
      return;
    }
    const visitErrors = validateVisitFields({ consultationMode: rescheduleMode });
    if (Object.keys(visitErrors).length > 0) {
      setError(Object.values(visitErrors)[0]);
      return;
    }
    setBusy(true);
    try {
      const payload = buildReschedulePayload({
        startAt: selectedSlot.startAt,
        reason: rescheduleReason,
        consultationMode: rescheduleMode,
      });
      const result = await rescheduleAppointment(appointment.id, payload);
      setPanel("idle");
      onUpdated(
        result.appointment,
        `Appointment rescheduled to ${formatInTimeZone(result.appointment.startAt, result.appointment.timezone)}. The new booking is pending${
          result.appointment.holdExpiresAt
            ? ` and held until ${formatInTimeZone(result.appointment.holdExpiresAt, result.appointment.timezone)}`
            : ""
        }.`,
      );
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? getAppointmentErrorGuidance(caught.status, caught.message)
          : "Reschedule could not be completed. Your original appointment is unchanged.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      {error ? <Banner type="error" message={error} /> : null}

      <div className="flex flex-wrap gap-2">
        {canCancel ? (
          <Button type="button" variant="destructive" size="sm" onClick={() => openPanel("cancel")} disabled={busy}>
            <XCircle data-icon="inline-start" aria-hidden="true" />
            Cancel appointment
          </Button>
        ) : null}
        {canReschedule ? (
          <Button type="button" variant="outline" size="sm" onClick={() => openPanel("reschedule")} disabled={busy}>
            <CalendarClock data-icon="inline-start" aria-hidden="true" />
            Reschedule
          </Button>
        ) : null}
      </div>

      {statusActions.length > 0 ? (
        <div className="flex flex-col gap-2 rounded-xl border border-border bg-muted/30 px-3 py-3 sm:flex-row sm:items-end">
          <Field label="Update status" htmlFor={`status-select-${appointment.id}`} className="sm:w-52">
            <select
              id={`status-select-${appointment.id}`}
              className={inputClass}
              value={targetStatus}
              onChange={(event) => setTargetStatus(event.target.value as AppointmentStatus | "")}
              disabled={busy}
            >
              <option value="">Choose status...</option>
              {statusActions.map((status) => (
                <option key={status} value={status}>
                  {STATUS_LABELS[status]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Reason (optional)" htmlFor={`status-reason-${appointment.id}`} className="sm:flex-1">
            <input
              id={`status-reason-${appointment.id}`}
              type="text"
              className={inputClass}
              maxLength={500}
              placeholder="Optional note for the status history"
              value={statusReason}
              onChange={(event) => setStatusReason(event.target.value)}
              disabled={busy}
            />
          </Field>
          <Button
            type="button"
            size="sm"
            disabled={busy || !targetStatus}
            onClick={() => void handleStatusChange()}
          >
            {busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : null}
            Apply status
          </Button>
        </div>
      ) : null}

      {panel === "cancel" ? (
        <div
          role="dialog"
          aria-label="Confirm cancellation"
          className="space-y-3 rounded-xl border border-destructive/30 bg-card px-4 py-4"
        >
          <p className="text-sm font-medium text-foreground">Cancel this appointment?</p>
          <p className="text-xs text-muted-foreground">
            This records a cancellation and frees the slot. It cannot be undone.
          </p>
          <Field label="Cancellation reason (optional)" htmlFor={`cancel-reason-${appointment.id}`}>
            <textarea
              id={`cancel-reason-${appointment.id}`}
              className={textareaClass}
              maxLength={500}
              value={cancelReason}
              onChange={(event) => setCancelReason(event.target.value)}
              disabled={busy}
            />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="destructive" size="sm" disabled={busy} onClick={() => void handleCancel()}>
              {busy ? "Cancelling..." : "Confirm cancellation"}
            </Button>
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setPanel("idle")}>
              Keep appointment
            </Button>
          </div>
        </div>
      ) : null}

      {panel === "reschedule" ? (
        <div
          role="region"
          aria-label="Reschedule appointment"
          className="space-y-4 rounded-xl border border-border bg-card px-4 py-4"
        >
          <div>
            <p className="text-sm font-medium text-foreground">Choose a new slot</p>
            <p className="text-xs text-muted-foreground">
              Rescheduling cancels the current booking and creates a new pending booking with a fresh
              hold at the same clinic and department.
            </p>
          </div>

          <SlotPicker
            doctorId={appointment.doctorId}
            clinicId={appointment.clinicId}
            departmentId={appointment.departmentId}
            lockedLocation
            selectedStartAt={selectedSlot?.startAt ?? null}
            onSelect={setSelectedSlot}
          />

          {selectedSlot ? (
            <p className="text-sm text-foreground">
              New slot: {selectedSlot.localDate} at {selectedSlot.localTime} ({selectedSlot.timezone})
            </p>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Reason for changing (optional)" htmlFor={`reschedule-reason-${appointment.id}`}>
              <textarea
                id={`reschedule-reason-${appointment.id}`}
                className={textareaClass}
                maxLength={500}
                value={rescheduleReason}
                onChange={(event) => setRescheduleReason(event.target.value)}
                disabled={busy}
              />
            </Field>
            <Field label="Consultation mode" htmlFor={`reschedule-mode-${appointment.id}`}>
              <select
                id={`reschedule-mode-${appointment.id}`}
                className={inputClass}
                value={rescheduleMode}
                onChange={(event) => setRescheduleMode(event.target.value)}
                disabled={busy}
              >
                <option value="">
                  Keep current ({appointment.consultationMode === "video" ? "Video" : appointment.consultationMode === "in_person" ? "In person" : "Not set"})
                </option>
                <option value="in_person">In person</option>
                <option value="video">Video</option>
              </select>
            </Field>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              disabled={busy || !selectedSlot}
              onClick={() => void handleReschedule()}
            >
              {busy ? "Rescheduling..." : "Confirm reschedule"}
            </Button>
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setPanel("idle")}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
