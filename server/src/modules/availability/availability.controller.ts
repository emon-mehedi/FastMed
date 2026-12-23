import type { RequestHandler } from "express";
import { HttpError } from "../../utils/httpError";
import {
  parseIncludeInactiveQuery,
  parseObjectIdParam,
  parsePagination,
} from "../../utils/requestValidation";
import {
  parseAvailabilityCreateBody,
  parseAvailabilityPatchBody,
  parseSlotQuery,
} from "./availability.validation";
import {
  createAvailabilityRule,
  deleteAvailabilityRule,
  getAvailableSlots,
  getAvailabilityRule,
  listAvailabilityRules,
  patchAvailabilityRule,
} from "./availability.service";

function requireActor(req: Parameters<RequestHandler>[0]) {
  if (!req.auth) {
    throw new HttpError(401, "Authentication required.");
  }
  return req.auth.user;
}

const LIST_QUERY_FIELDS = new Set([
  "doctorId",
  "clinicId",
  "includeInactive",
  "page",
  "limit",
]);

export const listAvailabilityHandler: RequestHandler = async (req, res, next) => {
  try {
    const actor = requireActor(req);
    const query = req.query as Record<string, unknown>;
    for (const key of Object.keys(query)) {
      if (!LIST_QUERY_FIELDS.has(key)) {
        throw new HttpError(400, `${key} is not allowed.`);
      }
    }

    const pagination = parsePagination(query);
    const includeInactive = parseIncludeInactiveQuery(query, true);
    const doctorId =
      query.doctorId === undefined
        ? undefined
        : parseObjectIdParam(query.doctorId, "doctorId");
    if (doctorId && actor.role !== "admin") {
      throw new HttpError(403, "You do not have permission to view this doctor's availability.");
    }
    const clinicId =
      query.clinicId === undefined
        ? undefined
        : parseObjectIdParam(query.clinicId, "clinicId");

    const result = await listAvailabilityRules(actor, {
      doctorId,
      clinicId,
      includeInactive,
      pagination,
    });
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const getAvailabilityRuleHandler: RequestHandler = async (req, res, next) => {
  try {
    const actor = requireActor(req);
    const ruleId = parseObjectIdParam(req.params.ruleId ?? "", "ruleId");
    const result = await getAvailabilityRule(actor, ruleId);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const createAvailabilityHandler: RequestHandler = async (req, res, next) => {
  try {
    const actor = requireActor(req);
    const input = parseAvailabilityCreateBody(req.body);
    const result = await createAvailabilityRule(actor, input);
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
};

export const createAvailabilityForDoctorHandler: RequestHandler = async (req, res, next) => {
  try {
    const actor = requireActor(req);
    const doctorId = parseObjectIdParam(req.params.doctorId ?? "", "doctorId");
    const input = parseAvailabilityCreateBody(req.body);
    const result = await createAvailabilityRule(actor, input, doctorId);
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
};

export const listAvailabilityForDoctorHandler: RequestHandler = async (req, res, next) => {
  try {
    const actor = requireActor(req);
    const doctorId = parseObjectIdParam(req.params.doctorId ?? "", "doctorId");
    const query = req.query as Record<string, unknown>;
    for (const key of Object.keys(query)) {
      if (!LIST_QUERY_FIELDS.has(key)) {
        throw new HttpError(400, `${key} is not allowed.`);
      }
    }
    if (query.doctorId !== undefined) {
      throw new HttpError(400, "doctorId is specified in the path and cannot be repeated.");
    }

    const pagination = parsePagination(query);
    const includeInactive = parseIncludeInactiveQuery(query, true);
    const clinicId =
      query.clinicId === undefined
        ? undefined
        : parseObjectIdParam(query.clinicId, "clinicId");

    const result = await listAvailabilityRules(actor, {
      doctorId,
      clinicId,
      includeInactive,
      pagination,
    });
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const patchAvailabilityHandler: RequestHandler = async (req, res, next) => {
  try {
    const actor = requireActor(req);
    const ruleId = parseObjectIdParam(req.params.ruleId ?? "", "ruleId");
    const patch = parseAvailabilityPatchBody(req.body);
    const result = await patchAvailabilityRule(actor, ruleId, patch);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const deleteAvailabilityHandler: RequestHandler = async (req, res, next) => {
  try {
    const actor = requireActor(req);
    const ruleId = parseObjectIdParam(req.params.ruleId ?? "", "ruleId");
    await deleteAvailabilityRule(actor, ruleId);
    res.status(204).end();
  } catch (error) {
    next(error);
  }
};

export const getAvailableSlotsHandler: RequestHandler = async (req, res, next) => {
  try {
    requireActor(req);
    const doctorId = parseObjectIdParam(req.params.doctorId ?? "", "doctorId");
    const slotQuery = parseSlotQuery(req.query as Record<string, unknown>, doctorId);
    const result = await getAvailableSlots(slotQuery);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};
