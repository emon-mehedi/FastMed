import test, { afterEach, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import mongoose from "mongoose";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { createApp } from "../app";
import {
  AUTH_CLIENT_IP_HEADER,
  buildAuthOptions,
  resetAuthInstanceForTests,
  setAuthInstanceForTests,
} from "../config/auth";
import { env } from "../config/env";

function setDbReady(ready: boolean) {
  (mongoose.connection as unknown as { readyState: number }).readyState = ready ? 1 : 0;
}

function createMemoryDatabase() {
  return {
    user: [],
    session: [],
    account: [],
    verification: [],
    jwks: [],
    rateLimit: [],
  };
}

function createMemoryAuth() {
  return betterAuth(
    buildAuthOptions(memoryAdapter(createMemoryDatabase()) as never),
  );
}

async function startApp(): Promise<{ server: Server; baseUrl: string }> {
  const server = createApp().listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address() as AddressInfo;
  return { server, baseUrl: `http://127.0.0.1:${address.port}` };
}

async function closeServer(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

function signInRequest(baseUrl: string, headers: Record<string, string> = {}) {
  return fetch(`${baseUrl}/api/auth/sign-in/email`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: env.frontendOrigin,
      ...headers,
    },
    body: JSON.stringify({
      email: "nobody@example.com",
      password: "wrong-password",
    }),
  });
}

beforeEach(() => {
  resetAuthInstanceForTests();
  mock.restoreAll();
  setDbReady(false);
});

afterEach(() => {
  setDbReady(false);
  resetAuthInstanceForTests();
});

test("configured Better Auth rate limits protect sensitive auth routes", () => {
  const options = buildAuthOptions(undefined);
  const customRules = options.rateLimit?.customRules;

  assert.deepEqual(customRules?.["/sign-in/*"], { window: 60, max: 3 });
  assert.deepEqual(customRules?.["/sign-up/*"], { window: 600, max: 2 });
  assert.deepEqual(customRules?.["/request-password-reset"], {
    window: 600,
    max: 2,
  });
  assert.deepEqual(customRules?.["/change-password"], {
    window: 600,
    max: 2,
  });
  assert.equal(options.rateLimit?.enabled, true);
  assert.equal(options.rateLimit?.storage, "memory");
});

test("actual Better Auth rate limiting keys by trusted client IP and ignores spoofed X-Forwarded-For", async () => {
  const auth = createMemoryAuth();

  async function attempt(clientIp: string, forwardedFor: string): Promise<number> {
    const response = await auth.handler(
      new Request(`${env.authBaseUrl}/api/auth/sign-in/email`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: env.frontendOrigin,
          [AUTH_CLIENT_IP_HEADER]: clientIp,
          "x-forwarded-for": forwardedFor,
        },
        body: JSON.stringify({
          email: "nobody@example.com",
          password: "wrong-password",
        }),
      }),
    );
    return response.status;
  }

  assert.equal(await attempt("203.0.113.10", "198.51.100.1"), 401);
  assert.equal(await attempt("203.0.113.10", "198.51.100.2"), 401);
  assert.equal(await attempt("203.0.113.10", "198.51.100.3"), 401);
  assert.equal(await attempt("203.0.113.10", "198.51.100.4"), 429);

  // Different trusted client IP has an independent bucket.
  assert.equal(await attempt("203.0.113.11", "198.51.100.4"), 401);
});

test("Express route ignores spoofed client IP headers for rate limiting", async () => {
  setDbReady(true);
  const auth = createMemoryAuth();
  setAuthInstanceForTests(auth);
  const { server, baseUrl } = await startApp();

  try {
    const statuses: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      const response = await signInRequest(baseUrl, {
        "x-forwarded-for": `198.51.100.${i + 1}`,
        [AUTH_CLIENT_IP_HEADER]: `203.0.113.${i + 20}`,
      });
      statuses.push(response.status);
    }
    assert.deepEqual(statuses, [401, 401, 401, 429]);
  } finally {
    await closeServer(server);
  }
});

test("auth routes return controlled 503 while database is unavailable and recover when ready", async () => {
  setDbReady(false);
  const { server, baseUrl } = await startApp();

  try {
    const unavailable = await signInRequest(baseUrl);
    assert.equal(unavailable.status, 503);
    assert.equal(unavailable.headers.get("retry-after"), "5");
    assert.deepEqual(await unavailable.json(), {
      error: {
        message: "Authentication service temporarily unavailable.",
      },
    });

    const health = await fetch(`${baseUrl}/api/health`);
    assert.equal(health.status, 200);
    const healthBody = (await health.json()) as {
      database: { connected: boolean; status: string };
    };
    assert.equal(healthBody.database.connected, false);
    assert.equal(healthBody.database.status, "disconnected");

    setAuthInstanceForTests({
      handler: async () =>
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    });
    setDbReady(true);

    const recovered = await signInRequest(baseUrl);
    assert.equal(recovered.status, 200);
    assert.deepEqual(await recovered.json(), { ok: true });
  } finally {
    await closeServer(server);
  }
});
