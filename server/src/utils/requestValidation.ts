import { isValidObjectId } from "mongoose";
import { HttpError } from "./httpError";

export interface PaginationQuery {
  page: number;
  limit: number;
  skip: number;
}

export function parseObjectIdParam(value: unknown, name: string): string {
  if (typeof value !== "string" || !isValidObjectId(value)) {
    throw new HttpError(400, `${name} must be a valid identifier.`);
  }
  return value;
}

export function parsePagination(
  query: Record<string, unknown>,
  options: { defaultLimit?: number; maxLimit?: number } = {},
): PaginationQuery {
  const defaultLimit = options.defaultLimit ?? 20;
  const maxLimit = options.maxLimit ?? 100;

  const rawPage = query.page;
  const rawLimit = query.limit;

  let page = 1;
  if (rawPage !== undefined) {
    if (typeof rawPage !== "string" || !/^\d+$/.test(rawPage)) {
      throw new HttpError(400, "page must be a positive integer.");
    }
    page = Number(rawPage);
    if (!Number.isInteger(page) || page < 1) {
      throw new HttpError(400, "page must be a positive integer.");
    }
  }

  let limit = defaultLimit;
  if (rawLimit !== undefined) {
    if (typeof rawLimit !== "string" || !/^\d+$/.test(rawLimit)) {
      throw new HttpError(400, "limit must be a positive integer.");
    }
    limit = Number(rawLimit);
    if (!Number.isInteger(limit) || limit < 1) {
      throw new HttpError(400, "limit must be a positive integer.");
    }
    if (limit > maxLimit) {
      throw new HttpError(400, `limit must be at most ${maxLimit}.`);
    }
  }

  return { page, limit, skip: (page - 1) * limit };
}

export function parseIncludeInactiveQuery(
  query: Record<string, unknown>,
  isAdmin: boolean,
): boolean {
  const raw = query.includeInactive;
  if (raw === undefined) return false;
  if (typeof raw !== "string") {
    throw new HttpError(400, "includeInactive must be 'true' or 'false'.");
  }
  if (raw !== "true" && raw !== "false") {
    throw new HttpError(400, "includeInactive must be 'true' or 'false'.");
  }
  if (raw === "true" && !isAdmin) {
    throw new HttpError(403, "You do not have permission to view inactive records.");
  }
  return raw === "true";
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function expectStringField(field: string, value: unknown): string {
  if (typeof value !== "string") {
    throw new HttpError(400, `${field} must be a string.`);
  }
  return value.trim();
}

export function expectNonEmptyStringField(
  field: string,
  value: unknown,
  maxLength: number,
): string {
  const normalized = expectStringField(field, value);
  if (!normalized) {
    throw new HttpError(400, `${field} must not be empty.`);
  }
  if (normalized.length > maxLength) {
    throw new HttpError(400, `${field} must be at most ${maxLength} characters.`);
  }
  return normalized;
}

export function isDuplicateKeyError(error: unknown): boolean {
  return !!error && typeof error === "object" && (error as { code?: unknown }).code === 11000;
}

export function isMongooseValidationError(error: unknown): boolean {
  return !!error && typeof error === "object" && (error as { name?: unknown }).name === "ValidationError";
}
