import { Router } from "express";
import { authenticate } from "../../middleware/authenticate";
import { requireRoles } from "../../middleware/authorize";
import {
  getAdminAccessExampleHandler,
  getMeHandler,
} from "./auth.controller";

export const authRouter = Router();

authRouter.get("/me", authenticate, getMeHandler);

// Example role-restricted endpoint demonstrating RBAC.
authRouter.get(
  "/admin/ping",
  authenticate,
  requireRoles("admin"),
  getAdminAccessExampleHandler,
);
