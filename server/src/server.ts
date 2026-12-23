import type { Server } from "node:http";
import { createApp } from "./app";
import { connectDatabase, disconnectDatabase } from "./config/database";
import { env } from "./config/env";
import {
  startHoldExpiryScheduler,
  stopHoldExpiryScheduler,
} from "./modules/appointments/holdExpiryScheduler";

if (env.authConfigurationError) {
  console.error(
    `Authentication is not configured: ${env.authConfigurationError}`,
  );
}

const app = createApp();

const server: Server = app.listen(env.port, () => {
  console.log(`FastMed API listening on port ${env.port}`);
});

let shuttingDown = false;
let databaseRetryTimer: NodeJS.Timeout | undefined;

async function connectDatabaseWithRetry(): Promise<void> {
  const connected = await connectDatabase();
  if (connected || shuttingDown || !env.mongodbUri) {
    return;
  }

  databaseRetryTimer = setTimeout(() => {
    void connectDatabaseWithRetry();
  }, env.databaseRetryIntervalMs);
}

void connectDatabaseWithRetry();
startHoldExpiryScheduler();

function shutdown(signal: "SIGINT" | "SIGTERM"): void {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  stopHoldExpiryScheduler();
  if (databaseRetryTimer) {
    clearTimeout(databaseRetryTimer);
    databaseRetryTimer = undefined;
  }
  console.log(`Received ${signal}. Shutting down...`);

  server.close(async () => {
    try {
      await disconnectDatabase();
      console.log("Shutdown complete.");
      process.exit(0);
    } catch (error) {
      console.error(
        `Shutdown failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      process.exit(1);
    }
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
