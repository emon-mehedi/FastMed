"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  LoaderCircle,
  RefreshCw,
  Stethoscope,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Banner, Field, inputClass, textareaClass } from "@/components/admin/admin-feedback";
import { SlotPicker } from "@/components/appointments/slot-picker";
import { useAppointmentCatalog } from "@/components/appointments/use-appointment-catalog";
import {
  ApiError,
  createAppointment,
  discoverDoctors,
  type Appointment,
  type AvailableSlot,
  type Pagination,
  type PublicDoctor,
} from "@/lib/appointment-api";
import {
  buildBookingPayload,
  formatAppointmentRange,
  formatConsultationFee,
  formatInBrowserTimeZone,
  formatInTimeZone,
  getAppointmentErrorGuidance,
  validateVisitFields,
} from "@/lib/appointment-form";
import { authClient } from "@/lib/auth-client";
import { getSessionRole } from "@/lib/session";

const PAGE_LIMIT = 5;

export function BookAppointment() {
  const { data: session, isPending: sessionPending } = authClient.useSession();
  const role = getSessionRole(session);
  const isPatient = role === "patient";
  const catalog = useAppointmentCatalog(isPatient, false);

  const [clinicFilter, setClinicFilter] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("");
  const [doctorPage, setDoctorPage] = useState(1);
  const [doctors, setDoctors] = useState<PublicDoctor[]>([]);
  const [doctorPagination, setDoctorPagination] = useState<Pagination | null>(null);
  const [doctorsLoading, setDoctorsLoading] = useState(false);
  const [doctorError, setDoctorError] = useState<string | null>(null);
  const [doctorNonce, setDoctorNonce] = useState(0);

  const [selectedDoctor, setSelectedDoctor] = useState<PublicDoctor | null>(null);
  const [clinicId, setClinicId] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [selectedSlot, setSelectedSlot] = useState<AvailableSlot | null>(null);
  const [reasonForVisit, setReasonForVisit] = useState("");
  const [consultationMode, setConsultationMode] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmed, setConfirmed] = useState<Appointment | null>(null);

  const loadDoctors = useCallback(async () => {
    setDoctorsLoading(true);
    setDoctorError(null);
    try {
      const result = await discoverDoctors({
        page: doctorPage,
        limit: PAGE_LIMIT,
        ...(clinicFilter ? { clinicId: clinicFilter } : {}),
        ...(departmentFilter ? { departmentId: departmentFilter } : {}),
      });
      setDoctors(result.doctors);
      setDoctorPagination(result.pagination);
    } catch (error) {
      setDoctorError(
        error instanceof ApiError
          ? getAppointmentErrorGuidance(error.status, error.message)
          : "Doctors could not be loaded. Please try again.",
      );
    } finally {
      setDoctorsLoading(false);
    }
  }, [doctorPage, clinicFilter, departmentFilter]);

  useEffect(() => {
    if (sessionPending || !isPatient) return;
    const timer = window.setTimeout(() => {
      void loadDoctors();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [sessionPending, isPatient, loadDoctors, doctorNonce]);

  const availableDepartments = clinicFilter
    ? catalog.departmentsByClinic.get(clinicFilter) ?? []
    : catalog.departments;

  function chooseDoctor(doctor: PublicDoctor) {
    const assignment =
      doctor.clinicAssignments.find(
        (entry) =>
          (!clinicFilter || entry.clinicId === clinicFilter) &&
          (!departmentFilter || entry.departmentIds.includes(departmentFilter)),
      ) ?? doctor.clinicAssignments[0];
    setSelectedDoctor(doctor);
    setClinicId(assignment?.clinicId ?? "");
    setDepartmentId(
      assignment?.departmentIds.find((id) => !departmentFilter || id === departmentFilter) ??
        assignment?.departmentIds[0] ??
        "",
    );
    setSelectedSlot(null);
    setFormError(null);
    setConfirmed(null);
  }

  const doctorClinicOptions = selectedDoctor
    ? [...new Set(selectedDoctor.clinicAssignments.map((entry) => entry.clinicId))].map((id) => ({
        id,
        name: catalog.clinicById.get(id)?.name ?? id,
      }))
    : [];
  const doctorDepartmentOptions = selectedDoctor
    ? selectedDoctor.clinicAssignments
        .filter((entry) => entry.clinicId === clinicId)
        .flatMap((entry) => entry.departmentIds)
        .filter((id, index, all) => all.indexOf(id) === index)
        .map((id) => ({ id, name: catalog.departmentById.get(id)?.name ?? id }))
    : [];

  async function handleBooking(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    if (!selectedDoctor || !selectedSlot) {
      setFormError("Select a doctor and an available time slot first.");
      return;
    }
    const errors = validateVisitFields({ reasonForVisit, consultationMode });
    if (Object.keys(errors).length > 0) {
      setFormError(Object.values(errors)[0]);
      return;
    }

    setSubmitting(true);
    try {
      const payload = buildBookingPayload({
        doctorId: selectedDoctor.id,
        clinicId,
        departmentId,
        startAt: selectedSlot.startAt,
        reasonForVisit,
        consultationMode,
      });
      const result = await createAppointment(payload);
      setConfirmed(result.appointment);
      setSelectedSlot(null);
    } catch (error) {
      setFormError(
        error instanceof ApiError
          ? getAppointmentErrorGuidance(error.status, error.message)
          : "Booking could not be completed. Please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (sessionPending) {
    return (
      <div className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground shadow-sm">
        <LoaderCircle className="mr-2 inline size-4 animate-spin" aria-hidden="true" />
        Loading your session...
      </div>
    );
  }
  if (!session?.user) {
    return (
      <div className="rounded-2xl border border-border bg-card p-6 shadow-sm">
        <p className="text-sm font-medium text-muted-foreground">Account required</p>
        <h2 className="mt-2 text-xl font-semibold">Sign in to book an appointment</h2>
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
  if (!isPatient) {
    return (
      <Banner
        type="error"
        message="Booking is available to patient accounts only. Switch to your patient account to book a visit."
      />
    );
  }

  if (confirmed) {
    return (
      <section className="space-y-4 rounded-2xl border border-emerald-500/30 bg-card p-6 text-card-foreground shadow-sm">
        <Banner type="success" message="Appointment booked. Your booking is pending confirmation." />
        <h2 className="text-xl font-semibold tracking-tight">Booking confirmed request</h2>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-muted-foreground">Appointment</dt>
            <dd className="mt-1 font-medium">{formatAppointmentRange(confirmed.startAt, confirmed.endAt, confirmed.timezone)}</dd>
            <dd className="mt-1 text-xs text-muted-foreground">
              Your local time: {formatInBrowserTimeZone(confirmed.startAt)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Fee</dt>
            <dd className="mt-1 font-medium">
              {formatConsultationFee(confirmed.fee.minor, confirmed.fee.currency)}
            </dd>
          </div>
          {confirmed.holdExpiresAt ? (
            <div className="sm:col-span-2">
              <dt className="text-xs text-muted-foreground">Hold expires</dt>
              <dd className="mt-1 font-medium text-amber-700 dark:text-amber-400">
                {formatInTimeZone(confirmed.holdExpiresAt, confirmed.timezone)} — complete confirmation before this time.
              </dd>
            </div>
          ) : null}
        </dl>
        <p className="text-xs text-muted-foreground">Appointment ID: {confirmed.id}</p>
        <div className="flex flex-wrap gap-2">
          <Link
            href={`/appointments/${confirmed.id}`}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-2.5 text-sm font-medium text-primary-foreground hover:bg-primary/80"
          >
            View appointment <ArrowUpRight className="size-4" aria-hidden="true" />
          </Link>
          <Link
            href="/appointments"
            className="inline-flex h-8 items-center rounded-lg border border-border bg-background px-2.5 text-sm font-medium text-foreground hover:bg-muted"
          >
            My appointments
          </Link>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setConfirmed(null);
              setSelectedDoctor(null);
              setSelectedSlot(null);
              setReasonForVisit("");
              setConsultationMode("");
            }}
          >
            Book another
          </Button>
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      {catalog.error ? <Banner type="warning" message={catalog.error} /> : null}
      {doctorError ? <Banner type="error" message={doctorError} /> : null}

      <section className="rounded-2xl border border-border bg-card text-card-foreground shadow-sm">
        <div className="flex flex-col gap-4 border-b border-border px-6 py-5 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-sm font-medium text-muted-foreground">Step 1</p>
            <h2 className="mt-1 text-xl font-semibold tracking-tight">Find a doctor</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Browse active providers by clinic and department, then check available slots.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() => setDoctorNonce((current) => current + 1)}
            disabled={doctorsLoading}
          >
            <RefreshCw data-icon="inline-start" className={doctorsLoading ? "animate-spin" : ""} aria-hidden="true" />
            Refresh doctors
          </Button>
        </div>

        <div className="grid gap-3 border-b border-border px-6 py-4 sm:grid-cols-2">
          <Field label="Clinic" htmlFor="discover-clinic">
            <select
              id="discover-clinic"
              className={inputClass}
              value={clinicFilter}
              onChange={(event) => {
                setDoctorPage(1);
                setClinicFilter(event.target.value);
                setDepartmentFilter("");
              }}
            >
              <option value="">All clinics</option>
              {catalog.clinics.map((clinic) => (
                <option key={clinic.id} value={clinic.id}>
                  {clinic.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Department" htmlFor="discover-department">
            <select
              id="discover-department"
              className={inputClass}
              value={departmentFilter}
              onChange={(event) => {
                setDoctorPage(1);
                setDepartmentFilter(event.target.value);
              }}
            >
              <option value="">All departments</option>
              {availableDepartments.map((department) => (
                <option key={department.id} value={department.id}>
                  {department.name}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <div className="px-6 py-5">
          {doctorsLoading && doctors.length === 0 ? (
            <div className="flex items-center gap-3 text-sm text-muted-foreground">
              <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
              Loading doctors...
            </div>
          ) : doctors.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
              {doctorError
                ? "Doctors could not be loaded. Use Refresh doctors to try again."
                : "No active doctors match the selected clinic and department."}
            </div>
          ) : (
            <div className="space-y-3">
              {doctors.map((doctor) => (
                <article
                  key={doctor.id}
                  className={`flex flex-col gap-3 rounded-xl border px-4 py-4 sm:flex-row sm:items-start sm:justify-between ${
                    selectedDoctor?.id === doctor.id ? "border-primary bg-primary/5" : "border-border"
                  }`}
                >
                  <div className="min-w-0 space-y-1.5">
                    <p className="flex items-center gap-2 text-sm font-medium text-foreground">
                      <Stethoscope className="size-4 text-muted-foreground" aria-hidden="true" />
                      Doctor {doctor.id}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Fee: {formatConsultationFee(doctor.consultationFee.minor, doctor.consultationFee.currency)} · {doctor.slotDurationMinutes} min slots
                      {doctor.yearsOfExperience !== null ? ` · ${doctor.yearsOfExperience} years experience` : ""}
                    </p>
                    {doctor.bio ? <p className="text-xs text-muted-foreground">{doctor.bio}</p> : null}
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {doctor.clinicAssignments.flatMap((assignment) =>
                        assignment.departmentIds.map((departmentId) => (
                          <span
                            key={`${assignment.clinicId}-${departmentId}`}
                            className="rounded-full bg-muted px-2 py-0.5 text-[0.7rem] text-muted-foreground"
                          >
                            {catalog.clinicById.get(assignment.clinicId)?.name ?? assignment.clinicId} ·{" "}
                            {catalog.departmentById.get(departmentId)?.name ?? departmentId}
                          </span>
                        )),
                      )}
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant={selectedDoctor?.id === doctor.id ? "default" : "outline"}
                    size="sm"
                    onClick={() => chooseDoctor(doctor)}
                  >
                    {selectedDoctor?.id === doctor.id ? "Selected" : "View slots"}
                  </Button>
                </article>
              ))}
            </div>
          )}

          {doctorPagination ? (
            <div className="mt-5 flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-muted-foreground">
                Page {doctorPagination.page} of {Math.max(doctorPagination.totalPages, 1)} · {doctorPagination.total} total
              </p>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={doctorsLoading || doctorPage <= 1}
                  onClick={() => setDoctorPage((current) => Math.max(1, current - 1))}
                >
                  <ChevronLeft data-icon="inline-start" aria-hidden="true" />
                  Previous
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={doctorsLoading || (doctorPagination.totalPages > 0 && doctorPage >= doctorPagination.totalPages)}
                  onClick={() => setDoctorPage((current) => current + 1)}
                >
                  Next
                  <ChevronRight data-icon="inline-end" aria-hidden="true" />
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      </section>

      {selectedDoctor ? (
        <form
          className="space-y-5 rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-sm"
          onSubmit={(event) => void handleBooking(event)}
          noValidate
        >
          <div>
            <p className="text-sm font-medium text-muted-foreground">Step 2</p>
            <h2 className="mt-1 text-xl font-semibold tracking-tight">Choose a slot and book</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Doctor {selectedDoctor.id} ·{" "}
              {formatConsultationFee(selectedDoctor.consultationFee.minor, selectedDoctor.consultationFee.currency)}
            </p>
          </div>

          {formError ? <Banner type="error" message={formError} /> : null}

          <SlotPicker
            doctorId={selectedDoctor.id}
            clinicId={clinicId}
            departmentId={departmentId}
            clinicOptions={doctorClinicOptions}
            departmentOptions={doctorDepartmentOptions}
            selectedStartAt={selectedSlot?.startAt ?? null}
            onLocationChange={(nextClinic, nextDepartment) => {
              setClinicId(nextClinic);
              setDepartmentId(nextDepartment);
              setSelectedSlot(null);
            }}
            onSelect={(slot) => {
              setSelectedSlot(slot);
              setFormError(null);
            }}
          />

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Reason for visit (optional)"
              htmlFor="booking-reason"
              hint="Up to 1000 characters."
            >
              <textarea
                id="booking-reason"
                className={textareaClass}
                maxLength={1000}
                value={reasonForVisit}
                onChange={(event) => setReasonForVisit(event.target.value)}
              />
            </Field>
            <Field label="Consultation mode (optional)" htmlFor="booking-mode">
              <select
                id="booking-mode"
                className={inputClass}
                value={consultationMode}
                onChange={(event) => setConsultationMode(event.target.value)}
              >
                <option value="">Not specified</option>
                <option value="in_person">In person</option>
                <option value="video">Video</option>
              </select>
            </Field>
          </div>

          {selectedSlot ? (
            <Banner
              type="info"
              message={`Selected slot: ${selectedSlot.localDate} at ${selectedSlot.localTime} (${selectedSlot.timezone}) — your local time ${formatInBrowserTimeZone(selectedSlot.startAt)}. Booking starts a pending hold.`}
            />
          ) : null}

          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={submitting || !selectedSlot || !clinicId || !departmentId}>
              {submitting ? "Booking..." : "Confirm booking"}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={() => {
                setSelectedDoctor(null);
                setSelectedSlot(null);
                setFormError(null);
              }}
            >
              Change doctor
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
