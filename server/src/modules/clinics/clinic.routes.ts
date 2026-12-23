import { Router } from "express";
import { authenticate } from "../../middleware/authenticate";
import { requireRoles } from "../../middleware/authorize";
import { departmentRouter } from "../departments/department.routes";
import {
  createClinicHandler,
  getClinicHandler,
  listClinicsHandler,
  patchClinicHandler,
} from "./clinic.controller";

export const clinicRouter = Router();

clinicRouter.get("/", authenticate, listClinicsHandler);
clinicRouter.post("/", authenticate, requireRoles("admin"), createClinicHandler);
clinicRouter.use("/:clinicId/departments", departmentRouter);
clinicRouter.get("/:clinicId", authenticate, getClinicHandler);
clinicRouter.patch("/:clinicId", authenticate, requireRoles("admin"), patchClinicHandler);
