import type { RequestHandler } from "express";
import { HttpError } from "../../utils/httpError";
import { parseObjectIdParam } from "../../utils/requestValidation";
import {
  bookAppointment,
  cancelAppointment,
  changeAppointmentStatus,
  getAppointmentById,
  listAppointments,
  rescheduleAppointment,
} from "./appointment.service";
import {
  parseAppointmentListQuery,
  parseBookingBody,
  parseCancelBody,
  parseRescheduleBody,
  parseStatusBody,
} from "./appointment.validation";

function requireActor(req: Parameters<RequestHandler>[0]) {
  if (!req.auth) {
    throw new HttpError(401, "Authentication required.");
  }
  return req.auth.user;
}

export const bookAppointmentHandler: RequestHandler = async (req, res, next) => {
  try {
    const actor = requireActor(req);
    const input = parseBookingBody(req.body);
    const result = await bookAppointment(input, actor);
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
};

export const listAppointmentsHandler: RequestHandler = async (req, res, next) => {
  try {
    const actor = requireActor(req);
    const query = parseAppointmentListQuery(req.query as Record<string, unknown>);
    const result = await listAppointments(actor, query);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const getAppointmentHandler: RequestHandler = async (req, res, next) => {
  try {
    const actor = requireActor(req);
    const appointmentId = parseObjectIdParam(req.params.appointmentId ?? "", "appointmentId");
    const result = await getAppointmentById(actor, appointmentId);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const cancelAppointmentHandler: RequestHandler = async (req, res, next) => {
  try {
    const actor = requireActor(req);
    const appointmentId = parseObjectIdParam(req.params.appointmentId ?? "", "appointmentId");
    const input = parseCancelBody(req.body);
    const result = await cancelAppointment(actor, appointmentId, input);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const rescheduleAppointmentHandler: RequestHandler = async (req, res, next) => {
  try {
    const actor = requireActor(req);
    const appointmentId = parseObjectIdParam(req.params.appointmentId ?? "", "appointmentId");
    const input = parseRescheduleBody(req.body);
    const result = await rescheduleAppointment(actor, appointmentId, input);
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
};

export const changeAppointmentStatusHandler: RequestHandler = async (req, res, next) => {
  try {
    const actor = requireActor(req);
    const appointmentId = parseObjectIdParam(req.params.appointmentId ?? "", "appointmentId");
    const input = parseStatusBody(req.body);
    const result = await changeAppointmentStatus(actor, appointmentId, input);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};
