import type { RequestHandler } from "express";
import { HttpError } from "../utils/httpError";

export const notFound: RequestHandler = (_req, _res, next) => {
  next(new HttpError(404, "Resource not found"));
};
