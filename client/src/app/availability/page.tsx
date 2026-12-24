import type { Metadata } from "next";
import { AvailabilityManager } from "@/components/appointments/availability-manager";

export const metadata: Metadata = {
  title: "Your availability | FastMed",
  description: "Manage your recurring schedule, leave, blocked slots, and additional slots in FastMed.",
};

export default function AvailabilityPage() {
  return (
    <main className="flex-1 bg-background px-4 py-8 text-foreground sm:px-6 sm:py-10">
      <div className="mx-auto w-full max-w-6xl">
        <div className="mb-6">
          <p className="text-sm font-semibold tracking-wide text-muted-foreground">Doctor schedule</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">Your availability</h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground sm:text-base">
            Define recurring clinic hours and date-specific exceptions. Slot generation follows the
            precedence of clinic holidays, leave, blocked slots, additional slots, and recurring rules.
          </p>
        </div>

        <AvailabilityManager />
      </div>
    </main>
  );
}
