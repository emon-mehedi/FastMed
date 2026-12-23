import {
  APPOINTMENT_STATUSES,
  type AppointmentStatus,
  type ConsultationMode,
} from "../../models/appointment.model";
import { HttpError } from "../../utils/httpError";
import { isPlainObject, parsePagination, type PaginationQuery } from "../../utils/requestValidation";

export interface BookingInput {
  doctorId: string;
  clinicId: string;
  departmentId: string;
  startAt: Date;
  reasonForVisit?: string;
  consultationMode?: ConsultationMode;
}

export interface RescheduleInput {
  startAt: Date;
  reason?: string;
  reasonForVisit?: string;
  consultationMode?: ConsultationMode;
}

export interface CancelInput {
  reason?: string;
}

export interface StatusChangeInput {
  status: AppointmentStatus;
  reason?: string;
}

export interface AppointmentListQuery {
  pagination: PaginationQuery;
  clinicId?: string;
  doctorId?: string;
  patientUserId?: string;
  status?: AppointmentStatus;
  from?: Date;
  to?: Date;
}

const BOOKING_FIELDS = new Set([
  "doctorId",
  "clinicId",
  "departmentId",
  "startAt",
  "reasonForVisit",
  "consultationMode",
]);
const RESCHEDULE_FIELDS = new Set([
  "startAt",
  "reason",
  "reasonForVisit",
  "consultationMode",
]);
const CANCEL_FIELDS = new Set(["reason"]);
const STATUS_FIELDS = new Set(["status", "reason"]);
const LIST_FIELDS = new Set([
  "page",
  "limit",
  "clinicId",
  "doctorId",
  "patientUserId",
  "status",
  "from",
  "to",
]);

function requireObjectId(value: unknown, field: string): string {
  if (typeof value !== "string" || !/^[a-fA-F0-9]{24}$/.test(value)) {
    throw new HttpError(400, `${field} must be a valid identifier.`);
  }
  return value;
}

function parseIsoDateTime(value: unknown, field: string): Date {
  if (typeof value !== "string") {
    throw new HttpError(400, `${field} must be an ISO 8601 date-time string.`);
  }
  const trimmed = value.trim();
  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(
      trimmed,
    )
  ) {
    throw new HttpError(400, `${field} must be an ISO 8601 date-time string with a UTC offset.`);
  }
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) {
    throw new HttpError(400, `${field} must be a valid ISO 8601 date-time string.`);
  }
  return date;
}

function parseReason(value: unknown, field = "reason"): string {
  if (typeof value !== "string") {
    throw new HttpError(400, `${field} must be a string.`);
  }
  const reason = value.trim();
  if (!reason || reason.length > 500) {
    throw new HttpError(400, `${field} must be between 1 and 500 characters.`);
  }
  return reason;
}

function parseReasonForVisit(value: unknown): string {
  if (typeof value !== "string") {
    throw new HttpError(400, "reasonForVisit must be a string.");
  }
  const reason = value.trim();
  if (!reason || reason.length > 1000) {
    throw new HttpError(400, "reasonForVisit must be between 1 and 1000 characters.");
  }
  return reason;
}

function parseConsultationMode(value: unknown): ConsultationMode {
  if (value !== "in_person" && value !== "video") {
    throw new HttpError(400, "consultationMode must be 'in_person' or 'video'.");
  }
  return value;
}

function assertAllowedFields(body: Record<string, unknown>, allowed: Set<string>): void {
  for (const key of Object.keys(body)) {
    if (!allowed.has(key)) {
      throw new HttpError(400, `${key} is not allowed.`);
    }
  }
}

function parseOptionalVisitFields(
  body: Record<string, unknown>,
): { reasonForVisit?: string; consultationMode?: ConsultationMode } {
  return {
    ...("reasonForVisit" in body
      ? { reasonForVisit: parseReasonForVisit(body.reasonForVisit) }
      : {}),
    ...("consultationMode" in body
      ? { consultationMode: parseConsultationMode(body.consultationMode) }
      : {}),
  };
}

export function parseBookingBody(body: unknown): BookingInput {
  if (!isPlainObject(body)) {
    throw new HttpError(400, "Request body must be a JSON object.");
  }
  assertAllowedFields(body, BOOKING_FIELDS);

  return {
    doctorId: requireObjectId(body.doctorId, "doctorId"),
    clinicId: requireObjectId(body.clinicId, "clinicId"),
    departmentId: requireObjectId(body.departmentId, "departmentId"),
    startAt: parseIsoDateTime(body.startAt, "startAt"),
    ...parseOptionalVisitFields(body),
  };
}

export function parseRescheduleBody(body: unknown): RescheduleInput {
  if (!isPlainObject(body)) {
    throw new HttpError(400, "Request body must be a JSON object.");
  }
  assertAllowedFields(body, RESCHEDULE_FIELDS);

  return {
    startAt: parseIsoDateTime(body.startAt, "startAt"),
    ...("reason" in body ? { reason: parseReason(body.reason) } : {}),
    ...parseOptionalVisitFields(body),
  };
}

export function parseCancelBody(body: unknown): CancelInput {
  if (body === undefined || body === null || (isPlainObject(body) && Object.keys(body).length === 0)) {
    return {};
  }
  if (!isPlainObject(body)) {
    throw new HttpError(400, "Request body must be a JSON object.");
  }
  assertAllowedFields(body, CANCEL_FIELDS);
  return "reason" in body ? { reason: parseReason(body.reason) } : {};
}

export function parseStatusBody(body: unknown): StatusChangeInput {
  if (!isPlainObject(body)) {
    throw new HttpError(400, "Request body must be a JSON object.");
  }
  assertAllowedFields(body, STATUS_FIELDS);
  if (
    typeof body.status !== "string" ||
    !(APPOINTMENT_STATUSES as readonly string[]).includes(body.status)
  ) {
    throw new HttpError(400, "status must be a valid appointment status.");
  }
  return {
    status: body.status as AppointmentStatus,
    ...("reason" in body ? { reason: parseReason(body.reason) } : {}),
  };
}

export function parseAppointmentListQuery(
  query: Record<string, unknown>,
): AppointmentListQuery {
  for (const key of Object.keys(query)) {
    if (!LIST_FIELDS.has(key)) {
      throw new HttpError(400, `${key} is not allowed.`);
    }
  }

  let status: AppointmentStatus | undefined;
  if (query.status !== undefined) {
    if (
      typeof query.status !== "string" ||
      !(APPOINTMENT_STATUSES as readonly string[]).includes(query.status)
    ) {
      throw new HttpError(400, "status must be a valid appointment status.");
    }
    status = query.status as AppointmentStatus;
  }

  const from =
    query.from === undefined ? undefined : parseIsoDateTime(query.from, "from");
  const to = query.to === undefined ? undefined : parseIsoDateTime(query.to, "to");
  if (from && to && to < from) {
    throw new HttpError(400, "to must be on or after from.");
  }

  return {
    pagination: parsePagination(query),
    ...(query.clinicId === undefined
      ? {}
      : { clinicId: requireObjectId(query.clinicId, "clinicId") }),
    ...(query.doctorId === undefined
      ? {}
      : { doctorId: requireObjectId(query.doctorId, "doctorId") }),
    ...(query.patientUserId === undefined
      ? {}
      : { patientUserId: String(query.patientUserId) }),
    ...(status ? { status } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
  };
}
