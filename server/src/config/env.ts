import dotenv from "dotenv";

dotenv.config();

export type TrustProxySetting = boolean | number | string;

const MIN_AUTH_SECRET_LENGTH = 32;

function readPort(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === "") {
    return fallback;
  }

  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`Invalid PORT value: ${value}`);
  }

  return port;
}

function readPositiveInteger(
  name: string,
  value: string | undefined,
  fallback: number,
): number {
  const trimmed = readOptional(value);
  if (trimmed === undefined) {
    return fallback;
  }

  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`Invalid ${name} value. Expected a positive integer.`);
  }

  return parsed;
}

function readOptional(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function readTrustProxy(value: string | undefined): TrustProxySetting {
  const trimmed = readOptional(value);
  if (!trimmed) {
    return false;
  }

  const normalized = trimmed.toLowerCase();
  if (normalized === "false") {
    return false;
  }
  if (normalized === "true") {
    return true;
  }
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed);
  }

  return trimmed;
}

export interface AuthSecretValidationResult {
  secret?: string;
  error?: string;
}

/**
 * Validates BETTER_AUTH_SECRET without ever including its value in errors.
 * Exported for deterministic tests of configuration behavior.
 */
export function validateAuthSecret(
  nodeEnv: string,
  value: string | undefined,
): AuthSecretValidationResult {
  const trimmed = readOptional(value);

  if (!trimmed) {
    return {
      error:
        nodeEnv === "production"
          ? "BETTER_AUTH_SECRET is required when NODE_ENV is production."
          : "BETTER_AUTH_SECRET is required to initialize authentication. Set a 32+ character secret in server/.env.",
    };
  }

  if (trimmed.length < MIN_AUTH_SECRET_LENGTH) {
    return {
      error: `BETTER_AUTH_SECRET must be at least ${MIN_AUTH_SECRET_LENGTH} characters long.`,
    };
  }

  return { secret: trimmed };
}

const nodeEnv = process.env.NODE_ENV ?? "development";
const port = readPort(process.env.PORT, 4000);
const frontendOrigin =
  readOptional(process.env.FRONTEND_ORIGIN) ?? "http://localhost:3000";
const authBaseUrl =
  readOptional(process.env.BETTER_AUTH_URL) ?? `http://localhost:${port}`;
const authSecretValidation = validateAuthSecret(
  nodeEnv,
  process.env.BETTER_AUTH_SECRET,
);

if (nodeEnv === "production" && authSecretValidation.error) {
  // Fail fast in production before any server or auth initialization.
  throw new Error(authSecretValidation.error);
}

export const env = {
  nodeEnv,
  port,
  frontendOrigin,
  authBaseUrl,
  authSecret: authSecretValidation.secret,
  authConfigurationError: authSecretValidation.error,
  mongodbUri: readOptional(process.env.MONGODB_URI),
  databaseRetryIntervalMs: readPositiveInteger(
    "DATABASE_RETRY_INTERVAL_MS",
    process.env.DATABASE_RETRY_INTERVAL_MS,
    5000,
  ),
  trustProxy: readTrustProxy(process.env.TRUST_PROXY),
  appointmentHoldMinutes: readPositiveInteger(
    "APPOINTMENT_HOLD_MINUTES",
    process.env.APPOINTMENT_HOLD_MINUTES,
    15,
  ),
  appointmentHoldCheckIntervalMs: readPositiveInteger(
    "APPOINTMENT_HOLD_CHECK_INTERVAL_MS",
    process.env.APPOINTMENT_HOLD_CHECK_INTERVAL_MS,
    60000,
  ),
  authRateLimit: {
    window: readPositiveInteger(
      "AUTH_RATE_LIMIT_WINDOW",
      process.env.AUTH_RATE_LIMIT_WINDOW,
      60,
    ),
    max: readPositiveInteger(
      "AUTH_RATE_LIMIT_MAX",
      process.env.AUTH_RATE_LIMIT_MAX,
      100,
    ),
    signIn: {
      window: readPositiveInteger(
        "AUTH_SIGN_IN_WINDOW",
        process.env.AUTH_SIGN_IN_WINDOW,
        60,
      ),
      max: readPositiveInteger(
        "AUTH_SIGN_IN_MAX",
        process.env.AUTH_SIGN_IN_MAX,
        10,
      ),
    },
    signUp: {
      window: readPositiveInteger(
        "AUTH_SIGN_UP_WINDOW",
        process.env.AUTH_SIGN_UP_WINDOW,
        600,
      ),
      max: readPositiveInteger(
        "AUTH_SIGN_UP_MAX",
        process.env.AUTH_SIGN_UP_MAX,
        5,
      ),
    },
    passwordReset: {
      window: readPositiveInteger(
        "AUTH_PASSWORD_RESET_WINDOW",
        process.env.AUTH_PASSWORD_RESET_WINDOW,
        600,
      ),
      max: readPositiveInteger(
        "AUTH_PASSWORD_RESET_MAX",
        process.env.AUTH_PASSWORD_RESET_MAX,
        5,
      ),
    },
    sensitive: {
      window: readPositiveInteger(
        "AUTH_SENSITIVE_OPERATION_WINDOW",
        process.env.AUTH_SENSITIVE_OPERATION_WINDOW,
        600,
      ),
      max: readPositiveInteger(
        "AUTH_SENSITIVE_OPERATION_MAX",
        process.env.AUTH_SENSITIVE_OPERATION_MAX,
        10,
      ),
    },
  },
  googleClientId: readOptional(process.env.GOOGLE_CLIENT_ID),
  googleClientSecret: readOptional(process.env.GOOGLE_CLIENT_SECRET),
} as const;
