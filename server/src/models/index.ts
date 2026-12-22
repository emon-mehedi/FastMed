import type { Collection, Schema } from "mongoose";
import { AppointmentModel } from "./appointment.model";
import { ClinicModel } from "./clinic.model";
import { DepartmentModel } from "./department.model";
import { DoctorAvailabilityModel } from "./doctorAvailability.model";
import { DoctorModel } from "./doctor.model";
import { DoctorNoteModel } from "./doctorNote.model";
import { PatientReviewModel } from "./patientReview.model";
import { PaymentModel } from "./payment.model";
import { PaymentTransactionModel } from "./paymentTransaction.model";
import { PrescriptionModel } from "./prescription.model";
import { UserProfileModel } from "./userProfile.model";

export interface RegisteredModel {
  readonly name: string;
  readonly model: {
    readonly collection: Collection;
    readonly schema: Schema;
  };
}

/**
 * Single registration point for all 11 approved application models.
 * Importing this module executes each model file once (Mongoose registers each
 * model by name) without redefining any schemas or indexes.
 */
export const registeredModels: readonly RegisteredModel[] = [
  { name: "UserProfile", model: UserProfileModel },
  { name: "Doctor", model: DoctorModel },
  { name: "Clinic", model: ClinicModel },
  { name: "Department", model: DepartmentModel },
  { name: "DoctorAvailability", model: DoctorAvailabilityModel },
  { name: "Appointment", model: AppointmentModel },
  { name: "Payment", model: PaymentModel },
  { name: "PaymentTransaction", model: PaymentTransactionModel },
  { name: "Prescription", model: PrescriptionModel },
  { name: "DoctorNote", model: DoctorNoteModel },
  { name: "PatientReview", model: PatientReviewModel },
];

export {
  AppointmentModel,
  ClinicModel,
  DepartmentModel,
  DoctorAvailabilityModel,
  DoctorModel,
  DoctorNoteModel,
  PatientReviewModel,
  PaymentModel,
  PaymentTransactionModel,
  PrescriptionModel,
  UserProfileModel,
};
