import { model, Schema, type HydratedDocument } from "mongoose";
import {
  addressSchema,
  type Address,
  isValidEmail,
  isValidLocalDate,
  isValidPhone,
  isValidTimezone,
} from "./shared";

export interface ClinicHoliday {
  date: string;
  name: string;
  isActive: boolean;
}

export interface Clinic {
  name: string;
  address: Address;
  timezone: string;
  phone?: string;
  email?: string;
  holidays: ClinicHoliday[];
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export type ClinicDocument = HydratedDocument<Clinic>;

const clinicHolidaySchema = new Schema<ClinicHoliday>(
  {
    date: {
      type: String,
      required: true,
      validate: {
        validator: isValidLocalDate,
        message: "holiday date must be a local YYYY-MM-DD date.",
      },
    },
    name: { type: String, required: true, trim: true },
    isActive: { type: Boolean, required: true },
  },
  { _id: false },
);

const clinicSchema = new Schema<Clinic>(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    address: { type: addressSchema, required: true },
    timezone: {
      type: String,
      required: true,
      trim: true,
      validate: {
        validator: isValidTimezone,
        message: "timezone must be a valid IANA timezone.",
      },
    },
    phone: {
      type: String,
      trim: true,
      validate: {
        validator: isValidPhone,
        message: "phone must be in E.164 format.",
      },
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      validate: {
        validator: isValidEmail,
        message: "email must be a valid email address.",
      },
    },
    holidays: { type: [clinicHolidaySchema], default: [] },
    isActive: { type: Boolean, required: true, default: true },
  },
  { timestamps: true, collection: "clinics" },
);

clinicSchema.index(
  { name: 1, "address.city": 1, "address.countryCode": 1 },
  { unique: true },
);
clinicSchema.index({ "address.city": 1, "address.countryCode": 1 });
clinicSchema.index({ "holidays.date": 1 });
clinicSchema.index({ isActive: 1 });

export const ClinicModel = model<Clinic>("Clinic", clinicSchema);
