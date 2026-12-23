import type { RequestHandler } from "express";
import { HttpError } from "../../utils/httpError";
import { parseIncludeInactiveQuery, parseObjectIdParam, parsePagination } from "../../utils/requestValidation";
import { createClinic, getClinicById, listClinics, patchClinic } from "./clinic.service";
import { parseClinicCreateBody, parseClinicPatchBody } from "./clinic.validation";

export const listClinicsHandler: RequestHandler = async (req, res, next) => {
  try {
    if (!req.auth) {
      throw new HttpError(401, "Authentication required.");
    }

    const query = req.query as Record<string, unknown>;
    const pagination = parsePagination(query);
    const includeInactive = parseIncludeInactiveQuery(query, req.auth.user.role === "admin");
    const result = await listClinics(pagination, includeInactive);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const getClinicHandler: RequestHandler = async (req, res, next) => {
  try {
    if (!req.auth) {
      throw new HttpError(401, "Authentication required.");
    }

    const clinicId = parseObjectIdParam(req.params.clinicId ?? "", "clinicId");
    const query = req.query as Record<string, unknown>;
    const includeInactive = parseIncludeInactiveQuery(query, req.auth.user.role === "admin");
    const result = await getClinicById(clinicId, includeInactive);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const createClinicHandler: RequestHandler = async (req, res, next) => {
  try {
    if (!req.auth) {
      throw new HttpError(401, "Authentication required.");
    }

    const input = parseClinicCreateBody(req.body);
    const result = await createClinic(input);
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
};

export const patchClinicHandler: RequestHandler = async (req, res, next) => {
  try {
    if (!req.auth) {
      throw new HttpError(401, "Authentication required.");
    }

    const clinicId = parseObjectIdParam(req.params.clinicId ?? "", "clinicId");
    const patch = parseClinicPatchBody(req.body);
    const result = await patchClinic(clinicId, patch);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};
