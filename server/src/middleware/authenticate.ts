import type { RequestHandler } from "express";
import { createLocalJWKSet, errors as joseErrors, jwtVerify, type JWTPayload } from "jose";
import { ensureUserProfile, getAuth } from "../config/auth";
import { env } from "../config/env";
import { getDatabaseStatus } from "../config/database";
import { UserProfileModel } from "../models/userProfile.model";
import { isAppRole, type AuthenticatedUser } from "../types/auth";
import { HttpError } from "../utils/httpError";
import { getSafeErrorMetadata } from "../utils/safeError";

let jwksCache: ReturnType<typeof createLocalJWKSet> | null = null;
let jwksCacheAt = 0;
const JWKS_CACHE_MS = 5 * 60 * 1000;
const EXPECTED_JWT_ALGS = ["EdDSA"] as const;
const REQUIRED_JWT_CLAIMS = ["sub", "exp"] as const;

class AuthInfrastructureError extends Error {
  constructor(message: string, cause?: unknown) {
    super(message);
    this.name = "AuthInfrastructureError";
    this.cause = cause;
  }
}

export function resetJwksCacheForTests() {
  jwksCache = null;
  jwksCacheAt = 0;
}

async function getJwksVerifier(forceRefresh = false) {
  if (!forceRefresh && jwksCache && Date.now() - jwksCacheAt < JWKS_CACHE_MS) {
    return jwksCache;
  }

  try {
    const auth = getAuth();
    const jwks = await (auth.api as unknown as { getJwks: () => Promise<unknown> }).getJwks();
    if (
      !jwks ||
      typeof jwks !== "object" ||
      !Array.isArray((jwks as { keys?: unknown[] }).keys) ||
      (jwks as { keys: unknown[] }).keys.length === 0
    ) {
      throw new AuthInfrastructureError("JWKS response is invalid or has no keys.");
    }

    jwksCache = createLocalJWKSet(jwks as { keys: Parameters<typeof createLocalJWKSet>[0]["keys"] });
    jwksCacheAt = Date.now();
    return jwksCache;
  } catch (error) {
    if (error instanceof AuthInfrastructureError) throw error;
    throw new AuthInfrastructureError("JWKS could not be retrieved.", error);
  }
}

function getBearerToken(authorizationHeader: string | undefined): string {
  if (!authorizationHeader) {
    throw new HttpError(401, "Authentication required.");
  }

  const [scheme, token, ...rest] = authorizationHeader.trim().split(/\s+/);
  if (scheme?.toLowerCase() !== "bearer" || !token || rest.length > 0) {
    throw new HttpError(401, "Authentication required.");
  }

  return token;
}

function getStringClaim(payload: JWTPayload, key: string): string | undefined {
  const value = payload[key];
  return typeof value === "string" && value.trim() ? value : undefined;
}

function isUnknownSigningKeyError(error: unknown): boolean {
  return (
    error instanceof joseErrors.JWKSNoMatchingKey ||
    (error instanceof joseErrors.JOSEError &&
      error.code === "ERR_JWKS_NO_MATCHING_KEY")
  );
}

function isInvalidTokenError(error: unknown): boolean {
  return (
    error instanceof joseErrors.JWTExpired ||
    error instanceof joseErrors.JWTClaimValidationFailed ||
    error instanceof joseErrors.JWSSignatureVerificationFailed ||
    error instanceof joseErrors.JWKSNoMatchingKey ||
    error instanceof joseErrors.JWKSMultipleMatchingKeys ||
    error instanceof joseErrors.JOSEAlgNotAllowed ||
    error instanceof joseErrors.JWSInvalid ||
    error instanceof joseErrors.JWTInvalid
  );
}

async function verifyWithJwks(token: string, forceRefresh: boolean): Promise<JWTPayload> {
  const jwks = await getJwksVerifier(forceRefresh);
  const { payload } = await jwtVerify(token, jwks, {
    issuer: env.authBaseUrl,
    audience: env.authBaseUrl,
    algorithms: [...EXPECTED_JWT_ALGS],
    requiredClaims: [...REQUIRED_JWT_CLAIMS],
  });
  return payload;
}

