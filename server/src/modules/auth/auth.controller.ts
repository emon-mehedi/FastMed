import type { RequestHandler } from "express";
import { HttpError } from "../../utils/httpError";
import { getCurrentUser } from "./auth.service";

export const getMeHandler: RequestHandler = async (req, res, next) => {
  try {
    if (!req.auth) {
      throw new HttpError(401, "Authentication required.");
    }
    const result = await getCurrentUser(req.auth.user);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const getAdminAccessExampleHandler: RequestHandler = (_req, res) => {
  res.status(200).json({
    ok: true,
    message: "Admin access granted.",
  });
};
