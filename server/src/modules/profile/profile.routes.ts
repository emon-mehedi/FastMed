import { Router } from "express";
import { authenticate } from "../../middleware/authenticate";
import { getProfileHandler, patchProfileHandler } from "./profile.controller";

export const profileRouter = Router();

profileRouter.get("/", authenticate, getProfileHandler);
profileRouter.patch("/", authenticate, patchProfileHandler);
