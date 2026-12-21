import {
  getDatabaseStatus,
  type DatabaseStatus,
} from "../../config/database";

export interface HealthStatus {
  status: "ok";
  application: "ok";
  database: {
    status: DatabaseStatus;
    connected: boolean;
  };
  uptime: number;
  timestamp: string;
}

export function getHealthStatus(): HealthStatus {
  const databaseStatus = getDatabaseStatus();

  return {
    status: "ok",
    application: "ok",
    database: {
      status: databaseStatus,
      connected: databaseStatus === "connected",
    },
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
  };
}
