import type { Metadata } from "next";
import { BookAppointment } from "@/components/appointments/book-appointment";

export const metadata: Metadata = {
  title: "Book an appointment | FastMed",
  description: "Find an available doctor and book an appointment in FastMed.",
};

export default function BookAppointmentPage() {
  return (
    <main className="flex-1 bg-background px-4 py-8 text-foreground sm:px-6 sm:py-10">
      <div className="mx-auto w-full max-w-6xl">
        <div className="mb-6">
          <p className="text-sm font-semibold tracking-wide text-muted-foreground">Patient booking</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">Book an appointment</h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground sm:text-base">
            Choose a clinic and department, find an active doctor, and select an available slot.
            Booking places a temporary hold on your slot.
          </p>
        </div>

        <BookAppointment />
      </div>
    </main>
  );
}
