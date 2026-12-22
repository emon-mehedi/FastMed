import { model, Schema, Types, type HydratedDocument } from "mongoose";

export const DOCTOR_NOTE_SENSITIVITIES = ["normal", "restricted"] as const;
export type DoctorNoteSensitivity = (typeof DOCTOR_NOTE_SENSITIVITIES)[number];

export interface DoctorNote {
  appointmentId: Types.ObjectId;
  doctorId: Types.ObjectId;
  patientUserId: string;
  clinicalNotes: string;
  visitSummary?: string;
  diagnosisCodes?: string[];
  followUpInstructions?: string;
  followUpAt?: Date;
  sensitivity: DoctorNoteSensitivity;
  createdAt: Date;
  updatedAt: Date;
}

export type DoctorNoteDocument = HydratedDocument<DoctorNote>;

function isValidUtcDate(value: Date): boolean {
  return value instanceof Date && !Number.isNaN(value.getTime());
}

const doctorNoteSchema = new Schema<DoctorNote>(
  {
    appointmentId: {
      type: Schema.Types.ObjectId,
      ref: "Appointment",
      required: true,
    },
    doctorId: { type: Schema.Types.ObjectId, ref: "Doctor", required: true },
    patientUserId: { type: String, required: true, trim: true },
    clinicalNotes: { type: String, required: true, trim: true, maxlength: 10000 },
    visitSummary: { type: String, trim: true, maxlength: 2000 },
    diagnosisCodes: {
      type: [{ type: String, trim: true }],
      default: undefined,
    },
    followUpInstructions: { type: String, trim: true, maxlength: 2000 },
    followUpAt: {
      type: Date,
      validate: {
        validator: (value: Date) =>
          value === undefined || value === null || isValidUtcDate(value),
        message: "followUpAt must be a valid UTC date.",
      },
    },
    sensitivity: {
      type: String,
      required: true,
      enum: DOCTOR_NOTE_SENSITIVITIES,
      default: "normal",
    },
  },
  { timestamps: true, collection: "doctorNotes" },
);

doctorNoteSchema.index({ appointmentId: 1 }, { unique: true });
doctorNoteSchema.index({ doctorId: 1, createdAt: 1 });
doctorNoteSchema.index({ patientUserId: 1, createdAt: 1 });
doctorNoteSchema.index({ sensitivity: 1 });

export const DoctorNoteModel = model<DoctorNote>(
  "DoctorNote",
  doctorNoteSchema,
);
