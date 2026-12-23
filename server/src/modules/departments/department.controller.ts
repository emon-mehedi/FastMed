import type { RequestHandler } from "express";
import { HttpError } from "../../utils/httpError";
import { parseIncludeInactiveQuery, parseObjectIdParam, parsePagination } from "../../utils/requestValidation";
import { createDepartment, getDepartmentById, listDepartments, patchDepartment } from "./department.service";
import { parseDepartmentCreateBody, parseDepartmentPatchBody } from "./department.validation";

export const listDepartmentsHandler: RequestHandler = async (req, res, next) => {
  try {
    if (!req.auth) {
      throw new HttpError(401, "Authentication required.");
    }

    const clinicId = parseObjectIdParam(req.params.clinicId ?? "", "clinicId");
    const query = req.query as Record<string, unknown>;
    const pagination = parsePagination(query);
    const includeInactive = parseIncludeInactiveQuery(query, req.auth.user.role === "admin");
    const result = await listDepartments(clinicId, pagination, includeInactive);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const getDepartmentHandler: RequestHandler = async (req, res, next) => {
  try {
    if (!req.auth) {
      throw new HttpError(401, "Authentication required.");
    }

    const clinicId = parseObjectIdParam(req.params.clinicId ?? "", "clinicId");
    const departmentId = parseObjectIdParam(req.params.departmentId ?? "", "departmentId");
    const query = req.query as Record<string, unknown>;
    const includeInactive = parseIncludeInactiveQuery(query, req.auth.user.role === "admin");
    const result = await getDepartmentById(clinicId, departmentId, includeInactive);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const createDepartmentHandler: RequestHandler = async (req, res, next) => {
  try {
    if (!req.auth) {
      throw new HttpError(401, "Authentication required.");
    }

    const clinicId = parseObjectIdParam(req.params.clinicId ?? "", "clinicId");
    const input = parseDepartmentCreateBody(req.body);
    const result = await createDepartment(clinicId, input);
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
};

export const patchDepartmentHandler: RequestHandler = async (req, res, next) => {
  try {
    if (!req.auth) {
      throw new HttpError(401, "Authentication required.");
    }

    const clinicId = parseObjectIdParam(req.params.clinicId ?? "", "clinicId");
    const departmentId = parseObjectIdParam(req.params.departmentId ?? "", "departmentId");
    const patch = parseDepartmentPatchBody(req.body);
    const result = await patchDepartment(clinicId, departmentId, patch);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};
