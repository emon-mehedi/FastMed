import { model, Schema, Types, type HydratedDocument } from "mongoose";
import { moneySchema, type Money } from "./shared";

export const PAYMENT_STATUSES = [
  "pending",
  "requires_payment_method",
  "succeeded",
  "failed",
  "canceled",
  "refunded",
  "partially_refunded",
] as const;

export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export interface Payment {
  appointmentId: Types.ObjectId;
  patientUserId: string;
  doctorId: Types.ObjectId;
  clinicId: Types.ObjectId;
  stripePaymentIntentId?: string;
  amount: Money;
  feeAmount?: Money;
  refundedAmount: Money;
  status: PaymentStatus;
  paidAt?: Date;
  failureReason?: string;
  createdAt: Date;
  updatedAt: Date;
}

export type PaymentDocument = HydratedDocument<Payment>;

function isValidUtcDate(value: Date): boolean {
  return value instanceof Date && !Number.isNaN(value.getTime());
}

function sameCurrency(a: Money, b: Money): boolean {
  return a.currency === b.currency;
}

function normalizeOptionalIdentifier(value: unknown): string | undefined {
  if (value == null) {
    return undefined;
  }

  const normalized = String(value).trim();
  return normalized === "" ? undefined : normalized;
}

const paymentSchema = new Schema<Payment>(
  {
    appointmentId: {
      type: Schema.Types.ObjectId,
      ref: "Appointment",
      required: true,
    },
    patientUserId: { type: String, required: true, trim: true },
    doctorId: { type: Schema.Types.ObjectId, ref: "Doctor", required: true },
    clinicId: { type: Schema.Types.ObjectId, ref: "Clinic", required: true },
    stripePaymentIntentId: {
      type: String,
      trim: true,
      set: normalizeOptionalIdentifier,
    },
    amount: { type: moneySchema, required: true },
    feeAmount: { type: moneySchema },
    refundedAmount: { type: moneySchema, required: true },
    status: { type: String, required: true, enum: PAYMENT_STATUSES },
    paidAt: { type: Date },
    failureReason: { type: String, trim: true },
  },
  { timestamps: true, collection: "payments" },
);

paymentSchema.pre("validate", function () {
  const doc = this as unknown as Payment;

  if (doc.amount && doc.refundedAmount == null) {
    // Schema states "Default zero"; default currency follows amount.
    (doc as unknown as { refundedAmount: Money }).refundedAmount = {
      minor: 0,
      currency: doc.amount.currency,
    };
  }

  if (!doc.amount || !doc.refundedAmount) {
    return;
  }

  if (!sameCurrency(doc.amount, doc.refundedAmount)) {
    throw new Error("refundedAmount.currency must match amount.currency.");
  }

  if (
    Number.isInteger(doc.amount.minor) &&
    Number.isInteger(doc.refundedAmount.minor) &&
    doc.amount.minor >= 0 &&
    doc.refundedAmount.minor > doc.amount.minor
  ) {
    throw new Error("refundedAmount cannot exceed amount.");
  }

  if (doc.feeAmount && !sameCurrency(doc.amount, doc.feeAmount)) {
    throw new Error("feeAmount.currency must match amount.currency.");
  }

  if (
    doc.feeAmount &&
    Number.isInteger(doc.amount.minor) &&
    Number.isInteger(doc.feeAmount.minor) &&
    doc.amount.minor >= 0 &&
    doc.feeAmount.minor > doc.amount.minor
  ) {
    throw new Error("feeAmount cannot exceed amount.");
  }

  if (doc.paidAt !== undefined && !isValidUtcDate(doc.paidAt)) {
    throw new Error("paidAt must be a valid UTC date.");
  }

  const refundedMinor = doc.refundedAmount.minor;

  if (doc.status === "refunded") {
    if (refundedMinor !== doc.amount.minor) {
      throw new Error("refunded status requires refundedAmount to equal amount.");
    }
  }

  if (doc.status === "partially_refunded") {
    if (refundedMinor <= 0 || refundedMinor >= doc.amount.minor) {
      throw new Error(
        "partially_refunded status requires refundedAmount greater than zero and less than amount.",
      );
    }
  }

  if (
    doc.status !== "refunded" &&
    doc.status !== "partially_refunded" &&
    refundedMinor !== 0
  ) {
    throw new Error(
      "refundedAmount must be zero unless status is refunded or partially_refunded.",
    );
  }

  if (
    (doc.status === "succeeded" ||
      doc.status === "refunded" ||
      doc.status === "partially_refunded") &&
    !isValidUtcDate(doc.paidAt as Date)
  ) {
    throw new Error("paidAt is required when payment status is succeeded, refunded, or partially_refunded.");
  }
});

paymentSchema.index({ appointmentId: 1 }, { unique: true });
paymentSchema.index(
  { stripePaymentIntentId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      stripePaymentIntentId: { $exists: true, $type: "string", $gt: "" },
    },
  },
);
paymentSchema.index({ status: 1, paidAt: 1 });
paymentSchema.index({ patientUserId: 1, createdAt: 1 });
paymentSchema.index({ doctorId: 1, paidAt: 1 });
paymentSchema.index({ clinicId: 1, paidAt: 1 });

export const PaymentModel = model<Payment>("Payment", paymentSchema);
