"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Building2,
  CalendarDays,
  CalendarPlus,
  Clock,
  HeartPulse,
  Stethoscope,
  UserRound,
} from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/utils";

type NavItem = {
  href: string;
  label: string;
  icon?: typeof UserRound;
};

const baseNavItems: NavItem[] = [
  { href: "/", label: "Home" },
  { href: "/profile", label: "Profile", icon: UserRound },
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function getSessionRole(session: unknown): string | null {
  if (!isRecord(session)) return null;
  const user = session.user;
  if (!isRecord(user)) return null;
  return typeof user.role === "string" ? user.role : null;
}

export function SiteHeader() {
  const pathname = usePathname();
  const { data: session } = authClient.useSession();
  const role = getSessionRole(session);
  const navItems: NavItem[] =
    role === "admin"
      ? [
          ...baseNavItems,
          { href: "/admin/clinics", label: "Clinics", icon: Building2 },
          { href: "/admin/doctors", label: "Doctors", icon: Stethoscope },
          { href: "/appointments", label: "Appointments", icon: CalendarDays },
        ]
      : role === "doctor"
        ? [
            ...baseNavItems,
            { href: "/availability", label: "Availability", icon: Clock },
            { href: "/appointments", label: "Appointments", icon: CalendarDays },
          ]
        : role === "patient"
          ? [
              ...baseNavItems,
              { href: "/appointments/book", label: "Book visit", icon: CalendarPlus },
              { href: "/appointments", label: "Appointments", icon: CalendarDays },
            ]
          : baseNavItems;

  return (
    <header className="border-b border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight text-foreground">
          <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <HeartPulse className="size-4" aria-hidden="true" />
          </span>
          <span>FastMed</span>
        </Link>

        <nav aria-label="Primary" className="flex items-center gap-1">
          {navItems.map((item) => {
            const active =
              item.href === "/"
                ? pathname === item.href
                : pathname === item.href || pathname.startsWith(`${item.href}/`);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  active
                    ? "bg-muted text-foreground"
                    : "text-muted-foreground hover:bg-muted/70 hover:text-foreground",
                )}
                aria-current={active ? "page" : undefined}
              >
                {Icon ? <Icon className="size-4" aria-hidden="true" /> : null}
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
