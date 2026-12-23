import { authClient } from "@/lib/auth-client";

const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

export type ProfileAddress = {
  line1: string;
  line2?: string;
  city: string;
  region?: string;
  postalCode: string;
  countryCode: string;
};

export type UserProfile = {
  userId: string;
  displayName: string | null;
  phone: string | null;
  avatarUrl: string | null;
  dateOfBirth: string | null;
  timezone: string | null;
  address: ProfileAddress | null;
  preferredLanguage: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ProfilePatch = Partial<{
  displayName: string | null;
  phone: string | null;
  avatarUrl: string | null;
  dateOfBirth: string | null;
  timezone: string | null;
  address: ProfileAddress | null;
  preferredLanguage: string | null;
}>;

type ApiErrorBody = {
  error?: {
    message?: string;
  };
};

export class ProfileApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ProfileApiError";
    this.status = status;
  }
}

async function getAuthToken(): Promise<string> {
  const tokenResult = await authClient.token();
  if (tokenResult.error || !tokenResult.data?.token) {
    throw new ProfileApiError(401, "Your session expired. Please sign in again.");
  }
  return tokenResult.data.token;
}

async function requestProfile(path: string, init?: RequestInit): Promise<UserProfile> {
  const token = await getAuthToken();
  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
  });

  const payload = (await response.json().catch(() => null)) as
    | { profile?: UserProfile }
    | ApiErrorBody
    | null;

  if (!response.ok) {
    const message =
      payload && "error" in payload && typeof payload.error?.message === "string"
        ? payload.error.message
        : "The profile request failed. Please try again.";
    throw new ProfileApiError(response.status, message);
  }

  if (!payload || !("profile" in payload) || !payload.profile) {
    throw new ProfileApiError(500, "The server returned an unexpected profile response.");
  }

  return payload.profile;
}

export function fetchCurrentProfile(): Promise<UserProfile> {
  return requestProfile("/api/profile");
}

export function patchCurrentProfile(patch: ProfilePatch): Promise<UserProfile> {
  return requestProfile("/api/profile", {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}
