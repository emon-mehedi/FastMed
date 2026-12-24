import { Router } from "express";
import { authenticate } from "../../middleware/authenticate";
import { requireRoles } from "../../middleware/authorize";
import {
  createDoctorHandler,
  getDoctorHandler,
  listDiscoverableDoctorsHandler,
  listDoctorsHandler,
  patchDoctorHandler,
  retryDoctorPromotionHandler,
} from "./doctor.controller";

export const doctorRouter = Router();

doctorRouter.post("/", authenticate, requireRoles("admin"), createDoctorHandler);
doctorRouter.post(
  "/:doctorId/onboarding/retry-promotion",
  authenticate,
  requireRoles("admin"),
  retryDoctorPromotionHandler,
);
doctorRouter.get("/", authenticate, requireRoles("admin"), listDoctorsHandler);
doctorRouter.get("/discover", authenticate, listDiscoverableDoctorsHandler);
doctorRouter.get("/:doctorId", authenticate, requireRoles("admin"), getDoctorHandler);
doctorRouter.patch("/:doctorId", authenticate, requireRoles("admin"), patchDoctorHandler);
