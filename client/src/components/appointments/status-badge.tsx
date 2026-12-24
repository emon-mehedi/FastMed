import { STATUS_LABELS, STATUS_TONES } from "@/lib/appointment-form";
import type { AppointmentStatus } from "@/lib/appointment-api";

export function StatusBadge({ status }: { status: AppointmentStatus }) {
  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_TONES[status]}`}
    >
      {STATUS_LABELS[status]}
    </span>
  );
}
