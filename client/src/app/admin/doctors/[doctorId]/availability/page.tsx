import type { Metadata } from "next";
import { Suspense } from "react";
import { AvailabilityManager } from "@/components/appointments/availability-manager";

export const metadata: Metadata = {
  title: "Doctor availability | FastMed",
  description: "Manage a doctor's recurring schedule and date exceptions in FastMed.",
};

export default function AdminDoctorAvailabilityPage({
  params,
}: {
  params: Promise<{ doctorId: string }>;
}) {
  return (
    <main className="flex-1 bg-background px-4 py-8 text-foreground sm:px-6 sm:py-10">
      <div className="mx-auto w-full max-w-6xl">
        <div className="mb-6">
          <p className="text-sm font-semibold tracking-wide text-muted-foreground">Administration</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">Doctor availability</h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground sm:text-base">
            Manage recurring schedules, leave, blocked slots, and additional slots for this doctor.
            Only administrators can make changes.
          </p>
        </div>

        <Suspense
          fallback={
            <div className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground shadow-sm">
              Loading doctor availability...
            </div>
          }
        >
          <AdminDoctorAvailabilityContent params={params} />
        </Suspense>
      </div>
    </main>
  );
}

async function AdminDoctorAvailabilityContent({
  params,
}: {
  params: Promise<{ doctorId: string }>;
}) {
  const { doctorId } = await params;
  return <AvailabilityManager doctorId={doctorId} />;
}
