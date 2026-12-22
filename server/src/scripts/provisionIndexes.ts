import type { Db, IndexDescription, IndexSpecification } from "mongodb";
import mongoose from "mongoose";
import { connectDatabase, disconnectDatabase } from "../config/database";
import { env } from "../config/env";
import { registeredModels, type RegisteredModel } from "../models";

const APPLY_FLAG = "--apply";
const EXPECTED_DATABASE_NAME = "fastmed";

const COMPARED_OPTIONS = [
  "unique",
  "partialFilterExpression",
  "sparse",
  "expireAfterSeconds",
  "collation",
  "hidden",
] as const;

interface DeclaredIndex {
  readonly name: string;
  readonly key: Record<string, unknown>;
  readonly options: Record<string, unknown>;
  readonly createSpec: IndexDescription;
}

interface ExistingIndex {
  readonly name: string;
  readonly key: Record<string, unknown>;
  readonly options: Record<string, unknown>;
}

type IndexStatus = "MATCH" | "MISSING" | "INCOMPATIBLE";

interface IndexPlanEntry {
  readonly status: IndexStatus;
  readonly declared: DeclaredIndex;
  readonly reasons: readonly string[];
}

interface CollectionPlan {
  readonly modelName: string;
  readonly collectionName: string;
  readonly model: RegisteredModel["model"];
  readonly collectionExists: boolean;
  readonly declaredIndexes: readonly DeclaredIndex[];
  readonly existingIndexes: readonly ExistingIndex[];
  readonly indexEntries: readonly IndexPlanEntry[];
  readonly unexpectedIndexNames: readonly string[];
}

function redact(message: string): string {
  return message.replace(/mongodb(?:\+srv)?:\/\/\S+/gi, "<redacted>");
}

function parseArgs(args: readonly string[]): { apply: boolean } {
  for (const arg of args) {
    if (arg !== APPLY_FLAG) {
      throw new Error(
        `Unknown argument "${arg}". Usage: npm run provision:indexes -- [${APPLY_FLAG}]`,
      );
    }
  }

  return { apply: args.includes(APPLY_FLAG) };
}

function defaultIndexName(key: Record<string, unknown>): string {
  return Object.entries(key)
    .map(([field, direction]) => `${field}_${String(direction)}`)
    .join("_");
}

function getDeclaredIndexes(entry: RegisteredModel): DeclaredIndex[] {
  return entry.model.schema.indexes().map(([rawKey, rawOptions]) => {
    const key = rawKey as IndexSpecification;
    const keyRecord = rawKey as Record<string, unknown>;
    const options = { ...(rawOptions as Record<string, unknown>) };
    const name =
      typeof options.name === "string"
        ? options.name
        : defaultIndexName(keyRecord);

    const cleanOptions: Record<string, unknown> = {};
    for (const [option, value] of Object.entries(options)) {
      if (!option.startsWith("_")) {
        cleanOptions[option] = value;
      }
    }

    const createSpec = { key, ...cleanOptions } as IndexDescription;
    return { name, key: keyRecord, options, createSpec };
  });
}

function orderedKeySignature(key: Record<string, unknown>): string {
  return Object.entries(key)
    .map(([field, direction]) => `${field}:${String(direction)}`)
    .join(",");
}

function canonicalize(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    const items = value.map(canonicalize);
    if (
      value.every(
        (item) =>
          typeof item === "string" ||
          typeof item === "number" ||
          typeof item === "boolean",
      )
    ) {
      items.sort();
    }
    return `[${items.join(",")}]`;
  }

  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalize(record[key])}`)
    .join(",")}}`;
}

function optionsSignature(options: Record<string, unknown>): string {
  const normalized: Record<string, unknown> = {};

  for (const option of COMPARED_OPTIONS) {
    const value = options[option];
    if (option === "unique" || option === "sparse" || option === "hidden") {
      if (value === true) {
        normalized[option] = true;
      }
    } else if (value !== undefined) {
      normalized[option] = value;
    }
  }

  return canonicalize(normalized);
}

