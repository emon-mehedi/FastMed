import type { RequestHandler } from "express";
import { getHealth } from "./health.service";

export const getHealthHandler: RequestHandler = (_req, res) => {
  res.status(200).json(getHealth());
};
