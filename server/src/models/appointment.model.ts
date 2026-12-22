import { model, Schema, Types, type HydratedDocument } from "mongoose";
import {
  isValidTimezone,
  isPositiveInteger,
  moneySchema,
  type Money,
} from "./shared";

export const APPOINTMENT_STATUSES = [
  "pending",
  "confirmed",
  "in_progress",
  "completed",
  "cancelled",
  "no_show",
] as const;

export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

export const SLOT_OCCUPYING_APPOINTMENT_STATUSES = [
  "pending",
  "confirmed",
  "in_progress",
] as const satisfies readonly AppointmentStatus[];

export type SlotOccupyingAppointmentStatus =
  (typeof SLOT_OCCUPYING_APPOINTMENT_STATUSES)[number];

export const CONSULTATION_MODES = ["in_person", "video"] as const;
export type ConsultationMode = (typeof CONSULTATION_MODES)[number];

export interface AppointmentStatusHistoryEntry {
  from?: AppointmentStatus;
  to: AppointmentStatus;
  changedAt: Date;
  changedByUserId?: string;
  reason?: string;
}

export interface AppointmentCancellation {
  cancelledAt: Date;
  cancelledByUserId: string;
  reason: string;
}

export interface Appointment {
  slotKey: string;
  patientUserId: string;
  doctorId: Types.ObjectId;
  clinicId: Types.ObjectId;
  departmentId: Types.ObjectId;
  startAt: Date;
  endAt: Date;
  slotDurationMinutes: number;
  timezone: string;
  status: AppointmentStatus;
  reasonForVisit?: string;
  consultationMode?: ConsultationMode;
  fee: Money;
  paymentId?: Types.ObjectId;
  holdExpiresAt?: Date;
  statusHistory: AppointmentStatusHistoryEntry[];
  cancellation?: AppointmentCancellation;
  createdAt: Date;
  updatedAt: Date;
}

export type AppointmentDocument = HydratedDocument<Appointment>;

const statusHistorySchema = new Schema<AppointmentStatusHistoryEntry>(
  {
    from: { type: String, enum: APPOINTMENT_STATUSES },
    to: { type: String, required: true, enum: APPOINTMENT_STATUSES },
    changedAt: { type: Date, required: true },
    changedByUserId: { type: String, trim: true },
    reason: { type: String, trim: true },
  },
  { _id: false },
);

const cancellationSchema = new Schema<AppointmentCancellation>(
  {
    cancelledAt: { type: Date, required: true },
    cancelledByUserId: { type: String, required: true, trim: true },
    reason: { type: String, required: true, trim: true },
  },
  { _id: false },
);

function isSlotOccupyingStatus(status: AppointmentStatus): boolean {
  return (SLOT_OCCUPYING_APPOINTMENT_STATUSES as readonly string[]).includes(
    status,
  );
}

function isValidUtcDate(value: Date): boolean {
  return value instanceof Date && !Number.isNaN(value.getTime());
}

function isCanonicalDurationSuffix(value: string): boolean {
  return /^[1-9]\d*$/.test(value) && String(Number(value)) === value;
}

function isExpectedSlotKey(appointment: Appointment): boolean {
  const { slotKey, doctorId, startAt, slotDurationMinutes } = appointment;

  if (
    typeof slotKey !== "string" ||
    !doctorId ||
    !isValidUtcDate(startAt) ||
    !isPositiveInteger(slotDurationMinutes)
  ) {
    return false;
  }

  const expectedPrefix = `${String(doctorId)}:${startAt.toISOString()}:`;
  if (!slotKey.startsWith(expectedPrefix)) {
    return false;
  }

  const durationPart = slotKey.slice(expectedPrefix.length);
  return (
    isCanonicalDurationSuffix(durationPart) &&
    Number(durationPart) === slotDurationMinutes
  );
}

function hasValidDuration(appointment: Appointment): boolean {
  if (!isValidUtcDate(appointment.startAt) || !isValidUtcDate(appointment.endAt)) {
    return false;
  }

  if (!isPositiveInteger(appointment.slotDurationMinutes)) {
    return false;
  }

  return (
    appointment.endAt.getTime() - appointment.startAt.getTime() ===
    appointment.slotDurationMinutes * 60_000
  );
}

