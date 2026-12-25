import type { GcResult } from "../../shared/types";
import { D1Repository } from "../db/d1";
import { R2BlobStorage } from "../storage/r2";
import type { WorkerEnv } from "../types";

export const DEFAULT_ORPHAN_GRACE_SECONDS = 600; // 10 minutes
const DEFAULT_PENDING_CUTOFF_SECONDS = 3600; // 1 hour
const DEFAULT_BATCH_LIMIT = 100;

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

  const result: GcResult = {
    expiredSessionsDeleted,
    expiredLinksDeleted,
    blobsMarkedOrphaned,
    blobsReclaimed: reclaimedKeys.length,
    reclaimedBytes,
  };

  console.log(JSON.stringify({ message: "gc completed", ...result }));
  return result;
}
