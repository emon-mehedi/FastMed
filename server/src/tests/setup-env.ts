// Deterministic test environment. Loaded before test modules via --import so
// local .env files cannot influence tests or trigger real Atlas connections.
process.env.NODE_ENV = "test";
process.env.BETTER_AUTH_SECRET =
  "fastmed-test-only-deterministic-secret-value-32chars";
process.env.BETTER_AUTH_URL = "http://localhost:4000";
process.env.FRONTEND_ORIGIN = "http://localhost:3000";
process.env.MONGODB_URI = "";
process.env.GOOGLE_CLIENT_ID = "";
process.env.GOOGLE_CLIENT_SECRET = "";
process.env.AUTH_RATE_LIMIT_WINDOW = "60";
process.env.AUTH_RATE_LIMIT_MAX = "100";
process.env.AUTH_SIGN_IN_WINDOW = "60";
process.env.AUTH_SIGN_IN_MAX = "3";
process.env.AUTH_SIGN_UP_WINDOW = "600";
process.env.AUTH_SIGN_UP_MAX = "2";
process.env.AUTH_PASSWORD_RESET_WINDOW = "600";
process.env.AUTH_PASSWORD_RESET_MAX = "2";
process.env.AUTH_SENSITIVE_OPERATION_WINDOW = "600";
process.env.AUTH_SENSITIVE_OPERATION_MAX = "2";
