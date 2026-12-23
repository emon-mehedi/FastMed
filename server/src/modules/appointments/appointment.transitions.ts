import type { AppointmentStatus } from "../../models/appointment.model";
import type { AppRole } from "../../types/auth";
import { HttpError } from "../../utils/httpError";

export type TransitionActor = AppRole | "system";

/**
 * Allowed transitions from the database schema status semantics.
 * Historical statuses are terminal; `in_progress` cannot be cancelled without
 * an approved exception workflow, which does not exist in this milestone.
 */
const ALLOWED_TRANSITIONS: Record<
  AppointmentStatus,
  Partial<Record<AppointmentStatus, readonly TransitionActor[]>>
> = {
  pending: {
    confirmed: ["doctor", "admin"],
    cancelled: ["patient", "doctor", "admin", "system"],
  },
  confirmed: {
    in_progress: ["doctor", "admin"],
    cancelled: ["patient", "doctor", "admin"],
    no_show: ["doctor", "admin"],
  },
  in_progress: {
    completed: ["doctor", "admin"],
  },
  completed: {},
  cancelled: {},
  no_show: {},
};

const DEFAULT_REASONS: Record<AppointmentStatus, string> = {
  pending: "booking_created",
  confirmed: "booking_confirmed",
  in_progress: "consultation_started",
  completed: "consultation_completed",
  cancelled: "cancelled",
  no_show: "no_show_recorded",
};

export function isAllowedTransition(
  from: AppointmentStatus,
  to: AppointmentStatus,
  actor: TransitionActor,
): boolean {
  return (ALLOWED_TRANSITIONS[from][to] ?? []).includes(actor);
}

export function canTransitionTo(from: AppointmentStatus, to: AppointmentStatus): boolean {
  return Object.prototype.hasOwnProperty.call(ALLOWED_TRANSITIONS[from], to);
}

export function assertTransitionAllowed(
  from: AppointmentStatus,
  to: AppointmentStatus,
  actor: TransitionActor,
): void {
  if (!canTransitionTo(from, to)) {
    throw new HttpError(409, `Cannot change appointment status from '${from}' to '${to}'.`);
  }
  if (!isAllowedTransition(from, to, actor)) {
    throw new HttpError(403, "You do not have permission to perform this status transition.");
  }
}

export function resolveTransitionReason(
  to: AppointmentStatus,
  providedReason: string | undefined,
  actor: TransitionActor,
): string {
  if (providedReason) return providedReason;
  if (to === "cancelled" && actor !== "system") {
    return `cancelled_by_${actor}`;
  }
  return DEFAULT_REASONS[to];
}
