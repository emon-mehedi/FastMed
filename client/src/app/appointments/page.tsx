import type { Metadata } from "next";
import { AppointmentsDashboard } from "@/components/appointments/appointments-dashboard";

export const metadata: Metadata = {
  title: "Appointments | FastMed",
  description: "View and manage your FastMed appointments.",
};

export default function AppointmentsPage() {
  return (
    <main className="flex-1 bg-background px-4 py-8 text-foreground sm:px-6 sm:py-10">
      <div className="mx-auto w-full max-w-6xl">
        <div className="mb-6">
          <p className="text-sm font-semibold tracking-wide text-muted-foreground">Scheduling</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">Appointments</h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground sm:text-base">
            Book, reschedule, cancel, and track appointment status. Access is scoped to your role by
            the server.
          </p>
        </div>

        <AppointmentsDashboard />
      </div>
    </main>
  );
}
