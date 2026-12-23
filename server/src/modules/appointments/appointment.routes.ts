import { Router } from "express";
import { authenticate } from "../../middleware/authenticate";
import { requireRoles } from "../../middleware/authorize";
import {
  bookAppointmentHandler,
  cancelAppointmentHandler,
  changeAppointmentStatusHandler,
  getAppointmentHandler,
  listAppointmentsHandler,
  rescheduleAppointmentHandler,
} from "./appointment.controller";

export const appointmentRouter = Router();

const APPOINTMENT_ROLES = requireRoles("patient", "doctor", "admin");

appointmentRouter.post("/", authenticate, requireRoles("patient"), bookAppointmentHandler);
appointmentRouter.get("/", authenticate, APPOINTMENT_ROLES, listAppointmentsHandler);
appointmentRouter.get("/:appointmentId", authenticate, APPOINTMENT_ROLES, getAppointmentHandler);
appointmentRouter.post(
  "/:appointmentId/cancel",
  authenticate,
  APPOINTMENT_ROLES,
  cancelAppointmentHandler,
);
appointmentRouter.post(
  "/:appointmentId/reschedule",
  authenticate,
  APPOINTMENT_ROLES,
  rescheduleAppointmentHandler,
);
appointmentRouter.patch(
  "/:appointmentId/status",
  authenticate,
  APPOINTMENT_ROLES,
  changeAppointmentStatusHandler,
);
