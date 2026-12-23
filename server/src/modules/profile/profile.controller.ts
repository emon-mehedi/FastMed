import type { RequestHandler } from "express";
import { HttpError } from "../../utils/httpError";
import { getProfile, patchProfile } from "./profile.service";
import { parseProfilePatchBody } from "./profile.validation";

export const getProfileHandler: RequestHandler = async (req, res, next) => {
  try {
    if (!req.auth) {
      throw new HttpError(401, "Authentication required.");
    }

    const result = await getProfile(req.auth.user.id, req.auth.user.name ?? null);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const patchProfileHandler: RequestHandler = async (req, res, next) => {
  try {
    if (!req.auth) {
      throw new HttpError(401, "Authentication required.");
    }

    const patch = parseProfilePatchBody(req.body);
    const result = await patchProfile(
      req.auth.user.id,
      patch,
      req.auth.user.name ?? null,
    );
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};
