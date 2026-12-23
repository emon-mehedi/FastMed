import cors from "cors";
import express from "express";
import helmet from "helmet";
import { toNodeHandler } from "better-auth/node";
import { AUTH_CLIENT_IP_HEADER, getAuth } from "./config/auth";
import { getDatabaseStatus } from "./config/database";
import { env } from "./config/env";
import { errorHandler } from "./middleware/errorHandler";
import { notFound } from "./middleware/notFound";
import { appointmentRouter } from "./modules/appointments/appointment.routes";
import { authRouter } from "./modules/auth/auth.routes";
import { availabilityRouter } from "./modules/availability/availability.routes";
import { clinicRouter } from "./modules/clinics/clinic.routes";
import { doctorRouter } from "./modules/doctors/doctor.routes";
import { healthRouter } from "./modules/health/health.routes";
import { profileRouter } from "./modules/profile/profile.routes";
import { getSafeErrorMetadata } from "./utils/safeError";

function sendAuthUnavailable(res: express.Response): void {
  res.setHeader("Retry-After", "5");
  res.status(503).json({
    error: {
      message: "Authentication service temporarily unavailable.",
    },
  });
}

export function createApp() {
  const app = express();

  app.set("trust proxy", env.trustProxy);
  app.use(helmet());
  app.use(
    cors({
      origin: env.frontendOrigin,
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization"],
    }),
  );

  // Resolve the client IP using Express's trusted-proxy configuration and
  // overwrite the internal header so clients cannot spoof their rate-limit key.
  app.use((req, _res, next) => {
    delete req.headers[AUTH_CLIENT_IP_HEADER];
    const clientIp = req.ip || req.socket.remoteAddress;
    if (clientIp) {
      req.headers[AUTH_CLIENT_IP_HEADER] = clientIp;
    }
    next();
  });

  // Better Auth handler must be mounted before express.json() so it can read
  // the raw request body. It is initialized lazily after MongoDB connects.
  app.all("/api/auth/*splat", async (req, res, next) => {
    try {
      if (!env.authSecret || getDatabaseStatus() !== "connected") {
        sendAuthUnavailable(res);
        return;
      }

      const handler = toNodeHandler(getAuth());
      await handler(req, res);
    } catch (error) {
      if (!env.authSecret || getDatabaseStatus() !== "connected") {
        sendAuthUnavailable(res);
        return;
      }
      console.error("Better Auth handler failure.", {
        event: "auth.handler_failure",
        ...getSafeErrorMetadata(error),
      });
      next(error);
    }
  });

  app.use(express.json());

  app.use("/api/health", healthRouter);
  app.use("/api/profile", profileRouter);
  app.use("/api/clinics", clinicRouter);
  app.use("/api/doctors", doctorRouter);
  app.use("/api/availability", availabilityRouter);
  app.use("/api/appointments", appointmentRouter);
  app.use("/api", authRouter);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
