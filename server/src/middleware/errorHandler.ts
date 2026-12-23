import type { ErrorRequestHandler } from "express";
import { HttpError } from "../utils/httpError";
import { getSafeErrorMetadata } from "../utils/safeError";

export const errorHandler: ErrorRequestHandler = (
  error,
  req,
  res,
  _next,
) => {
  const isHttpError = error instanceof HttpError;
  const statusCode = isHttpError ? error.statusCode : 500;
  const message = isHttpError ? error.message : "Internal server error";

  if (!isHttpError) {
    console.error("Unhandled request error.", {
      event: "http.unhandled_error",
      method: req.method,
      path: req.path,
      ...getSafeErrorMetadata(error),
    });
  }

  res.status(statusCode).json({
    error: {
      message,
    },
  });
};
