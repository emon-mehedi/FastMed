import { model, Schema, Types, type HydratedDocument } from "mongoose";
import { moneySchema, type Money } from "./shared";

export const PAYMENT_TRANSACTION_PROVIDERS = ["stripe"] as const;
export type PaymentTransactionProvider =
  (typeof PAYMENT_TRANSACTION_PROVIDERS)[number];

export interface PaymentTransaction {
  paymentId: Types.ObjectId;
  provider: PaymentTransactionProvider;
  providerEventId?: string;
  type: string;
  status: string;
  amount: Money;
  occurredAt: Date;
  payloadSummary?: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

export type PaymentTransactionDocument = HydratedDocument<PaymentTransaction>;

function isValidUtcDate(value: Date): boolean {
  return value instanceof Date && !Number.isNaN(value.getTime());
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeOptionalIdentifier(value: unknown): string | undefined {
  if (value == null) {
    return undefined;
  }

  const normalized = String(value).trim();
  return normalized === "" ? undefined : normalized;
}

const paymentTransactionSchema = new Schema<PaymentTransaction>(
  {
    paymentId: { type: Schema.Types.ObjectId, ref: "Payment", required: true },
    provider: {
      type: String,
      required: true,
      enum: PAYMENT_TRANSACTION_PROVIDERS,
    },
    providerEventId: {
      type: String,
      trim: true,
      set: normalizeOptionalIdentifier,
    },
    type: { type: String, required: true, trim: true },
    status: { type: String, required: true, trim: true },
    amount: { type: moneySchema, required: true },
    occurredAt: {
      type: Date,
      required: true,
      validate: {
        validator: isValidUtcDate,
        message: "occurredAt must be a valid UTC date.",
      },
    },
    payloadSummary: {
      type: Schema.Types.Mixed,
      validate: {
        validator: (value: unknown) =>
          value === undefined || isPlainObject(value),
        message: "payloadSummary must be a plain object when provided.",
      },
    },
  },
  { timestamps: true, collection: "paymentTransactions" },
);

paymentTransactionSchema.index(
  { provider: 1, providerEventId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      providerEventId: { $exists: true, $type: "string", $gt: "" },
    },
  },
);
paymentTransactionSchema.index({ paymentId: 1, createdAt: 1 });
paymentTransactionSchema.index({ status: 1, createdAt: 1 });
paymentTransactionSchema.index({ occurredAt: 1 });

export const PaymentTransactionModel = model<PaymentTransaction>(
  "PaymentTransaction",
  paymentTransactionSchema,
);
