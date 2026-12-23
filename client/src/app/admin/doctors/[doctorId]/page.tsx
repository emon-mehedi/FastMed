import type { Metadata } from "next";
import { Suspense } from "react";
import { DoctorDetailManager } from "@/components/admin/doctor-detail-manager";

export const metadata: Metadata = {
  title: "Doctor details | FastMed",
  description: "View and manage a doctor profile in FastMed.",
};

async function DoctorDetailsContent({ params }: { params: Promise<{ doctorId: string }> }) {
  const { doctorId } = await params;
  return <DoctorDetailManager doctorId={doctorId} />;
}

export default function AdminDoctorDetailsPage({
  params,
}: {
  params: Promise<{ doctorId: string }>;
}) {
  return (
    <main className="flex-1 bg-background px-4 py-8 text-foreground sm:px-6 sm:py-10">
      <div className="mx-auto w-full max-w-6xl">
        <div className="mb-6">
          <p className="text-sm font-semibold tracking-wide text-muted-foreground">Administration</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">Doctor details</h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground sm:text-base">
            Review a doctor profile, edit professional information and assignments, manage active status, or explicitly
            retry incomplete role promotion. Only administrators can make changes.
          </p>
        </div>

        <Suspense
          fallback={
            <div className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground shadow-sm">
              Loading doctor manager...
            </div>
          }
        >
          <DoctorDetailsContent params={params} />
        </Suspense>
      </div>
    </main>
  );
}