function hasConsistentStatusHistory(
  status: AppointmentStatus,
  statusHistory: AppointmentStatusHistoryEntry[],
): boolean {
  if (!Array.isArray(statusHistory) || statusHistory.length === 0) {
    return false;
  }

  return (
    statusHistory.every((entry) => {
      return (
        isValidUtcDate(entry.changedAt) &&
        typeof entry.to === "string" &&
        (APPOINTMENT_STATUSES as readonly string[]).includes(entry.to)
      );
    }) && statusHistory[statusHistory.length - 1].to === status
  );
}

function hasConsistentCancellation(appointment: Appointment): boolean {
  if (appointment.status === "cancelled") {
    return (
      !!appointment.cancellation &&
      isValidUtcDate(appointment.cancellation.cancelledAt) &&
      typeof appointment.cancellation.cancelledByUserId === "string" &&
      appointment.cancellation.cancelledByUserId.trim().length > 0 &&
      typeof appointment.cancellation.reason === "string" &&
      appointment.cancellation.reason.trim().length > 0
    );
  }

  return appointment.cancellation === undefined;
}

function hasConsistentHold(appointment: Appointment): boolean {
  if (appointment.status === "pending") {
    return isValidUtcDate(appointment.holdExpiresAt as Date);
  }

  return appointment.holdExpiresAt === undefined;
}

const appointmentSchema = new Schema<Appointment>(
  {
    slotKey: {
      type: String,
      required: true,
      immutable: true,
      trim: true,
      validate: {
        validator: function (this: unknown): boolean {
          return isExpectedSlotKey(this as Appointment);
        },
        message:
          "slotKey must be immutable and match doctorId:startAtISO:slotDurationMinutes.",
      },
    },
    patientUserId: { type: String, required: true, trim: true, immutable: true },
    doctorId: {
      type: Schema.Types.ObjectId,
      ref: "Doctor",
      required: true,
      immutable: true,
    },
    clinicId: {
      type: Schema.Types.ObjectId,
      ref: "Clinic",
      required: true,
      immutable: true,
    },
    departmentId: {
      type: Schema.Types.ObjectId,
      ref: "Department",
      required: true,
      immutable: true,
    },
    startAt: {
      type: Date,
      required: true,
      immutable: true,
      validate: {
        validator: function (this: unknown, value: Date): boolean {
          const doc = this as HydratedDocument<Appointment>;
          if (!isValidUtcDate(value)) {
            return false;
          }

          if (doc.isNew && isSlotOccupyingStatus(doc.status)) {
            return value.getTime() > Date.now();
          }

          return true;
        },
        message:
          "startAt must be a valid UTC date; new slot-occupying appointments must be scheduled in the future.",
      },
    },
    endAt: {
      type: Date,
      required: true,
      immutable: true,
      validate: {
        validator: function (this: unknown, value: Date): boolean {
          const doc = this as Appointment;
          return (
            isValidUtcDate(value) &&
            isValidUtcDate(doc.startAt) &&
            value.getTime() > doc.startAt.getTime()
          );
        },
        message: "endAt must be a valid UTC date strictly after startAt.",
      },
    },
    slotDurationMinutes: {
      type: Number,
      required: true,
      immutable: true,
      validate: {
        validator: isPositiveInteger,
        message: "slotDurationMinutes must be a positive integer.",
      },
    },
    timezone: {
      type: String,
      required: true,
      trim: true,
      immutable: true,
      validate: {
        validator: isValidTimezone,
        message: "timezone must be a valid IANA timezone.",
      },
    },
    status: {
      type: String,
      required: true,
      enum: APPOINTMENT_STATUSES,
    },
    reasonForVisit: { type: String, trim: true, maxlength: 1000 },
    consultationMode: { type: String, enum: CONSULTATION_MODES },
    fee: { type: moneySchema, required: true, immutable: true },
    paymentId: { type: Schema.Types.ObjectId, ref: "Payment" },
    holdExpiresAt: {
      type: Date,
      required: function (this: Appointment): boolean {
        return this.status === "pending";
      },
      validate: {
        validator: function (this: unknown, value: Date): boolean {
          const doc = this as HydratedDocument<Appointment>;
          if (doc.status !== "pending") {
            return value === undefined || value === null;
          }

          if (!isValidUtcDate(value)) {
            return false;
          }

          if (doc.isNew) {
            return value.getTime() > Date.now();
          }

          return true;
        },
        message:
          "holdExpiresAt is required for pending appointments, must be a future UTC date on creation, and must be absent for non-pending appointments.",
      },
    },
    statusHistory: {
      type: [statusHistorySchema],
      required: true,
      validate: {
        validator: function (
          this: unknown,
          value: AppointmentStatusHistoryEntry[],
        ): boolean {
          const doc = this as Appointment;
          if (!Array.isArray(value) || value.length === 0) {
            return false;
          }

          return hasConsistentStatusHistory(doc.status, value);
        },
        message:
          "statusHistory must contain at least one valid entry and its final to status must match the appointment status.",
      },
    },
    cancellation: {
      type: cancellationSchema,
      required: function (this: Appointment): boolean {
        return this.status === "cancelled";
      },
    },
  },
  { timestamps: true, collection: "appointments" },
);

