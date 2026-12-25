/**
 * Backups on S3, already encrypted. Keys are prefixed by user id and
 * checked on read.
 */

import {
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { ENV } from "./_core/env";
import { QUOTA, QuotaExceededError } from "./quota";

export interface BackupSummary {
  /** Opaque id the client passes back to restore or delete. */
  id: string;
  createdAt: number;
  sizeBytes: number;
}

export class BackupsNotConfiguredError extends Error {
  constructor() {
    super(
      "Cloud backup is not configured. Set S3_BUCKET (and credentials) to enable it."
    );
    this.name = "BackupsNotConfiguredError";
  }
}

/** The SDK has no default timeouts. socketTimeout is idle time. */
export const S3_TIMING = {
  connectionTimeoutMs: 10_000,
  socketTimeoutMs: 30_000,
};

let client: S3Client | null = null;

export function isBackupConfigured(): boolean {
  return Boolean(ENV.s3Bucket);
}

function getClient(): S3Client {
  if (!isBackupConfigured()) throw new BackupsNotConfiguredError();

  if (!client) {
    client = new S3Client({
      region: ENV.s3Region || "us-east-1",
      requestHandler: {
        connectionTimeout: S3_TIMING.connectionTimeoutMs,
        socketTimeout: S3_TIMING.socketTimeoutMs,
      },
      // Set for MinIO, R2, or any other S3-compatible endpoint. The SDK reads
      // credentials from the environment or the instance role when unset.
      ...(ENV.s3Endpoint
        ? { endpoint: ENV.s3Endpoint, forcePathStyle: true }
        : {}),
    });
  }

  return client;
}

/** Visible for tests — drops the memoised client so config changes take effect. */
export function resetBackupClient(): void {
  client = null;
}

const prefixFor = (userId: number) => `backups/${userId}/`;

/** Ids come from the client; keep them inside the prefix. */
function keyFor(userId: number, backupId: string): string {
  if (!backupId || backupId.includes("/") || backupId.includes("..")) {
    throw new Error("Invalid backup id");
  }
  return `${prefixFor(userId)}${backupId}`;
}

export async function putBackup(
  userId: number,
  encryptedPayload: string
): Promise<BackupSummary> {
  const createdAt = Date.now();
  const backupId = `${createdAt}.json`;
  const sizeBytes = Buffer.byteLength(encryptedPayload, "utf-8");

  if (sizeBytes > QUOTA.backupBytes) {
    throw new QuotaExceededError(
      "That backup is larger than the space available for backups."
    );
  }

  const existing = await listBackups(userId);

  await getClient().send(
    new PutObjectCommand({
      Bucket: ENV.s3Bucket,
      Key: keyFor(userId, backupId),
      Body: encryptedPayload,
      ContentType: "application/json",
      // The payload is already ciphertext; this is defence in depth at rest.
      ServerSideEncryption: "AES256",
    })
  );

  // After the write, oldest first: a failed upload must not cost someone an
  // older backup, and the one just made is never what gets dropped.
  let count = existing.length + 1;
  let bytes = existing.reduce((sum, backup) => sum + backup.sizeBytes, 0);
  bytes += sizeBytes;
  for (const oldest of [...existing].reverse()) {
    if (count <= QUOTA.backups && bytes <= QUOTA.backupBytes) break;
    await deleteBackup(userId, oldest.id);
    count -= 1;
    bytes -= oldest.sizeBytes;
  }

  return { id: backupId, createdAt, sizeBytes };
}

export async function listBackups(userId: number): Promise<BackupSummary[]> {
  const prefix = prefixFor(userId);
  const found: BackupSummary[] = [];
  let continuationToken: string | undefined;

  // Paginate past 1000 objects.
  do {
    const response = await getClient().send(
      new ListObjectsV2Command({
        Bucket: ENV.s3Bucket,
        Prefix: prefix,
        ContinuationToken: continuationToken,
      })
    );

    for (const object of response.Contents ?? []) {
      if (!object.Key?.startsWith(prefix)) continue;
      const id = object.Key.slice(prefix.length);
      found.push({
        id,
        // Prefer the timestamp encoded in the key; fall back to S3's own.
        createdAt:
          Number.parseInt(id, 10) || object.LastModified?.getTime() || 0,
        sizeBytes: object.Size ?? 0,
      });
    }

    continuationToken = response.IsTruncated
      ? response.NextContinuationToken
      : undefined;
  } while (continuationToken);

  return found.sort((a, b) => b.createdAt - a.createdAt);
}

export async function getBackup(
  userId: number,
  backupId: string
): Promise<string | null> {
  try {
    const response = await getClient().send(
      new GetObjectCommand({
        Bucket: ENV.s3Bucket,
        Key: keyFor(userId, backupId),
      })
    );
    const body = response.Body as
      { transformToString?: () => Promise<string> } | undefined;
    return (await body?.transformToString?.()) ?? null;
  } catch (error) {
    if ((error as { name?: string }).name === "NoSuchKey") return null;
    throw error;
  }
}

export async function deleteBackup(
  userId: number,
  backupId: string
): Promise<void> {
  await getClient().send(
    new DeleteObjectCommand({
      Bucket: ENV.s3Bucket,
      Key: keyFor(userId, backupId),
    })
  );
}

/** Delete every backup, paginated and prefix-checked. No-op without S3. */
export async function deleteAllBackups(userId: number): Promise<number> {
  if (!isBackupConfigured()) return 0;

  const prefix = prefixFor(userId);
  const client = getClient();
  let continuationToken: string | undefined;
  let deleted = 0;

  do {
    const response = await client.send(
      new ListObjectsV2Command({
        Bucket: ENV.s3Bucket,
        Prefix: prefix,
        ContinuationToken: continuationToken,
      })
    );

    for (const object of response.Contents ?? []) {
      if (!object.Key?.startsWith(prefix)) continue;
      await client.send(
        new DeleteObjectCommand({ Bucket: ENV.s3Bucket, Key: object.Key })
      );
      deleted += 1;
    }

    continuationToken = response.IsTruncated
      ? response.NextContinuationToken
      : undefined;
  } while (continuationToken);

  return deleted;
}
