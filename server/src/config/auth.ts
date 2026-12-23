import { betterAuth, type BetterAuthOptions } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import { jwt } from "better-auth/plugins";
import mongoose from "mongoose";
import { env } from "./env";
import { UserProfileModel } from "../models/userProfile.model";
import { getSafeErrorMetadata } from "../utils/safeError";

type UnknownRecord = Record<string, unknown>;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let authInstance: any;

export const AUTH_CLIENT_IP_HEADER = "x-fastmed-client-ip";

const PROFILE_PROVISION_MAX_ATTEMPTS = 3;
const PROFILE_PROVISION_RETRY_DELAYS_MS = [50, 150] as const;

export function setAuthInstanceForTests(instance: unknown) {
  authInstance = instance;
}

export function resetAuthInstanceForTests() {
  authInstance = undefined;
}

function getMongoDb() {
  const db = mongoose.connection.db;
  if (!db) {
    throw new Error(
      "MongoDB connection is not ready. Better Auth requires an active MongoDB connection.",
    );
  }
  return db;
}

function getValidatedAuthSecret(): string {
  if (!env.authSecret) {
    throw new Error(
      env.authConfigurationError ??
        "BETTER_AUTH_SECRET is required to initialize authentication.",
    );
  }
  return env.authSecret;
}

function buildSocialProviders() {
  if (env.googleClientId && env.googleClientSecret) {
    return {
      google: {
        clientId: env.googleClientId,
        clientSecret: env.googleClientSecret,
      },
    };
  }

  if (env.googleClientId || env.googleClientSecret) {
    console.warn(
      "Google OAuth is partially configured. Set both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to enable it.",
    );
  }

  return {};
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    !!error &&
    typeof error === "object" &&
    (error as { code?: unknown }).code === 11000
  );
}

/**
 * Idempotently creates the application profile association for a Better Auth
 * user. Safe to call repeatedly and after failed transient writes.
 */
export async function ensureUserProfile(
  userId: string,
  displayName?: string | null,
): Promise<void> {
  const normalizedDisplayName = displayName?.trim() || undefined;

  try {
    await UserProfileModel.updateOne(
      { userId },
      {
        $setOnInsert: {
          userId,
          ...(normalizedDisplayName
            ? { displayName: normalizedDisplayName }
            : {}),
        },
      },
      { upsert: true },
    );
  } catch (error) {
    // A concurrent upsert can surface a duplicate-key error even though the
    // profile now exists. Treat that as success only after confirming it.
    if (isDuplicateKeyError(error)) {
      const existing = await UserProfileModel.findOne({ userId })
        .select({ _id: 1 })
        .lean();
      if (existing) return;
    }
    throw error;
  }
}

export async function provisionUserProfileWithRetry(
  userId: string,
  displayName?: string | null,
): Promise<void> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= PROFILE_PROVISION_MAX_ATTEMPTS; attempt += 1) {
    try {
      await ensureUserProfile(userId, displayName);
      return;
    } catch (error) {
      lastError = error;
      if (attempt < PROFILE_PROVISION_MAX_ATTEMPTS) {
        await delay(
          PROFILE_PROVISION_RETRY_DELAYS_MS[attempt - 1] ?? 150,
        );
      }
    }
  }

  throw lastError;
}

export async function handleUserCreatedHook(
  user: UnknownRecord,
): Promise<void> {
  const userId = typeof user.id === "string" ? user.id : "";
  const displayName = typeof user.name === "string" ? user.name : undefined;
  if (!userId) {
    console.error("Auth profile provisioning skipped.", {
      event: "auth.profile_provisioning_skipped",
      operation: "user_create",
      reason: "missing_user_id",
    });
    return;
  }

  try {
    await provisionUserProfileWithRetry(userId, displayName);
  } catch (error) {
    // Do not fail Better Auth user creation or expose PII/secrets. The
    // idempotent profile association can be recovered on next session or request.
    console.error(
      "Auth profile provisioning failed; profile recovery may be required.",
      {
        event: "auth.profile_provisioning_failed",
        operation: "user_create",
        attempts: PROFILE_PROVISION_MAX_ATTEMPTS,
        ...getSafeErrorMetadata(error),
      },
    );
  }
}

export async function handleSessionCreatedHook(
  session: UnknownRecord,
): Promise<void> {
  const userId = typeof session.userId === "string" ? session.userId : "";
  if (!userId) return;

  try {
    await provisionUserProfileWithRetry(userId);
  } catch (error) {
    console.error("Auth profile recovery on session creation failed.", {
      event: "auth.profile_provisioning_failed",
      operation: "session_create",
      attempts: PROFILE_PROVISION_MAX_ATTEMPTS,
      ...getSafeErrorMetadata(error),
    });
  }
}

export function buildAuthOptions(
  database: BetterAuthOptions["database"],
): BetterAuthOptions {
  const authSecret = getValidatedAuthSecret();

  return {
    appName: "FastMed",
    baseURL: env.authBaseUrl,
    secret: authSecret,
    trustedOrigins: [env.frontendOrigin],
    database,
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
    },
    socialProviders: buildSocialProviders(),
    rateLimit: {
      enabled: true,
      window: env.authRateLimit.window,
      max: env.authRateLimit.max,
      storage: "memory",
      customRules: {
        "/sign-in/*": env.authRateLimit.signIn,
        "/sign-up/*": env.authRateLimit.signUp,
        "/request-password-reset": env.authRateLimit.passwordReset,
        "/reset-password*": env.authRateLimit.passwordReset,
        "/forget-password*": env.authRateLimit.passwordReset,
        "/change-password": env.authRateLimit.sensitive,
        "/change-email": env.authRateLimit.sensitive,
        "/delete-user*": env.authRateLimit.sensitive,
      },
    },
    user: {
      additionalFields: {
        role: {
          type: "string",
          required: true,
          defaultValue: "patient",
          input: false,
        },
      },
    },
    databaseHooks: {
      user: {
        create: {
          after: async (user) => {
            await handleUserCreatedHook(user as UnknownRecord);
          },
        },
      },
      session: {
        create: {
          after: async (session) => {
            await handleSessionCreatedHook(session as UnknownRecord);
          },
        },
      },
    },
    plugins: [
      jwt({
        jwt: {
          issuer: env.authBaseUrl,
          audience: env.authBaseUrl,
          expirationTime: "15m",
          definePayload: ({ user }) => {
            const role = (user as { role?: unknown }).role;
            return {
              sub: user.id,
              email: user.email,
              role: typeof role === "string" ? role : undefined,
              name: user.name,
            };
          },
        },
      }),
    ],
    advanced: {
      ipAddress: {
        ipAddressHeaders: [AUTH_CLIENT_IP_HEADER],
      },
      defaultCookieAttributes: {
        sameSite: "lax",
        secure: env.nodeEnv === "production",
        httpOnly: true,
      },
    },
  };
}

export function getAuth() {
  if (authInstance) {
    return authInstance;
  }

  getValidatedAuthSecret();
  const db = getMongoDb();

  authInstance = betterAuth(buildAuthOptions(mongodbAdapter(db)));

  return authInstance;
}

export type Auth = ReturnType<typeof betterAuth>;
