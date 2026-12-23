import type { Metadata } from "next";
import { Suspense } from "react";
import { DepartmentsManager } from "@/components/admin/departments-manager";

export const metadata: Metadata = {
  title: "Department management | FastMed",
  description: "Manage clinic departments in FastMed.",
};

async function DepartmentsContent({
  params,
}: {
  params: Promise<{ clinicId: string }>;
}) {
  const { clinicId } = await params;
  return <DepartmentsManager clinicId={clinicId} />;
}

export default function AdminClinicDepartmentsPage({
  params,
}: {
  params: Promise<{ clinicId: string }>;
}) {
  return (
    <main className="flex-1 bg-background px-4 py-8 text-foreground sm:px-6 sm:py-10">
      <div className="mx-auto w-full max-w-6xl">
        <div className="mb-6">
          <p className="text-sm font-semibold tracking-wide text-muted-foreground">Administration</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">Department management</h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground sm:text-base">
            Manage departments for the selected clinic. Only administrators can make changes.
          </p>
        </div>

        <Suspense fallback={<div className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground shadow-sm">Loading department manager...</div>}>
          <DepartmentsContent params={params} />
        </Suspense>
      </div>
    </main>
  );
}
