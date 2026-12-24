import type { Metadata } from "next";
import { Suspense } from "react";
import { AppointmentDetail } from "@/components/appointments/appointment-detail";

export const metadata: Metadata = {
  title: "Appointment details | FastMed",
  description: "View and manage an individual FastMed appointment.",
};

export default function AppointmentDetailsPage({
  params,
}: {
  params: Promise<{ appointmentId: string }>;
}) {
  return (
    <main className="flex-1 bg-background px-4 py-8 text-foreground sm:px-6 sm:py-10">
      <div className="mx-auto w-full max-w-4xl">
        <div className="mb-6">
          <p className="text-sm font-semibold tracking-wide text-muted-foreground">Scheduling</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">Appointment details</h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground sm:text-base">
            Review appointment details, status history, and available actions.
          </p>
        </div>

        <Suspense
          fallback={
            <div className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground shadow-sm">
              Loading appointment details...
            </div>
          }
        >
          <AppointmentDetailsContent params={params} />
        </Suspense>
      </div>
    </main>
  );
}

async function AppointmentDetailsContent({
  params,
}: {
  params: Promise<{ appointmentId: string }>;
}) {
  const { appointmentId } = await params;
  return <AppointmentDetail appointmentId={appointmentId} />;
}
