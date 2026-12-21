import { model, Schema, Types, type HydratedDocument } from "mongoose";
import {
  isValidCountryCode,
  isValidHttpsUrl,
  isNonNegativeInteger,
  isPositiveInteger,
  moneySchema,
  type Money,
} from "./shared";

export interface ClinicAssignment {
  clinicId: Types.ObjectId;
  departmentIds: Types.ObjectId[];
  primary: boolean;
  isActive: boolean;
  effectiveFrom?: Date;
  effectiveTo?: Date;
}

export interface Qualification {
  degree: string;
  institution: string;
  year: number;
  documentUrl?: string;
}

export interface Doctor {
  userId: string;
  licenseNumber: string;
  licenseCountry: string;
  clinicAssignments: ClinicAssignment[];
  qualifications?: Qualification[];
  bio?: string;
  yearsOfExperience?: number;
  consultationFee: Money;
  slotDurationMinutes: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export type DoctorDocument = HydratedDocument<Doctor>;

const clinicAssignmentSchema = new Schema<ClinicAssignment>(
  {
    clinicId: { type: Schema.Types.ObjectId, ref: "Clinic", required: true },
    departmentIds: {
      type: [{ type: Schema.Types.ObjectId, ref: "Department" }],
      required: true,
      validate: {
        validator: (value: Types.ObjectId[]) => value.length > 0,
        message: "departmentIds must contain at least one department.",
      },
    },
    primary: { type: Boolean, required: true },
    isActive: { type: Boolean, required: true, default: true },
    effectiveFrom: { type: Date },
    effectiveTo: { type: Date },
  },
  { _id: false },
);

const qualificationSchema = new Schema<Qualification>(
  {
    degree: { type: String, required: true, trim: true },
    institution: { type: String, required: true, trim: true },
    year: {
      type: Number,
      required: true,
      validate: {
        validator: (value: number) =>
          Number.isInteger(value) &&
          value >= 1000 &&
          value <= new Date().getUTCFullYear(),
        message: "year must be a 4-digit integer not in the future.",
      },
    },
    documentUrl: {
      type: String,
      trim: true,
      validate: {
        validator: isValidHttpsUrl,
        message: "documentUrl must be an HTTPS URL.",
      },
    },
  },
  { _id: false },
);

const doctorSchema = new Schema<Doctor>(
  {
    userId: { type: String, required: true, trim: true },
    licenseNumber: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 64,
    },
    licenseCountry: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      validate: {
        validator: isValidCountryCode,
        message: "licenseCountry must be an ISO 3166-1 alpha-2 code.",
      },
    },
    clinicAssignments: {
      type: [clinicAssignmentSchema],
      required: true,
      validate: {
        validator: (assignments: ClinicAssignment[]) => {
          if (!Array.isArray(assignments) || assignments.length === 0) {
            return false;
          }

          const clinicIds = new Set<string>();
          let activePrimaryCount = 0;

          for (const assignment of assignments) {
            const clinicId = String(assignment.clinicId);
            if (clinicIds.has(clinicId)) {
              return false;
            }
            clinicIds.add(clinicId);

            if (assignment.primary && assignment.isActive !== false) {
              activePrimaryCount += 1;
            }

            if (
              assignment.effectiveFrom &&
              assignment.effectiveTo &&
              assignment.effectiveTo <= assignment.effectiveFrom
            ) {
              return false;
            }
          }

          return activePrimaryCount <= 1;
        },
        message:
          "clinicAssignments must contain unique clinic ids, at most one active primary assignment, and valid effective date ranges.",
      },
    },
    qualifications: { type: [qualificationSchema], default: [] },
    bio: { type: String, trim: true, maxlength: 2000 },
    yearsOfExperience: {
      type: Number,
      validate: {
        validator: isNonNegativeInteger,
        message: "yearsOfExperience must be a non-negative integer.",
      },
    },
    consultationFee: { type: moneySchema, required: true },
    slotDurationMinutes: {
      type: Number,
      required: true,
      validate: {
        validator: isPositiveInteger,
        message: "slotDurationMinutes must be a positive integer.",
      },
    },
    isActive: { type: Boolean, required: true, default: true },
  },
  { timestamps: true, collection: "doctors" },
);

doctorSchema.index({ userId: 1 }, { unique: true });
doctorSchema.index({ licenseNumber: 1, licenseCountry: 1 }, { unique: true });
doctorSchema.index({ "clinicAssignments.clinicId": 1 });
doctorSchema.index({ "clinicAssignments.departmentIds": 1 });
doctorSchema.index({ isActive: 1 });
doctorSchema.index({ createdAt: 1 });

export const DoctorModel = model<Doctor>("Doctor", doctorSchema);
