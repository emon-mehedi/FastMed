import type { RequestHandler } from "express";
import type { AppRole } from "../types/auth";
import { HttpError } from "../utils/httpError";

export function requireRoles(...roles: AppRole[]): RequestHandler {
  const allowed = new Set<AppRole>(roles);

  return (req, _res, next) => {
    const auth = req.auth;
    if (!auth) {
      next(new HttpError(401, "Authentication required."));
      return;
    }

    if (!allowed.has(auth.user.role)) {
      next(new HttpError(403, "You do not have permission to access this resource."));
      return;
    }

    next();
  };
}
