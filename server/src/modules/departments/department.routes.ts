import { Router } from "express";
import { authenticate } from "../../middleware/authenticate";
import { requireRoles } from "../../middleware/authorize";
import {
  createDepartmentHandler,
  getDepartmentHandler,
  listDepartmentsHandler,
  patchDepartmentHandler,
} from "./department.controller";

export const departmentRouter = Router({ mergeParams: true });

departmentRouter.get("/", authenticate, listDepartmentsHandler);
departmentRouter.post("/", authenticate, requireRoles("admin"), createDepartmentHandler);
departmentRouter.get("/:departmentId", authenticate, getDepartmentHandler);
departmentRouter.patch("/:departmentId", authenticate, requireRoles("admin"), patchDepartmentHandler);
