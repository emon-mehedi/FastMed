import { apiRequest, ApiError, type Pagination } from "./admin-api";

export { ApiError, type Pagination };

export type AvailabilityRuleType = "recurring" | "exception";
export type ExceptionType = "leave" | "blocked_slots" | "additional_slots";

export type AvailabilityRule = {
  id: string;
  doctorId: string;
  clinicId: string;
  timezone: string;
  ruleType: AvailabilityRuleType;
  isActive: boolean;
  dayOfWeek: number | null;
  startTime: string | null;
  endTime: string | null;
  slotDurationMinutes: number | null;
  validFrom: string | null;
  validUntil: string | null;
  date: string | null;
  exceptionType: ExceptionType | null;
  reason: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AvailabilityCreateInput = {
  ruleType: AvailabilityRuleType;
  clinicId: string;
  exceptionType?: ExceptionType;
  dayOfWeek?: number;
  startTime?: string;
  endTime?: string;
  slotDurationMinutes?: number;
  validFrom?: string;
  validUntil?: string;
  date?: string;
  reason?: string;
};

export type AvailabilityPatch = Partial<{
  clinicId: string;
  isActive: boolean;
  ruleType: AvailabilityRuleType;
  exceptionType: ExceptionType;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  slotDurationMinutes: number;
  validFrom: string | null;
  validUntil: string | null;
  date: string;
  reason: string | null;
}>;

export type AvailabilityListParams = {
  page: number;
  limit: number;
  includeInactive: boolean;
  clinicId?: string;
};

export type AvailableSlot = {
  slotKey: string;
  startAt: string;
  endAt: string;
  slotDurationMinutes: number;
  timezone: string;
  localDate: string;
  localTime: string;
};

export type SlotQuery = {
  clinicId: string;
  departmentId: string;
  from: string;
  to: string;
};

export type PublicDoctorAssignment = {
  clinicId: string;
  departmentIds: string[];
  primary: boolean;
};

/** Safe public projection from GET /api/doctors/discover (no credentials or user IDs). */
export type PublicDoctor = {
  id: string;
  bio: string | null;
  yearsOfExperience: number | null;
  consultationFee: { minor: number; currency: string };
  slotDurationMinutes: number;
  clinicAssignments: PublicDoctorAssignment[];
};

export type AppointmentStatus =
  | "pending"
  | "confirmed"
  | "in_progress"
  | "completed"
  | "cancelled"
  | "no_show";

export type ConsultationMode = "in_person" | "video";

export type AppointmentStatusHistoryEntry = {
  from?: AppointmentStatus;
  to: AppointmentStatus;
  changedAt: string;
  changedByUserId?: string;
  reason?: string;
};

export type Appointment = {
  id: string;
  slotKey: string;
  patientUserId: string;
  doctorId: string;
  clinicId: string;
  departmentId: string;
  startAt: string;
  endAt: string;
  slotDurationMinutes: number;
  timezone: string;
  status: AppointmentStatus;
  reasonForVisit: string | null;
  consultationMode: ConsultationMode | null;
  fee: { minor: number; currency: string };
  paymentId: string | null;
  holdExpiresAt: string | null;
  statusHistory: AppointmentStatusHistoryEntry[];
  cancellation: {
    cancelledAt: string;
    cancelledByUserId: string;
    reason: string;
  } | null;
  createdAt: string;
  updatedAt: string;
};

export type BookingInput = {
  doctorId: string;
  clinicId: string;
  departmentId: string;
  startAt: string;
  reasonForVisit?: string;
  consultationMode?: ConsultationMode;
};

export type RescheduleInput = {
  startAt: string;
  reason?: string;
  reasonForVisit?: string;
  consultationMode?: ConsultationMode;
};

export type AppointmentListQuery = {
  page: number;
  limit: number;
  clinicId?: string;
  doctorId?: string;
  patientUserId?: string;
  status?: AppointmentStatus;
  from?: string;
  to?: string;
};

function availabilityQuery(params: AvailabilityListParams): string {
  const query = new URLSearchParams({
    page: String(params.page),
    limit: String(params.limit),
    includeInactive: String(params.includeInactive),
  });
  if (params.clinicId) query.set("clinicId", params.clinicId);
  return query.toString();
}

function appointmentQuery(params: AppointmentListQuery): string {
  const query = new URLSearchParams({
    page: String(params.page),
    limit: String(params.limit),
  });
  const optional: Array<[string, string | undefined]> = [
    ["clinicId", params.clinicId],
    ["doctorId", params.doctorId],
    ["patientUserId", params.patientUserId],
    ["status", params.status],
    ["from", params.from],
    ["to", params.to],
  ];
  for (const [key, value] of optional) {
    if (value) query.set(key, value);
  }
  return query.toString();
}

export function listOwnAvailabilityRules(params: AvailabilityListParams) {
  return apiRequest<{ rules: AvailabilityRule[]; pagination: Pagination }>(
    `/api/availability?${availabilityQuery(params)}`,
  );
}

export function listDoctorAvailabilityRules(doctorId: string, params: AvailabilityListParams) {
  return apiRequest<{ rules: AvailabilityRule[]; pagination: Pagination }>(
    `/api/availability/doctors/${encodeURIComponent(doctorId)}?${availabilityQuery(params)}`,
  );
}

export function createOwnAvailabilityRule(input: AvailabilityCreateInput) {
  return apiRequest<{ rule: AvailabilityRule }>("/api/availability", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function createDoctorAvailabilityRule(doctorId: string, input: AvailabilityCreateInput) {
  return apiRequest<{ rule: AvailabilityRule }>(
    `/api/availability/doctors/${encodeURIComponent(doctorId)}`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

export function getAvailabilityRule(ruleId: string) {
  return apiRequest<{ rule: AvailabilityRule }>(`/api/availability/${encodeURIComponent(ruleId)}`);
}

export function patchAvailabilityRule(ruleId: string, patch: AvailabilityPatch) {
  return apiRequest<{ rule: AvailabilityRule }>(`/api/availability/${encodeURIComponent(ruleId)}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}

export async function deleteAvailabilityRule(ruleId: string): Promise<void> {
  await apiRequest<null>(`/api/availability/${encodeURIComponent(ruleId)}`, {
    method: "DELETE",
  });
}

export function getAvailableSlots(doctorId: string, query: SlotQuery) {
  const params = new URLSearchParams({
    clinicId: query.clinicId,
    departmentId: query.departmentId,
    from: query.from,
    to: query.to,
  });
  return apiRequest<{
    doctorId: string;
    clinicId: string;
    slots: AvailableSlot[];
  }>(`/api/availability/doctors/${encodeURIComponent(doctorId)}/slots?${params.toString()}`);
}

export function discoverDoctors(params: {
  page: number;
  limit: number;
  clinicId?: string;
  departmentId?: string;
}) {
  const query = new URLSearchParams({
    page: String(params.page),
    limit: String(params.limit),
  });
  if (params.clinicId) query.set("clinicId", params.clinicId);
  if (params.departmentId) query.set("departmentId", params.departmentId);
  return apiRequest<{ doctors: PublicDoctor[]; pagination: Pagination }>(
    `/api/doctors/discover?${query.toString()}`,
  );
}

export function createAppointment(input: BookingInput) {
  return apiRequest<{ appointment: Appointment }>("/api/appointments", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function listAppointments(params: AppointmentListQuery) {
  return apiRequest<{ appointments: Appointment[]; pagination: Pagination }>(
    `/api/appointments?${appointmentQuery(params)}`,
  );
}

export function getAppointment(appointmentId: string) {
  return apiRequest<{ appointment: Appointment }>(
    `/api/appointments/${encodeURIComponent(appointmentId)}`,
  );
}

export function cancelAppointment(appointmentId: string, reason?: string) {
  return apiRequest<{ appointment: Appointment }>(
    `/api/appointments/${encodeURIComponent(appointmentId)}/cancel`,
    {
      method: "POST",
      body: JSON.stringify(reason ? { reason } : {}),
    },
  );
}

export function rescheduleAppointment(appointmentId: string, input: RescheduleInput) {
  return apiRequest<{
    appointment: Appointment;
    rescheduledFromAppointmentId: string;
  }>(`/api/appointments/${encodeURIComponent(appointmentId)}/reschedule`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function changeAppointmentStatus(
  appointmentId: string,
  input: { status: AppointmentStatus; reason?: string },
) {
  return apiRequest<{ appointment: Appointment }>(
    `/api/appointments/${encodeURIComponent(appointmentId)}/status`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
  );
}
