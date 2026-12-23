import { HttpError } from "../../utils/httpError";
import { expectNonEmptyStringField, isPlainObject } from "../../utils/requestValidation";

export interface DepartmentCreateInput {
  name: string;
  description?: string;
  isActive?: boolean;
}

export interface DepartmentPatchInput {
  name?: string;
  description?: string | null;
  isActive?: boolean;
}

const CREATE_FIELDS = new Set(["name", "description", "isActive"]);
const PATCH_FIELDS = new Set(["name", "description", "isActive"]);

function parseIsActive(value: unknown): boolean | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") {
    throw new HttpError(400, "isActive must be a boolean.");
  }
  return value;
}

export function parseDepartmentCreateBody(body: unknown): DepartmentCreateInput {
  if (!isPlainObject(body)) {
    throw new HttpError(400, "Request body must be a JSON object.");
  }

  for (const key of Object.keys(body)) {
    if (!CREATE_FIELDS.has(key)) {
      throw new HttpError(400, `${key} is not allowed.`);
    }
  }

  const name = expectNonEmptyStringField("name", body.name, 120);
  const result: DepartmentCreateInput = { name };

  if (body.description !== undefined) {
    result.description = expectNonEmptyStringField("description", body.description, 1000);
  }

  const isActive = parseIsActive(body.isActive);
  if (isActive !== undefined) result.isActive = isActive;

  return result;
}

export function parseDepartmentPatchBody(body: unknown): DepartmentPatchInput {
  if (!isPlainObject(body)) {
    throw new HttpError(400, "Request body must be a JSON object.");
  }

  const keys = Object.keys(body);
  if (keys.length === 0) {
    throw new HttpError(400, "Request body must include at least one field.");
  }

  for (const key of keys) {
    if (!PATCH_FIELDS.has(key)) {
      throw new HttpError(400, `${key} is not allowed.`);
    }
  }

  const patch: DepartmentPatchInput = {};

  if (body.name !== undefined) {
    patch.name = expectNonEmptyStringField("name", body.name, 120);
  }

  if (body.description !== undefined) {
    if (body.description === null) {
      patch.description = null;
    } else {
      patch.description = expectNonEmptyStringField("description", body.description, 1000);
    }
  }

  const isActive = parseIsActive(body.isActive);
  if (isActive !== undefined) patch.isActive = isActive;

  return patch;
}
