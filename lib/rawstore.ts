import { GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getPool } from "./db.ts";

type StoreMode = "s3" | "db" | "none";
let client: S3Client | undefined;
const mode = (): StoreMode => {
  const value = process.env.RAW_STORE ?? "none";
  if (value === "s3" || value === "db" || value === "none") return value;
  throw new Error("RAW_STORE must be s3, db, or none");
};
function bucket(): string { const value = process.env.RAW_BUCKET; if (!value) throw new Error("RAW_BUCKET is required when RAW_STORE=s3"); return value; }
function s3(): S3Client { client ??= new S3Client({}); return client; }

export async function saveRaw(key: string, text: string): Promise<string | null> {
  if (mode() === "s3") { await s3().send(new PutObjectCommand({ Bucket: bucket(), Key: key, Body: text, ContentType: "application/json" })); return `s3:${key}`; }
  if (mode() === "db") { await getPool("writer").query("INSERT INTO raw_payload (key, body) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING", [key, text]); return `db:${key}`; }
  return null;
}

export async function listRaw(prefix: string): Promise<string[]> {
  if (mode() === "db") { const result = await getPool("writer").query<{ key: string }>("SELECT key FROM raw_payload WHERE key LIKE $1 ORDER BY key", [`${prefix}%`]); return result.rows.map(({ key }) => key); }
  if (mode() !== "s3") return [];
  const keys: string[] = []; let token: string | undefined;
  do { const result = await s3().send(new ListObjectsV2Command({ Bucket: bucket(), Prefix: prefix, ContinuationToken: token })); for (const item of result.Contents ?? []) if (item.Key) keys.push(item.Key); token = result.IsTruncated ? result.NextContinuationToken : undefined; } while (token);
  return keys.sort();
}

export async function loadRaw(key: string): Promise<string | null> {
  if (mode() === "db") { const result = await getPool("writer").query<{ body: string }>("SELECT body FROM raw_payload WHERE key = $1", [key]); return result.rows[0]?.body ?? null; }
  if (mode() !== "s3") return null;
  const result = await s3().send(new GetObjectCommand({ Bucket: bucket(), Key: key }));
  return result.Body ? result.Body.transformToString() : null;
}
