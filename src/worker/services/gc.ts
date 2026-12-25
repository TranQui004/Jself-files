import type { GcResult } from "../../shared/types";
import { D1Repository } from "../db/d1";
import { R2BlobStorage } from "../storage/r2";
import type { WorkerEnv } from "../types";

export const DEFAULT_ORPHAN_GRACE_SECONDS = 600; // 10 minutes
const DEFAULT_PENDING_CUTOFF_SECONDS = 3600; // 1 hour
const DEFAULT_BATCH_LIMIT = 100;

async function reconcileMissingStorageObjects(
  env: WorkerEnv,
  repo: D1Repository,
  storage: R2BlobStorage,
): Promise<{ missingBlobsPurged: number; missingLinksPurged: number }> {
  const readyBlobs = await repo.listReadyBlobs(1000);
  if (readyBlobs.length === 0) {
    return { missingBlobsPurged: 0, missingLinksPurged: 0 };
  }

  const missingHashes: string[] = [];

  if (typeof env.BUCKET.list === "function") {
    // Fast path for Cloudflare R2: 1 Class A list() call per 1,000 objects
    const presentKeys = new Set<string>();
    let cursor: string | undefined;
    do {
      const listed = await env.BUCKET.list({
        prefix: "blobs/",
        cursor,
        limit: 1000,
      });
      for (const obj of listed.objects) {
        presentKeys.add(obj.key);
      }
      cursor = listed.truncated ? listed.cursor : undefined;
    } while (cursor);

    for (const blob of readyBlobs) {
      if (!presentKeys.has(blob.storage_key)) {
        missingHashes.push(blob.hash);
      }
    }
  } else {
    // Fallback for Node.js Local Disk / S3 adapters without list()
    const chunkSize = 10;
    for (let i = 0; i < readyBlobs.length; i += chunkSize) {
      const chunk = readyBlobs.slice(i, i + chunkSize);
      const heads = await Promise.all(chunk.map((b) => storage.head(b.storage_key)));
      for (let j = 0; j < chunk.length; j++) {
        if (!heads[j]) {
          missingHashes.push(chunk[j].hash);
        }
      }
    }
  }

  if (missingHashes.length === 0) {
    return { missingBlobsPurged: 0, missingLinksPurged: 0 };
  }

  const { blobsDeleted, linksDeleted } = await repo.purgeMissingBlobs(missingHashes);
  return {
    missingBlobsPurged: blobsDeleted,
    missingLinksPurged: linksDeleted,
  };
}

export async function runGarbageCollection(
  env: WorkerEnv,
  opts: {
    nowSec?: number;
    orphanGraceSeconds?: number;
    batchLimit?: number;
  } = {},
): Promise<GcResult> {
  const nowSec = opts.nowSec ?? Math.floor(Date.now() / 1000);
  const orphanGraceSeconds =
    opts.orphanGraceSeconds ?? DEFAULT_ORPHAN_GRACE_SECONDS;
  const batchLimit = opts.batchLimit ?? DEFAULT_BATCH_LIMIT;

  const repo = new D1Repository(env.DB);
  const storage = new R2BlobStorage(env);

  const expiredSessionsDeleted = await repo.deleteExpiredSessions(nowSec);
  const expiredLinksDeleted = await repo.deleteExpiredAndExhaustedLinks(nowSec);
  const blobsMarkedOrphaned = await repo.markOrphanedBlobs(
    nowSec,
    nowSec - DEFAULT_PENDING_CUTOFF_SECONDS,
  );
  await env.DB.prepare("DELETE FROM rate_limits WHERE reset_at <= ?")
    .bind(nowSec)
    .run();

  const { reclaimedKeys, reclaimedBytes } = await repo.reclaimOrphanedBlobs(
    nowSec - orphanGraceSeconds,
    batchLimit,
  );

  if (reclaimedKeys.length > 0) {
    await storage.deleteMany(reclaimedKeys);
  }

  // Reconcile D1 metadata with actual R2/storage objects (handles manual R2 deletes)
  const { missingBlobsPurged, missingLinksPurged } =
    await reconcileMissingStorageObjects(env, repo, storage);

  const result: GcResult = {
    expiredSessionsDeleted,
    expiredLinksDeleted,
    blobsMarkedOrphaned,
    blobsReclaimed: reclaimedKeys.length,
    reclaimedBytes,
    missingBlobsPurged,
    missingLinksPurged,
  };

  console.log(JSON.stringify({ message: "gc completed", ...result }));
  return result;
}
