import { getPool } from "./db.js";

let s3;

async function s3Client() {
  if (!s3) {
    const { S3Client } = await import("@aws-sdk/client-s3");
    s3 = new S3Client({});
  }
  return s3;
}

const mode = () => process.env.RAW_STORE || "none";

// Saves one API wrapper before it is parsed. Returns an address such as s3:raw/... or db:raw/....
export async function saveRaw(key, text) {
  if (mode() === "s3") {
    if (!process.env.RAW_BUCKET) throw new Error("RAW_BUCKET is required when RAW_STORE=s3");
    const { PutObjectCommand } = await import("@aws-sdk/client-s3");
    const client = await s3Client();
    await client.send(
      new PutObjectCommand({
        Bucket: process.env.RAW_BUCKET,
        Key: key,
        Body: text,
        ContentType: "application/json",
      }),
    );
    return `s3:${key}`;
  }
  if (mode() === "db") {
    await getPool("writer").query(
      "INSERT INTO raw_payload (key, body) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING",
      [key, text],
    );
    return `db:${key}`;
  }
  return null;
}

// Lists raw keys by prefix for replay.
export async function listRaw(prefix) {
  if (mode() === "db") {
    const result = await getPool("writer").query(
      "SELECT key FROM raw_payload WHERE key LIKE $1 ORDER BY key",
      [`${prefix}%`],
    );
    return result.rows.map((row) => row.key);
  }
  if (mode() === "s3") {
    if (!process.env.RAW_BUCKET) throw new Error("RAW_BUCKET is required when RAW_STORE=s3");
    const { ListObjectsV2Command } = await import("@aws-sdk/client-s3");
    const client = await s3Client();
    const keys = [];
    let token;
    do {
      const result = await client.send(
        new ListObjectsV2Command({ Bucket: process.env.RAW_BUCKET, Prefix: prefix, ContinuationToken: token }),
      );
      for (const item of result.Contents || []) keys.push(item.Key);
      token = result.IsTruncated ? result.NextContinuationToken : undefined;
    } while (token);
    return keys.sort();
  }
  return [];
}

export async function loadRaw(key) {
  if (mode() === "db") {
    const result = await getPool("writer").query("SELECT body FROM raw_payload WHERE key = $1", [key]);
    return result.rows[0]?.body || null;
  }
  if (mode() === "s3") {
    if (!process.env.RAW_BUCKET) throw new Error("RAW_BUCKET is required when RAW_STORE=s3");
    const { GetObjectCommand } = await import("@aws-sdk/client-s3");
    const client = await s3Client();
    const result = await client.send(new GetObjectCommand({ Bucket: process.env.RAW_BUCKET, Key: key }));
    return result.Body.transformToString();
  }
  return null;
}
