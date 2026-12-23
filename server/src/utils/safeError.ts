export interface SafeErrorMetadata {
  errorName: string;
  errorCode?: string | number;
}

/**
 * Returns only non-sensitive identifiers from an unknown error for logging.
 * Messages, stacks, request data, and credentials are intentionally excluded.
 */
export function getSafeErrorMetadata(error: unknown): SafeErrorMetadata {
  if (!error || typeof error !== "object") {
    return { errorName: "UnknownError" };
  }

  const record = error as { name?: unknown; code?: unknown };
  const errorName =
    typeof record.name === "string" && record.name.trim()
      ? record.name
      : "Error";
  const code = record.code;

  if (typeof code === "number" || typeof code === "string") {
    return { errorName, errorCode: code };
  }

  return { errorName };
}
