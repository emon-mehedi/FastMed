import test from "node:test";
import assert from "node:assert/strict";

// Tests actual installed Better Auth behavior (v1.7.31) for additionalFields input:false.
import { parseUserInput } from "../../node_modules/better-auth/dist/db/schema.mjs";
import { buildAuthOptions } from "../config/auth";

const options = buildAuthOptions(undefined);

test("Better Auth actual behavior: registration ignores client-supplied role and applies default", () => {
  const result = parseUserInput(options, { name: "Alice", email: "a@example.com", role: "admin" }, "create");
  assert.equal((result as { role?: unknown }).role, "patient");
});

test("Better Auth actual behavior: update rejects client-supplied role", () => {
  assert.throws(
    () => parseUserInput(options, { role: "admin" }, "update"),
    (error: unknown) => {
      const message = String((error as { message?: unknown } | null)?.message ?? error);
      return message.toLowerCase().includes("not allowed") || message.toLowerCase().includes("role");
    },
  );
});
