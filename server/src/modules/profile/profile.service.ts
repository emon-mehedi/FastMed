import { ensureUserProfile } from "../../config/auth";
import { UserProfileModel, type UserProfileDocument } from "../../models/userProfile.model";
import { HttpError } from "../../utils/httpError";
import { getSafeErrorMetadata } from "../../utils/safeError";
import type { AddressInput, ProfilePatchInput } from "./profile.validation";

export interface ProfileResponse {
  profile: {
    userId: string;
    displayName: string | null;
    phone: string | null;
    avatarUrl: string | null;
    dateOfBirth: string | null;
    timezone: string | null;
    address: AddressInput | null;
    preferredLanguage: string | null;
    createdAt: string;
    updatedAt: string;
  };
}

function isDuplicateKeyError(error: unknown): boolean {
  return !!error && typeof error === "object" && (error as { code?: unknown }).code === 11000;
}

function toDateOnlyString(value: Date | undefined): string | null {
  if (!value) return null;
  return value.toISOString().slice(0, 10);
}

function toProfileResponse(profile: UserProfileDocument): ProfileResponse {
  const address = profile.address
    ? {
        line1: profile.address.line1,
        ...(profile.address.line2 ? { line2: profile.address.line2 } : {}),
        city: profile.address.city,
        ...(profile.address.region ? { region: profile.address.region } : {}),
        postalCode: profile.address.postalCode,
        countryCode: profile.address.countryCode,
      }
    : null;

  return {
    profile: {
      userId: profile.userId,
      displayName: profile.displayName ?? null,
      phone: profile.phone ?? null,
      avatarUrl: profile.avatarUrl ?? null,
      dateOfBirth: toDateOnlyString(profile.dateOfBirth),
      timezone: profile.timezone ?? null,
      address,
      preferredLanguage: profile.preferredLanguage ?? null,
      createdAt: profile.createdAt.toISOString(),
      updatedAt: profile.updatedAt.toISOString(),
    },
  };
}

async function findProfileByUserId(userId: string): Promise<UserProfileDocument | null> {
  return UserProfileModel.findOne({ userId });
}

async function recoverAndLoadProfile(
  userId: string,
  displayName?: string | null,
): Promise<UserProfileDocument> {
  try {
    await ensureUserProfile(userId, displayName);
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      // Concurrent creation can race; re-read below.
    } else {
      console.error("Profile recovery failed.", {
        event: "profile.recovery_failed",
        ...getSafeErrorMetadata(error),
      });
      throw new HttpError(503, "Profile service temporarily unavailable.");
    }
  }

  const recovered = await findProfileByUserId(userId);
  if (!recovered) {
    throw new HttpError(503, "Profile service temporarily unavailable.");
  }

  return recovered;
}

async function getOrRecoverProfile(
  userId: string,
  displayName?: string | null,
): Promise<UserProfileDocument> {
  const existing = await findProfileByUserId(userId);
  if (existing) return existing;
  return recoverAndLoadProfile(userId, displayName);
}

export async function getProfile(
  userId: string,
  displayName?: string | null,
): Promise<ProfileResponse> {
  const profile = await getOrRecoverProfile(userId, displayName);
  return toProfileResponse(profile);
}

export async function patchProfile(
  userId: string,
  patch: ProfilePatchInput,
  displayName?: string | null,
): Promise<ProfileResponse> {
  await getOrRecoverProfile(userId, displayName);

  const set: Record<string, unknown> = {};
  const unset: Record<string, 1> = {};

  for (const [key, value] of Object.entries(patch) as [
    keyof ProfilePatchInput,
    ProfilePatchInput[keyof ProfilePatchInput],
  ][]) {
    if (value === undefined) continue;
    if (value === null) {
      unset[key] = 1;
    } else {
      set[key] = value;
    }
  }

  if (Object.keys(set).length === 0 && Object.keys(unset).length === 0) {
    const current = await findProfileByUserId(userId);
    if (!current) {
      throw new HttpError(503, "Profile service temporarily unavailable.");
    }
    return toProfileResponse(current);
  }

  const update: Record<string, unknown> = {};
  if (Object.keys(set).length > 0) update.$set = set;
  if (Object.keys(unset).length > 0) update.$unset = unset;

  try {
    const updated = await UserProfileModel.findOneAndUpdate({ userId }, update, {
      returnDocument: "after",
      runValidators: true,
      context: "query",
    });

    if (!updated) {
      // Profile disappeared unexpectedly; recover once.
      const recovered = await recoverAndLoadProfile(userId, displayName);
      const retried = await UserProfileModel.findOneAndUpdate({ userId }, update, {
        returnDocument: "after",
        runValidators: true,
        context: "query",
      });
      if (!retried) {
        // Return recovered profile if no-op race; otherwise fail closed.
        return toProfileResponse(recovered);
      }
      return toProfileResponse(retried);
    }

    return toProfileResponse(updated);
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new HttpError(409, "A profile with this phone number already exists.");
    }

    if (error instanceof HttpError) {
      throw error;
    }

    // Mongoose validation errors should not happen after pre-validation, but
    // do not expose database details if they do.
    if (
      !!error &&
      typeof error === "object" &&
      (error as { name?: unknown }).name === "ValidationError"
    ) {
      throw new HttpError(400, "Profile update contains invalid values.");
    }

    console.error("Profile update failed.", {
      event: "profile.update_failed",
      ...getSafeErrorMetadata(error),
    });
    throw new HttpError(500, "Internal server error.");
  }
}
