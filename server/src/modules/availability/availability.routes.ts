import { Router } from "express";
import { authenticate } from "../../middleware/authenticate";
import { requireRoles } from "../../middleware/authorize";
import {
  createAvailabilityForDoctorHandler,
  createAvailabilityHandler,
  deleteAvailabilityHandler,
  getAvailableSlotsHandler,
  getAvailabilityRuleHandler,
  listAvailabilityForDoctorHandler,
  listAvailabilityHandler,
  patchAvailabilityHandler,
} from "./availability.controller";

export const availabilityRouter = Router();

availabilityRouter.get("/doctors/:doctorId/slots", authenticate, getAvailableSlotsHandler);
availabilityRouter.get(
  "/doctors/:doctorId",
  authenticate,
  requireRoles("admin"),
  listAvailabilityForDoctorHandler,
);
availabilityRouter.post(
  "/doctors/:doctorId",
  authenticate,
  requireRoles("admin"),
  createAvailabilityForDoctorHandler,
);

availabilityRouter.get("/", authenticate, requireRoles("doctor", "admin"), listAvailabilityHandler);
availabilityRouter.post("/", authenticate, requireRoles("doctor"), createAvailabilityHandler);
availabilityRouter.get("/:ruleId", authenticate, requireRoles("doctor", "admin"), getAvailabilityRuleHandler);
availabilityRouter.patch("/:ruleId", authenticate, requireRoles("doctor", "admin"), patchAvailabilityHandler);
availabilityRouter.delete("/:ruleId", authenticate, requireRoles("doctor", "admin"), deleteAvailabilityHandler);
