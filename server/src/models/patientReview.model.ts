import { model, Schema, Types, type HydratedDocument } from "mongoose";

export const PATIENT_REVIEW_STATUSES = ["pending", "published", "hidden"] as const;
export type PatientReviewStatus = (typeof PATIENT_REVIEW_STATUSES)[number];

export interface PatientReview {
  appointmentId: Types.ObjectId;
  doctorId: Types.ObjectId;
  patientUserId: string;
  rating: number;
  comment?: string;
  status: PatientReviewStatus;
  submittedAt: Date;
  publishedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export type PatientReviewDocument = HydratedDocument<PatientReview>;

function isValidUtcDate(value: Date): boolean {
  return value instanceof Date && !Number.isNaN(value.getTime());
}

function isRating(value: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= 5;
}

const patientReviewSchema = new Schema<PatientReview>(
  {
    appointmentId: {
      type: Schema.Types.ObjectId,
      ref: "Appointment",
      required: true,
    },
    doctorId: { type: Schema.Types.ObjectId, ref: "Doctor", required: true },
    patientUserId: { type: String, required: true, trim: true },
    rating: {
      type: Number,
      required: true,
      validate: {
        validator: isRating,
        message: "rating must be an integer from 1 to 5.",
      },
    },
    comment: { type: String, trim: true, maxlength: 2000 },
    status: { type: String, required: true, enum: PATIENT_REVIEW_STATUSES },
    submittedAt: {
      type: Date,
      required: true,
      validate: {
        validator: isValidUtcDate,
        message: "submittedAt must be a valid UTC date.",
      },
    },
    publishedAt: {
      type: Date,
      required: function (this: PatientReview): boolean {
        return this.status === "published";
      },
      validate: {
        validator: function (this: PatientReview, value: Date): boolean {
          if (value === undefined || value === null) {
            return this.status !== "published";
          }
          return isValidUtcDate(value);
        },
        message:
          "publishedAt must be a valid UTC date and is required when status is published.",
      },
    },
  },
  { timestamps: true, collection: "patientReviews" },
);

patientReviewSchema.index({ appointmentId: 1 }, { unique: true });
patientReviewSchema.index({ doctorId: 1, status: 1, submittedAt: 1 });
patientReviewSchema.index({ patientUserId: 1, submittedAt: 1 });
patientReviewSchema.index({ status: 1, submittedAt: 1 });

export const PatientReviewModel = model<PatientReview>(
  "PatientReview",
  patientReviewSchema,
);
