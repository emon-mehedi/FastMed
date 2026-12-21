import { model, Schema, type HydratedDocument } from "mongoose";
import {
  addressSchema,
  type Address,
  isValidHttpsUrl,
  isValidLanguageTag,
  isValidPhone,
  isValidTimezone,
} from "./shared";

export interface UserProfile {
  userId: string;
  displayName?: string;
  phone?: string;
  avatarUrl?: string;
  dateOfBirth?: Date;
  timezone?: string;
  address?: Address;
  preferredLanguage?: string;
  createdAt: Date;
  updatedAt: Date;
}

export type UserProfileDocument = HydratedDocument<UserProfile>;

const userProfileSchema = new Schema<UserProfile>(
  {
    userId: { type: String, required: true, trim: true },
    displayName: { type: String, trim: true, minlength: 1, maxlength: 80 },
    phone: {
      type: String,
      trim: true,
      validate: {
        validator: isValidPhone,
        message: "phone must be in E.164 format.",
      },
    },
    avatarUrl: {
      type: String,
      trim: true,
      validate: {
        validator: isValidHttpsUrl,
        message: "avatarUrl must be an HTTPS URL.",
      },
    },
    dateOfBirth: {
      type: Date,
      validate: {
        validator: (value: Date) =>
          value.getUTCHours() === 0 &&
          value.getUTCMinutes() === 0 &&
          value.getUTCSeconds() === 0 &&
          value.getUTCMilliseconds() === 0 &&
          value.getTime() <= Date.now(),
        message:
          "dateOfBirth must be a UTC date-only value and cannot be in the future.",
      },
    },
    timezone: {
      type: String,
      trim: true,
      validate: {
        validator: isValidTimezone,
        message: "timezone must be a valid IANA timezone.",
      },
    },
    address: { type: addressSchema, required: false },
    preferredLanguage: {
      type: String,
      trim: true,
      validate: {
        validator: isValidLanguageTag,
        message: "preferredLanguage must be a BCP-47 language tag.",
      },
    },
  },
  { timestamps: true, collection: "userProfiles" },
);

userProfileSchema.index({ userId: 1 }, { unique: true });
userProfileSchema.index(
  { phone: 1 },
  { unique: true, partialFilterExpression: { phone: { $exists: true } } },
);
userProfileSchema.index({ createdAt: 1 });

export const UserProfileModel = model<UserProfile>(
  "UserProfile",
  userProfileSchema,
);