async function verifyToken(token: string): Promise<JWTPayload> {
  try {
    return await verifyWithJwks(token, false);
  } catch (error) {
    if (error instanceof AuthInfrastructureError) {
      throw error;
    }

    if (!isUnknownSigningKeyError(error)) {
      if (isInvalidTokenError(error)) {
        throw new HttpError(401, "Invalid or expired authentication token.");
      }
      throw new AuthInfrastructureError(
        "Token verification failed due to an infrastructure error.",
        error,
      );
    }

    // Unknown/stale key may require one JWKS refresh for key rotation.
    try {
      return await verifyWithJwks(token, true);
    } catch (retryError) {
      if (retryError instanceof AuthInfrastructureError) {
        throw retryError;
      }
      if (isInvalidTokenError(retryError)) {
        throw new HttpError(401, "Invalid or expired authentication token.");
      }
      throw new AuthInfrastructureError(
        "Token verification failed due to an infrastructure error.",
        retryError,
      );
    }
  }
}

async function getCurrentRoleFromTrustedSource(
  userId: string,
): Promise<AuthenticatedUser["role"]> {
  if (getDatabaseStatus() !== "connected") {
    throw new AuthInfrastructureError(
      "Database is not connected for role verification.",
    );
  }

  try {
    const auth = getAuth();
    const ctx = await auth.$context;
    const user = await ctx.internalAdapter.findUserById(userId);
    if (!user || typeof user !== "object") {
      throw new HttpError(401, "Authentication required.");
    }

    const role = (user as { role?: unknown }).role;
    if (!isAppRole(role)) {
      throw new HttpError(
        403,
        "You do not have permission to access this resource.",
      );
    }

    return role;
  } catch (error) {
    if (error instanceof HttpError || error instanceof AuthInfrastructureError) {
      throw error;
    }
    throw new AuthInfrastructureError("Current role lookup failed.", error);
  }
}

async function ensureProfileAssociation(
  userId: string,
  displayName?: string,
): Promise<void> {
  if (getDatabaseStatus() !== "connected") {
    throw new AuthInfrastructureError(
      "Database is not connected for profile verification.",
    );
  }

  try {
    const existing = await UserProfileModel.findOne({ userId })
      .select({ _id: 1 })
      .lean();
    if (existing) return;

    // Recovery for orphaned auth users from failed sign-up provisioning:
    // idempotent upsert, then re-check before allowing protected access.
    await ensureUserProfile(userId, displayName);
    const recovered = await UserProfileModel.findOne({ userId })
      .select({ _id: 1 })
      .lean();
    if (!recovered) {
      throw new HttpError(401, "Authentication required.");
    }
  } catch (error) {
    if (error instanceof HttpError || error instanceof AuthInfrastructureError) {
      throw error;
    }
    throw new AuthInfrastructureError(
      "Profile association lookup or recovery failed.",
      error,
    );
  }
}

export const authenticate: RequestHandler = async (req, _res, next) => {
  try {
    const token = getBearerToken(req.header("authorization"));
    const payload = await verifyToken(token);

    const id = getStringClaim(payload, "sub");
    if (!id) {
      throw new HttpError(401, "Invalid or expired authentication token.");
    }

    // Reject invalid token role claims early; the canonical role is always
    // revalidated from Better Auth-managed data below.
    if (!isAppRole(payload.role)) {
      throw new HttpError(401, "Invalid or expired authentication token.");
    }

    const email = getStringClaim(payload, "email");
    const name = getStringClaim(payload, "name");

    const currentRole = await getCurrentRoleFromTrustedSource(id);
    await ensureProfileAssociation(id, name);

    const user: AuthenticatedUser = {
      id,
      ...(email ? { email } : {}),
      ...(name ? { name } : {}),
      role: currentRole,
    };

    req.auth = { token, user };
    next();
  } catch (error) {
    if (error instanceof HttpError) {
      next(error);
      return;
    }

    if (error instanceof AuthInfrastructureError) {
      console.error("Authentication infrastructure failure.", {
        event: "auth.infrastructure_failure",
        reason: error.message,
        ...(error.cause ? getSafeErrorMetadata(error.cause) : {}),
      });
      next(
        new HttpError(503, "Authentication service temporarily unavailable."),
      );
      return;
    }

    console.error("Unexpected authentication failure.", {
      event: "auth.unexpected_failure",
      ...getSafeErrorMetadata(error),
    });
    next(new HttpError(500, "Internal server error."));
  }
};
