import mongoose, { Types, type ClientSession } from "mongoose";
import {
  AppointmentModel,
  type AppointmentDocument,
  type AppointmentStatus,
} from "../../models/appointment.model";

const EXPIRED_HOLD_REASON = "hold_expired";
const SYSTEM_ACTOR = "system";
const DEFAULT_BATCH_LIMIT = 100;

interface TransitionContext {
  to: AppointmentStatus;
  actorUserId: string;
  reason: string;
  changedAt: Date;
}

/**
 * Controlled document mutation: does not use direct query updates, so the
 * AppointmentModel pre-validate invariants and query-update guard are respected.
 */
export function applyAppointmentTransition(
  appointment: AppointmentDocument,
  context: TransitionContext,
): void {
  const from = appointment.status;
  appointment.status = context.to;
  appointment.statusHistory.push({
    ...(from ? { from } : {}),
    to: context.to,
    changedAt: context.changedAt,
    changedByUserId: context.actorUserId,
    reason: context.reason,
  });

  if (context.to === "cancelled") {
    appointment.cancellation = {
      cancelledAt: context.changedAt,
      cancelledByUserId: context.actorUserId,
      reason: context.reason,
    };
  } else {
    appointment.cancellation = undefined;
  }

  if (context.to === "pending") {
    // Callers setting a new pending hold must assign holdExpiresAt explicitly.
  } else {
    appointment.holdExpiresAt = undefined;
  }
}

export interface ExpireHoldsOptions {
  now?: Date;
  doctorId?: string;
  slotKey?: string;
  batchLimit?: number;
  session?: ClientSession;
}

export interface ExpireHoldsResult {
  expired: number;
  skipped: number;
}

function holdFilter(options: ExpireHoldsOptions, now: Date): Record<string, unknown> {
  return {
    status: "pending",
    holdExpiresAt: { $lte: now },
    ...(options.doctorId ? { doctorId: new Types.ObjectId(options.doctorId) } : {}),
    ...(options.slotKey ? { slotKey: options.slotKey } : {}),
  };
}

function isTransactionUnavailableError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const record = error as { code?: unknown; message?: unknown };
  if (record.code === 20 || record.code === 72) return true;
  return (
    typeof record.message === "string" &&
    (record.message.includes("Transaction numbers are only allowed on a replica set member or mongos") ||
      record.message.includes("Transaction not started") ||
      record.message.includes("TransactionCoordinator"))
  );
}

async function loadFreshPendingHold(
  id: unknown,
  now: Date,
  session?: ClientSession,
): Promise<AppointmentDocument | null> {
  const query = AppointmentModel.findOne({
    _id: id as Types.ObjectId,
    status: "pending",
    holdExpiresAt: { $lte: now },
  });
  if (session) query.session(session);
  return query.exec();
}

async function expireBatch(
  options: ExpireHoldsOptions,
  now: Date,
  session?: ClientSession,
): Promise<ExpireHoldsResult> {
  const batchLimit = Math.min(Math.max(options.batchLimit ?? DEFAULT_BATCH_LIMIT, 1), 500);
  const candidatesQuery = AppointmentModel.find(holdFilter(options, now))
    .select({ _id: 1 })
    .sort({ holdExpiresAt: 1 })
    .limit(batchLimit);
  if (session) candidatesQuery.session(session);
  const candidates = await candidatesQuery.exec();

  let expired = 0;
  let skipped = 0;

  for (const candidate of candidates) {
    const appointment = await loadFreshPendingHold(candidate._id, now, session);
    if (!appointment) {
      skipped += 1;
      continue;
    }

    applyAppointmentTransition(appointment, {
      to: "cancelled",
      actorUserId: SYSTEM_ACTOR,
      reason: EXPIRED_HOLD_REASON,
      changedAt: now,
    });
    await appointment.save(session ? { session } : {});
    expired += 1;
  }

  return { expired, skipped };
}

/**
 * Idempotently cancels pending appointments whose hold has expired, releasing
 * their slot from the slot-occupying unique partial index.
 *
 * Uses a controlled document transition (never a direct query update). When
 * MongoDB transactions are available, the batch runs inside a transaction so
 * concurrent expiration workers cannot append duplicate history entries. When
 * transactions are unavailable, each document is re-read with a pending+expired
 * filter before saving; the unique partial slotKey index remains the final
 * double-booking safeguard.
 */
export async function expireExpiredHolds(
  options: ExpireHoldsOptions = {},
): Promise<ExpireHoldsResult> {
  const now = options.now ?? new Date();

  if (options.session) {
    return expireBatch(options, now, options.session);
  }

  const session = await mongoose.startSession();
  try {
    let result: ExpireHoldsResult = { expired: 0, skipped: 0 };
    await session.withTransaction(async () => {
      result = await expireBatch(options, now, session);
    });
    return result;
  } catch (error) {
    if (!isTransactionUnavailableError(error)) {
      throw error;
    }
    return expireBatch(options, now);
  } finally {
    await session.endSession();
  }
}

export const APPOINTMENT_HOLD_EXPIRED_REASON = EXPIRED_HOLD_REASON;
