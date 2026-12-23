import { env } from "../../config/env";
import { getDatabaseStatus } from "../../config/database";
import { expireExpiredHolds } from "./holdExpiry";

const DEFAULT_BATCH_LIMIT = 500;

let timer: NodeJS.Timeout | undefined;

/**
 * Starts the pending-hold expiry scheduler. The job is idempotent and safe
 * to call repeatedly; each tick only processes holds whose
 * `holdExpiresAt` is at or before now.
 */
export function startHoldExpiryScheduler(): void {
  if (timer) return;

  timer = setInterval(() => {
    if (getDatabaseStatus() !== "connected") {
      return;
    }

    expireExpiredHolds({ batchLimit: DEFAULT_BATCH_LIMIT }).catch((error) => {
      console.error("Appointment hold expiry job failed.", {
        event: "appointment.hold_expiry_job_failed",
        ...(error instanceof Error ? { message: error.message } : { message: String(error) }),
      });
    });
  }, env.appointmentHoldCheckIntervalMs);
}

export function stopHoldExpiryScheduler(): void {
  if (timer) {
    clearInterval(timer);
    timer = undefined;
  }
}
