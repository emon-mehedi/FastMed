import type { Metadata } from "next";
import { ProfileForm } from "@/components/profile/profile-form";

export const metadata: Metadata = {
  title: "Your profile | FastMed",
  description: "Manage your FastMed profile information.",
};

export default function ProfilePage() {
  return (
    <main className="flex-1 bg-background px-4 py-8 text-foreground sm:px-6 sm:py-10">
      <div className="mx-auto w-full max-w-4xl">
        <div className="mb-6">
          <p className="text-sm font-semibold tracking-wide text-muted-foreground">Profile</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">Manage your profile</h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground sm:text-base">
            Keep your personal details up to date. Changes are saved to your FastMed account.
          </p>
        </div>

        <ProfileForm />
      </div>
    </main>
  );
}
