import type { Metadata } from "next";
import { ClinicsManager } from "@/components/admin/clinics-manager";

export const metadata: Metadata = {
  title: "Clinic management | FastMed",
  description: "Manage clinics and departments in FastMed.",
};

export default function AdminClinicsPage() {
  return (
    <main className="flex-1 bg-background px-4 py-8 text-foreground sm:px-6 sm:py-10">
      <div className="mx-auto w-full max-w-6xl">
        <div className="mb-6">
          <p className="text-sm font-semibold tracking-wide text-muted-foreground">Administration</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">Clinic management</h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground sm:text-base">
            Manage clinic records and their departments. Only administrators can make changes.
          </p>
        </div>

        <ClinicsManager />
      </div>
    </main>
  );
}