function formatOptions(options: Record<string, unknown>): string {
  const parts: string[] = [];

  if (options.unique === true) {
    parts.push("unique");
  }
  if (options.partialFilterExpression !== undefined) {
    parts.push(`partial=${canonicalize(options.partialFilterExpression)}`);
  }
  if (options.sparse === true) {
    parts.push("sparse");
  }
  if (options.expireAfterSeconds !== undefined) {
    parts.push(`expireAfterSeconds=${String(options.expireAfterSeconds)}`);
  }
  if (options.collation !== undefined) {
    parts.push("collation");
  }
  if (options.hidden === true) {
    parts.push("hidden");
  }

  return parts.length > 0 ? ` [${parts.join(", ")}]` : "";
}

async function readExistingState(db: Db): Promise<{
  existingCollections: ReadonlySet<string>;
  existingIndexesByCollection: ReadonlyMap<string, readonly ExistingIndex[]>;
}> {
  const collections = await db.listCollections({}, { nameOnly: true }).toArray();
  const existingCollections = new Set(collections.map((collection) => collection.name));
  const existingIndexesByCollection = new Map<string, ExistingIndex[]>();

  for (const entry of registeredModels) {
    const collectionName = entry.model.collection.collectionName;
    if (!existingCollections.has(collectionName)) {
      continue;
    }

    const docs = await db.collection(collectionName).listIndexes().toArray();
    existingIndexesByCollection.set(
      collectionName,
      docs.map((doc) => ({
        name: String(doc.name),
        key: doc.key as Record<string, unknown>,
        options: doc as unknown as Record<string, unknown>,
      })),
    );
  }

  return { existingCollections, existingIndexesByCollection };
}

function buildPlan(
  existingCollections: ReadonlySet<string>,
  existingIndexesByCollection: ReadonlyMap<string, readonly ExistingIndex[]>,
): CollectionPlan[] {
  return registeredModels.map((entry) => {
    const collectionName = entry.model.collection.collectionName;
    const declaredIndexes = getDeclaredIndexes(entry);
    const existingIndexes = existingIndexesByCollection.get(collectionName) ?? [];
    const existingByName = new Map(existingIndexes.map((index) => [index.name, index]));
    const accountedFor = new Set<string>();

    const indexEntries: IndexPlanEntry[] = declaredIndexes.map((declared) => {
      const actualByName = existingByName.get(declared.name);

      if (!actualByName) {
        const sameKey = existingIndexes.find(
          (index) =>
            orderedKeySignature(index.key) === orderedKeySignature(declared.key),
        );
        if (sameKey) {
          accountedFor.add(sameKey.name);
          return {
            status: "INCOMPATIBLE",
            declared,
            reasons: [
              `expected index name "${declared.name}" but found "${sameKey.name}" with the same key`,
            ],
          };
        }
        return { status: "MISSING", declared, reasons: [] };
      }

      accountedFor.add(actualByName.name);
      const reasons: string[] = [];
      if (orderedKeySignature(actualByName.key) !== orderedKeySignature(declared.key)) {
        reasons.push("key fields, order, or directions differ");
      }
      if (
        optionsSignature(actualByName.options) !== optionsSignature(declared.options)
      ) {
        reasons.push("unique / partial / sparse / TTL / collation / hidden options differ");
      }

      return {
        status: reasons.length === 0 ? "MATCH" : "INCOMPATIBLE",
        declared,
        reasons,
      };
    });

    const unexpectedIndexNames = existingIndexes
      .filter((index) => index.name !== "_id_" && !accountedFor.has(index.name))
      .map((index) => index.name);

    return {
      modelName: entry.name,
      collectionName,
      model: entry.model,
      collectionExists: existingCollections.has(collectionName),
      declaredIndexes,
      existingIndexes,
      indexEntries,
      unexpectedIndexNames,
    };
  });
}

