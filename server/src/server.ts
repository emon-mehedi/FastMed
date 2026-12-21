import type { Server } from "node:http";
import { createApp } from "./app";
import { connectDatabase, disconnectDatabase } from "./config/database";
import { env } from "./config/env";

const app = createApp();

const server: Server = app.listen(env.port, () => {
  console.log(`FastMed API listening on port ${env.port}`);
});

void connectDatabase();

let shuttingDown = false;

function shutdown(signal: "SIGINT" | "SIGTERM"): void {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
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
