import type { RequestHandler } from "express";
import { HttpError } from "../../utils/httpError";
import { parseIncludeInactiveQuery, parseObjectIdParam, parsePagination } from "../../utils/requestValidation";
import { discoverActiveDoctors, parseDoctorDiscoveryQuery } from "./doctorDiscovery";
import { createDoctor, getDoctorById, listDoctors, patchDoctor, retryDoctorPromotion } from "./doctor.service";
import { parseDoctorCreateBody, parseDoctorPatchBody, parseRetryPromotionBody } from "./doctor.validation";

export const listDiscoverableDoctorsHandler: RequestHandler = async (req, res, next) => {
  try {
    if (!req.auth) {
      throw new HttpError(401, "Authentication required.");
    }

    const query = parseDoctorDiscoveryQuery(req.query as Record<string, unknown>);
    const result = await discoverActiveDoctors(query);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const createDoctorHandler: RequestHandler = async (req, res, next) => {
  try {
    if (!req.auth) {
      throw new HttpError(401, "Authentication required.");
    }

    const input = parseDoctorCreateBody(req.body);
    const result = await createDoctor(input, req.auth.user.id);
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
};

export const retryDoctorPromotionHandler: RequestHandler = async (req, res, next) => {
  try {
    if (!req.auth) {
      throw new HttpError(401, "Authentication required.");
    }

    const doctorId = parseObjectIdParam(req.params.doctorId ?? "", "doctorId");
    parseRetryPromotionBody(req.body);
    const result = await retryDoctorPromotion(doctorId, req.auth.user.id);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const listDoctorsHandler: RequestHandler = async (req, res, next) => {
  try {
    if (!req.auth) {
      throw new HttpError(401, "Authentication required.");
    }

    const query = req.query as Record<string, unknown>;
    const pagination = parsePagination(query);
    const includeInactive = parseIncludeInactiveQuery(query, req.auth.user.role === "admin");
    const result = await listDoctors(pagination, includeInactive);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const getDoctorHandler: RequestHandler = async (req, res, next) => {
  try {
    if (!req.auth) {
      throw new HttpError(401, "Authentication required.");
    }

    const doctorId = parseObjectIdParam(req.params.doctorId ?? "", "doctorId");
    const query = req.query as Record<string, unknown>;
    const includeInactive = parseIncludeInactiveQuery(query, req.auth.user.role === "admin");
    const result = await getDoctorById(doctorId, includeInactive);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const patchDoctorHandler: RequestHandler = async (req, res, next) => {
  try {
    if (!req.auth) {
      throw new HttpError(401, "Authentication required.");
    }

    const doctorId = parseObjectIdParam(req.params.doctorId ?? "", "doctorId");
    const patch = parseDoctorPatchBody(req.body);
    const result = await patchDoctor(doctorId, patch, req.auth.user.id);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};