appointmentSchema.pre("validate", function () {
  const doc = this as unknown as Appointment;

  if (!isExpectedSlotKey(doc)) {
    throw new Error(
      "slotKey must match doctorId:startAtISO:slotDurationMinutes with a canonical duration suffix.",
    );
  }

  if (!hasValidDuration(doc)) {
    throw new Error(
      "endAt must equal startAt plus slotDurationMinutes in milliseconds.",
    );
  }

  if (!hasConsistentStatusHistory(doc.status, doc.statusHistory)) {
    throw new Error(
      "statusHistory must be valid and its final to status must match the appointment status.",
    );
  }

  if (!hasConsistentCancellation(doc)) {
    throw new Error(
      "Cancellation metadata is required for cancelled appointments and must be absent otherwise.",
    );
  }

  if (!hasConsistentHold(doc)) {
    throw new Error(
      "holdExpiresAt is required for pending appointments and must be absent for non-pending appointments.",
    );
  }
});

// Critical appointment fields must be mutated through controlled service-layer
// document operations (load, validate transition/invariants, save) rather than
// direct query updates. Non-critical fields (e.g. paymentId, reasonForVisit,
// consultationMode) may still be updated via query when appropriate.
const BLOCKED_QUERY_UPDATE_FIELDS = new Set([
  "slotKey",
  "doctorId",
  "patientUserId",
  "clinicId",
  "departmentId",
  "startAt",
  "endAt",
  "timezone",
  "slotDurationMinutes",
  "fee",
  "status",
  "statusHistory",
  "cancellation",
  "holdExpiresAt",
  "createdAt",
]);

function collectUpdateKeys(update: unknown): string[] {
  if (Array.isArray(update)) {
    throw new Error(
      "Pipeline updates are not allowed for appointments. Use controlled service-layer document operations.",
    );
  }

  if (!update || typeof update !== "object") {
    return [];
  }

  const record = update as Record<string, unknown>;
  const keys: string[] = [];

  for (const [key, value] of Object.entries(record)) {
    if (key.startsWith("$")) {
      if (value && typeof value === "object" && !Array.isArray(value)) {
        keys.push(...Object.keys(value as Record<string, unknown>));
      }
      continue;
    }

    keys.push(key);
  }

  return keys;
}

function isBlockedUpdatePath(path: string): boolean {
  const root = path.split(".")[0];
  return BLOCKED_QUERY_UPDATE_FIELDS.has(root);
}

appointmentSchema.pre(
  ["updateOne", "updateMany", "findOneAndUpdate", "replaceOne", "findOneAndReplace"],
  function (this: unknown) {
    const query = this as { getUpdate?: () => unknown };
    const update = query.getUpdate?.();
    const keys = collectUpdateKeys(update);
    const blocked = keys.filter(isBlockedUpdatePath);

    if (blocked.length > 0) {
      throw new Error(
        `Direct query updates are not allowed for critical appointment fields (${blocked.join(", ")}). Use controlled service-layer document operations.`,
      );
    }
  },
);

appointmentSchema.index(
  { slotKey: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: { $in: [...SLOT_OCCUPYING_APPOINTMENT_STATUSES] },
    },
  },
);
appointmentSchema.index({ doctorId: 1, startAt: 1 });
appointmentSchema.index({ patientUserId: 1, startAt: 1 });
appointmentSchema.index({ clinicId: 1, startAt: 1 });
appointmentSchema.index({ departmentId: 1, startAt: 1 });
appointmentSchema.index({ status: 1, startAt: 1 });
appointmentSchema.index({ paymentId: 1 });
appointmentSchema.index(
  { holdExpiresAt: 1 },
  { partialFilterExpression: { status: "pending" } },
);

export const AppointmentModel = model<Appointment>(
  "Appointment",
  appointmentSchema,
);
