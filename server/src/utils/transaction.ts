import mongoose, { type ClientSession } from "mongoose";

function isTransactionUnavailableError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const record = error as { code?: unknown; message?: unknown };
  if (record.code === 20 || record.code === 72) return true;
  return (
    typeof record.message === "string" &&
    (record.message.includes("Transaction numbers are only allowed on a replica set member or mongos") ||
      record.message.includes("Transaction not started") ||
      record.message.includes("TransactionCoordinator"))
  );
}

/**
 * Runs an operation inside a MongoDB transaction on Atlas replica sets.
 * Falls back to a sessionless execution only when the deployment does not
 * support transactions; database-level unique partial indexes remain the final
 * concurrency safeguard in that fallback mode.
 *
 * The callback must accept an optional ClientSession and pass it to every
 * read/write in the unit of work.
 */
export async function runWithTransaction<T>(
  operation: (session?: ClientSession) => Promise<T>,
): Promise<T> {
  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await operation(session);
    });
    return result;
  } catch (error) {
    if (!isTransactionUnavailableError(error)) {
      throw error;
    }
    return operation(undefined);
  } finally {
    await session.endSession();
  }
}