function reportPlan(plans: readonly CollectionPlan[], apply: boolean): void {
  const totalDeclared = plans.reduce((sum, plan) => sum + plan.declaredIndexes.length, 0);
  const statuses = plans.flatMap((plan) => plan.indexEntries);
  const missing = statuses.filter((entry) => entry.status === "MISSING").length;
  const incompatible = statuses.filter((entry) => entry.status === "INCOMPATIBLE").length;
  const matched = statuses.filter((entry) => entry.status === "MATCH").length;
  const unexpected = plans.reduce((sum, plan) => sum + plan.unexpectedIndexNames.length, 0);

  console.log(`FastMed index provisioning | mode=${apply ? "APPLY" : "DRY RUN"}`);
  console.log(`Connected database: ${mongoose.connection.name}`);
  console.log(`Registered models: ${plans.length} | declared indexes: ${totalDeclared}`);

  for (const plan of plans) {
    const existingSecondary = plan.existingIndexes.filter((index) => index.name !== "_id_").length;
    console.log(
      `\n${plan.modelName} -> ${plan.collectionName} | collection: ${plan.collectionExists ? "exists" : "missing"} | declared: ${plan.declaredIndexes.length} | existing secondary indexes: ${existingSecondary}`,
    );

    for (const entry of plan.indexEntries) {
      const spec = `${orderedKeySignature(entry.declared.key)}${formatOptions(entry.declared.options)}`;
      const reason = entry.reasons.length > 0 ? ` | ${entry.reasons.join("; ")}` : "";
      console.log(`  ${entry.status.padEnd(12)} ${entry.declared.name} | ${spec}${reason}`);
    }

    for (const name of plan.unexpectedIndexNames) {
      console.log(`  UNEXPECTED  ${name} (not declared; will not be dropped)`);
    }
  }

  console.log(
    `\nSummary: matched=${matched} missing=${missing} incompatible=${incompatible} unexpected=${unexpected}`,
  );
}

function isNamespaceExists(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === 48
  );
}

async function applyPlan(db: Db, plans: readonly CollectionPlan[]): Promise<number> {
  let failures = 0;

  for (const plan of plans) {
    if (!plan.collectionExists) {
      try {
        await db.createCollection(plan.collectionName);
        console.log(`Created collection: ${plan.collectionName}`);
      } catch (error) {
        if (isNamespaceExists(error)) {
          console.log(`Collection already exists: ${plan.collectionName}`);
        } else {
          failures += 1;
          console.error(
            `Failed to create collection ${plan.collectionName}: ${redact(
              error instanceof Error ? error.message : String(error),
            )}`,
          );
          continue;
        }
      }
    }

    const missing = plan.indexEntries.filter((entry) => entry.status === "MISSING");
    for (const entry of missing) {
      try {
        await plan.model.collection.createIndexes([entry.declared.createSpec]);
        console.log(`Created index: ${plan.collectionName}.${entry.declared.name}`);
      } catch (error) {
        failures += 1;
        console.error(
          `Failed to create index ${plan.collectionName}.${entry.declared.name}: ${redact(
            error instanceof Error ? error.message : String(error),
          )}`,
        );
      }
    }
  }

  return failures;
}

async function main(): Promise<void> {
  const { apply } = parseArgs(process.argv.slice(2));

  if (!env.mongodbUri) {
    console.error("MONGODB_URI is not configured; refusing to run provisioning.");
    process.exitCode = 1;
    return;
  }

  const connected = await connectDatabase();
  if (!connected || !mongoose.connection.db) {
    console.error("Could not connect to MongoDB; no provisioning actions were performed.");
    process.exitCode = 1;
    return;
  }

  try {
    const db = mongoose.connection.db;
    const { existingCollections, existingIndexesByCollection } = await readExistingState(db);
    const plans = buildPlan(existingCollections, existingIndexesByCollection);

    reportPlan(plans, apply);

    if (apply && mongoose.connection.name !== EXPECTED_DATABASE_NAME) {
      console.error(
        `Refusing to apply: expected connected database "${EXPECTED_DATABASE_NAME}" but found "${mongoose.connection.name}". No collections or indexes were created.`,
      );
      process.exitCode = 1;
      return;
    }

    const incompatible = plans.flatMap((plan) =>
      plan.indexEntries.filter((entry) => entry.status === "INCOMPATIBLE"),
    );
    if (incompatible.length > 0) {
      console.error(
        `\n${incompatible.length} incompatible existing index(es) detected; no changes applied. Resolve them manually before retrying.`,
      );
      process.exitCode = 1;
      return;
    }

    if (apply) {
      const failures = await applyPlan(db, plans);
      if (failures > 0) {
        console.error(`\nProvisioning finished with ${failures} error(s).`);
        process.exitCode = 1;
      } else {
        console.log(
          "\nProvisioning complete: missing collections and declared indexes created; existing indexes were not dropped or rebuilt.",
        );
      }
    } else {
      console.log("\nDry run complete: MongoDB was not modified. Use --apply to provision.");
    }
  } catch (error) {
    console.error(
      `Provisioning failed: ${redact(error instanceof Error ? error.message : String(error))}`,
    );
    process.exitCode = 1;
  } finally {
    await disconnectDatabase();
  }
}

void main();
