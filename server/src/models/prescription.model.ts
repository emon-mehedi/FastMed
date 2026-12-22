import { model, Schema, Types, type HydratedDocument } from "mongoose";
import { isNonNegativeInteger } from "./shared";

export const PRESCRIPTION_STATUSES = ["active", "cancelled", "expired"] as const;
export type PrescriptionStatus = (typeof PRESCRIPTION_STATUSES)[number];

export interface PrescriptionMedication {
  name: string;
  dosage: string;
  frequency: string;
  durationDays: number;
  quantity: number;
  instructions: string;
  refillsAllowed?: number;
}

export interface Prescription {
  appointmentId: Types.ObjectId;
  patientUserId: string;
  doctorId: Types.ObjectId;
  clinicId?: Types.ObjectId;
  medications: PrescriptionMedication[];
  issuedAt: Date;
  expiresAt?: Date;
  status: PrescriptionStatus;
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

export type PrescriptionDocument = HydratedDocument<Prescription>;

function isValidUtcDate(value: Date): boolean {
  return value instanceof Date && !Number.isNaN(value.getTime());
}

const medicationSchema = new Schema<PrescriptionMedication>(
  {
    name: { type: String, required: true, trim: true },
    dosage: { type: String, required: true, trim: true },
    frequency: { type: String, required: true, trim: true },
    durationDays: {
      type: Number,
      required: true,
      validate: {
        validator: isNonNegativeInteger,
        message: "durationDays must be a non-negative integer.",
      },
    },
    quantity: {
      type: Number,
      required: true,
      validate: {
        validator: isNonNegativeInteger,
        message: "quantity must be a non-negative integer.",
      },
    },
    instructions: { type: String, required: true, trim: true },
    refillsAllowed: {
      type: Number,
      validate: {
        validator: isNonNegativeInteger,
        message: "refillsAllowed must be a non-negative integer.",
      },
    },
  },
  { _id: false },
);

const prescriptionSchema = new Schema<Prescription>(
  {
    appointmentId: {
      type: Schema.Types.ObjectId,
      ref: "Appointment",
      required: true,
    },
    patientUserId: { type: String, required: true, trim: true },
    doctorId: { type: Schema.Types.ObjectId, ref: "Doctor", required: true },
    clinicId: { type: Schema.Types.ObjectId, ref: "Clinic" },
    medications: {
      type: [medicationSchema],
      required: true,
      validate: {
        validator: (value: PrescriptionMedication[]) =>
          Array.isArray(value) && value.length > 0,
        message: "medications must contain at least one medication.",
      },
    },
    issuedAt: {
      type: Date,
      required: true,
      validate: {
        validator: (value: Date) =>
          isValidUtcDate(value) && value.getTime() <= Date.now(),
        message: "issuedAt must be a valid UTC date and cannot be in the future.",
      },
    },
    expiresAt: {
      type: Date,
      validate: {
        validator: function (this: Prescription, value: Date): boolean {
          if (value === undefined || value === null) {
            return true;
          }
          return isValidUtcDate(value) && isValidUtcDate(this.issuedAt) && value.getTime() > this.issuedAt.getTime();
        },
        message: "expiresAt must be a valid UTC date after issuedAt.",
      },
    },
    status: { type: String, required: true, enum: PRESCRIPTION_STATUSES },
    notes: { type: String, trim: true, maxlength: 2000 },
  },
  { timestamps: true, collection: "prescriptions" },
);

prescriptionSchema.index({ appointmentId: 1 }, { unique: true });
prescriptionSchema.index({ patientUserId: 1, issuedAt: 1 });
prescriptionSchema.index({ doctorId: 1, issuedAt: 1 });
prescriptionSchema.index({ status: 1, expiresAt: 1 });

export const PrescriptionModel = model<Prescription>(
  "Prescription",
  prescriptionSchema,
);
