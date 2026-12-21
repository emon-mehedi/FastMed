import type { ErrorRequestHandler } from "express";
import { env } from "../config/env";
import { HttpError } from "../utils/httpError";

export const errorHandler: ErrorRequestHandler = (
  error,
  _req,
  res,
  _next,
) => {
  const isHttpError = error instanceof HttpError;
  const statusCode = isHttpError ? error.statusCode : 500;
  const message = isHttpError ? error.message : "Internal server error";

  if (!isHttpError && env.nodeEnv === "development") {
    console.error(error);
  }

  res.status(statusCode).json({
    error: {
      message,
      ...(env.nodeEnv === "development" && !isHttpError
        ? { stack: error.stack }
        : {}),
    },
  });
};
