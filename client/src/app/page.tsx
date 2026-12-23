import { HeartPulse } from "lucide-react";
import { AuthPanel } from "@/components/auth/auth-panel";

export default function Home() {
  return (
    <main className="flex min-h-full flex-1 items-center justify-center bg-background px-6 py-16 text-foreground">
      <div className="flex w-full max-w-5xl flex-col items-center gap-10 lg:flex-row lg:items-start lg:justify-center">
        <div className="w-full max-w-xl text-center lg:pt-10 lg:text-left">
          <div className="mx-auto mb-6 flex size-12 items-center justify-center rounded-xl bg-primary text-primary-foreground lg:mx-0">
            <HeartPulse className="size-6" aria-hidden="true" />
          </div>
          <p className="text-sm font-semibold tracking-wide text-muted-foreground">
            FastMed
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">
            Welcome to simpler healthcare
          </h1>
          <p className="mt-4 text-base leading-7 text-muted-foreground">
            Find care, book appointments, and connect with your provider in one
            place.
          </p>
        </div>
        <AuthPanel />
      </div>
    </main>
  );
}
