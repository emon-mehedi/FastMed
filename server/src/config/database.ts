import mongoose from "mongoose";
import { env } from "./env";

export type DatabaseStatus =
  | "connected"
  | "connecting"
  | "disconnecting"
  | "disconnected";

let connectInFlight: Promise<boolean> | null = null;

function redactSecrets(message: string): string {
  return message
    .replace(/(mongodb(?:\+srv)?:\/\/[^:/@\s]+:)[^@\s]+@/gi, "$1<redacted>@")
    .replace(/([?&](?:password|pwd)=)[^&\s]+/gi, "$1<redacted>");
}

function describeError(error: unknown): string {
  const message =
    error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return redactSecrets(message);
}

export function getDatabaseStatus(): DatabaseStatus {
  switch (mongoose.connection.readyState) {
    case 0:
      return "disconnected";
    case 1:
      return "connected";
    case 2:
      return "connecting";
    case 3:
      return "disconnecting";
    default:
      return "disconnected";
  }
}

export async function connectDatabase(): Promise<boolean> {
  if (!env.mongodbUri) {
    console.warn(
      "MONGODB_URI is not configured; MongoDB features are disabled.",
    );
    return false;
  }

  if (mongoose.connection.readyState === 1) {
    return true;
  }

  if (connectInFlight) {
    return connectInFlight;
  }

  connectInFlight = mongoose
    .connect(env.mongodbUri, {
      serverSelectionTimeoutMS: 5000,
      // Collections and indexes are provisioned explicitly via the opt-in
      // `npm run provision:indexes -- --apply` script, never implicitly at startup.
      autoIndex: false,
      autoCreate: false,
    })
    .then(() => {
      console.log("MongoDB connected.");
      return true;
    })
    .catch((error: unknown) => {
      console.error(
        `MongoDB connection failed. Check MONGODB_URI and network access. Details: ${describeError(error)}`,
      );
      return false;
    })
    .finally(() => {
      connectInFlight = null;
    });

  return connectInFlight;
}

export async function disconnectDatabase(): Promise<void> {
  if (
    mongoose.connection.readyState === 0 ||
    mongoose.connection.readyState === 3
  ) {
    return;
  }

  await mongoose.disconnect();
  console.log("MongoDB disconnected.");
}
