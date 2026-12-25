import type { AdminFileFilter, StorageStats } from "../../shared/types";
import type {
  AdminLinkRow,
  ApiKeyRecord,
  BlobRecord,
  LinkRecord,
  LinkWithBlobRecord,
  UploadSessionRecord,
} from "../types";

export class D1Repository {
  constructor(private readonly db: D1Database) {}

  async getBlob(hash: string): Promise<BlobRecord | null> {
    return this.db
      .prepare("SELECT * FROM blobs WHERE hash = ?")
      .bind(hash)
      .first<BlobRecord>();
  }

  async upsertPendingBlob(blob: {
    hash: string;
    storageKey: string;
    sizeBytes: number;
    encryptionMode: "none" | "e2ee_random" | "e2ee_convergent";
    nowSec: number;
  }): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO blobs (hash, storage_key, size_bytes, status, encryption_mode, orphaned_at, created_at)
         VALUES (?, ?, ?, 'pending', ?, NULL, ?)
         ON CONFLICT(hash) DO NOTHING`,
      )
      .bind(
        blob.hash,
        blob.storageKey,
        blob.sizeBytes,
        blob.encryptionMode,
        blob.nowSec,
      )
      .run();
  }

  async markBlobReady(hash: string): Promise<void> {
    await this.db
      .prepare(
        "UPDATE blobs SET status = 'ready', orphaned_at = NULL WHERE hash = ?",
      )
      .bind(hash)
      .run();
  }

  async clearBlobOrphaned(hash: string): Promise<void> {
    await this.db
      .prepare("UPDATE blobs SET orphaned_at = NULL WHERE hash = ?")
      .bind(hash)
      .run();
  }

  async createUploadSession(session: UploadSessionRecord): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO upload_sessions (
          id, blob_hash, filename, mime_type, size_bytes,
          ttl_seconds, max_downloads, encryption_mode,
          encryption_meta, password_hash, expires_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        session.id,
        session.blob_hash,
        session.filename,
        session.mime_type,
        session.size_bytes,
        session.ttl_seconds,
        session.max_downloads,
        session.encryption_mode,
        session.encryption_meta,
        session.password_hash,
        session.expires_at,
        session.created_at,
      )
      .run();
  }

  async getUploadSession(id: string): Promise<UploadSessionRecord | null> {
    return this.db
      .prepare("SELECT * FROM upload_sessions WHERE id = ?")
      .bind(id)
      .first<UploadSessionRecord>();
  }

  async deleteUploadSession(id: string): Promise<void> {
    await this.db
      .prepare("DELETE FROM upload_sessions WHERE id = ?")
      .bind(id)
      .run();
  }

  async createLink(link: LinkRecord): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO links (
          id, blob_hash, filename, mime_type, encryption_meta,
          password_hash, max_downloads, download_count, expires_at,
          delete_token_hash, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        link.id,
        link.blob_hash,
        link.filename,
        link.mime_type,
        link.encryption_meta,
        link.password_hash,
        link.max_downloads,
        link.download_count,
        link.expires_at,
        link.delete_token_hash,
        link.created_at,
      )
      .run();
  }

  async getLinkWithBlob(id: string): Promise<LinkWithBlobRecord | null> {
    return this.db
      .prepare(
        `SELECT
          l.*,
          b.storage_key,
          b.size_bytes,
          b.status AS blob_status,
          b.encryption_mode
        FROM links l
        JOIN blobs b ON l.blob_hash = b.hash
        WHERE l.id = ?`,
      )
      .bind(id)
      .first<LinkWithBlobRecord>();
  }

  async consumeDownloadSlot(
    id: string,
    nowSec: number,
  ): Promise<LinkRecord | null> {
    return this.db
      .prepare(
        `UPDATE links
         SET download_count = download_count + 1
         WHERE id = ?
           AND (max_downloads IS NULL OR download_count < max_downloads)
           AND (expires_at IS NULL OR expires_at > ?)
         RETURNING *`,
      )
      .bind(id, nowSec)
      .first<LinkRecord>();
  }

  async deleteLinkAndReclaimBlobIfUnused(
    id: string,
  ): Promise<{ deleted: boolean; storageKeyToDelete: string | null }> {
    const existing = await this.getLinkWithBlob(id);
    if (!existing) {
      return { deleted: false, storageKeyToDelete: null };
    }

    await this.db.prepare("DELETE FROM links WHERE id = ?").bind(id).run();

    const refCounts = await this.db
      .prepare(
        `SELECT
          (SELECT COUNT(*) FROM links WHERE blob_hash = ?) AS link_count,
          (SELECT COUNT(*) FROM upload_sessions WHERE blob_hash = ?) AS session_count`,
      )
      .bind(existing.blob_hash, existing.blob_hash)
      .first<{ link_count: number; session_count: number }>();

    const totalRefs =
      (refCounts?.link_count ?? 0) + (refCounts?.session_count ?? 0);

    if (totalRefs === 0) {
      await this.db
        .prepare("DELETE FROM blobs WHERE hash = ?")
        .bind(existing.blob_hash)
        .run();
      return { deleted: true, storageKeyToDelete: existing.storage_key };
    }

    return { deleted: true, storageKeyToDelete: null };
  }

  /**
   * Strict quota accounting: counts EVERY blob row (ready + pending, regardless of
   * session expiry) until GC physically deletes it from R2.
   */
  async getQuotaReservedBytes(): Promise<number> {
    const row = await this.db
      .prepare(
        "SELECT COALESCE(SUM(size_bytes), 0) AS reserved_bytes FROM blobs",
      )
      .first<{ reserved_bytes: number }>();
    return Number(row?.reserved_bytes ?? 0);
  }

  async deletePendingBlobIfUnused(hash: string): Promise<void> {
    await this.db
      .prepare(
        `DELETE FROM blobs
         WHERE hash = ?
           AND status = 'pending'
           AND NOT EXISTS (SELECT 1 FROM links WHERE blob_hash = ?)
           AND NOT EXISTS (SELECT 1 FROM upload_sessions WHERE blob_hash = ?)`,
      )
      .bind(hash, hash, hash)
      .run();
  }

  async getStorageStats(
    nowSec: number,
    maxStorageBytes: number,
    maxFileSizeBytes: number,
  ): Promise<StorageStats> {
    const [blobAgg, linkAgg] = await Promise.all([
      this.db
        .prepare(
          `SELECT
            COALESCE(SUM(size_bytes), 0) AS used_bytes,
            COUNT(*) AS total_blobs
          FROM blobs
          WHERE status = 'ready'`,
        )
        .first<{ used_bytes: number; total_blobs: number }>(),
      this.db
        .prepare(
          `SELECT
            COUNT(*) AS total_links,
            COALESCE(SUM(b.size_bytes), 0) AS logical_bytes
          FROM links l
          JOIN blobs b ON l.blob_hash = b.hash
          WHERE (l.expires_at IS NULL OR l.expires_at > ?)
            AND (l.max_downloads IS NULL OR l.download_count < l.max_downloads)`,
        )
        .bind(nowSec)
        .first<{ total_links: number; logical_bytes: number }>(),
    ]);

    const usedBytes = Number(blobAgg?.used_bytes ?? 0);
    const totalBlobs = Number(blobAgg?.total_blobs ?? 0);
    const totalLinks = Number(linkAgg?.total_links ?? 0);
    const logicalBytes = Number(linkAgg?.logical_bytes ?? 0);
    const savedBytes = Math.max(0, logicalBytes - usedBytes);
    const dedupRatio = logicalBytes > 0 ? savedBytes / logicalBytes : 0;

    return {
      usedBytes,
      maxStorageBytes,
      maxFileSizeBytes,
      totalBlobs,
      totalLinks,
      logicalBytes,
      savedBytes,
      dedupRatio,
    };
  }

  // ---------------------------------------------------------------------------
  // API Keys
  // ---------------------------------------------------------------------------

  async createApiKey(rec: ApiKeyRecord): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO api_keys (id, name, key_hash, key_prefix, created_at, last_used_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        rec.id,
        rec.name,
        rec.key_hash,
        rec.key_prefix,
        rec.created_at,
        rec.last_used_at,
      )
      .run();
  }

  async listApiKeys(): Promise<ApiKeyRecord[]> {
    const res = await this.db
      .prepare(
        "SELECT id, name, key_hash, key_prefix, created_at, last_used_at FROM api_keys ORDER BY created_at DESC",
      )
      .all<ApiKeyRecord>();
    return res.results ?? [];
  }

  async findApiKeyByHash(keyHash: string): Promise<ApiKeyRecord | null> {
    return this.db
      .prepare(
        "SELECT id, name, key_hash, key_prefix, created_at, last_used_at FROM api_keys WHERE key_hash = ?",
      )
      .bind(keyHash)
      .first<ApiKeyRecord>();
  }

  async touchApiKeyLastUsed(id: string, nowSec: number): Promise<void> {
    await this.db
      .prepare("UPDATE api_keys SET last_used_at = ? WHERE id = ?")
      .bind(nowSec, id)
      .run();
  }

  async deleteApiKey(id: string): Promise<boolean> {
    const res = await this.db
      .prepare("DELETE FROM api_keys WHERE id = ?")
      .bind(id)
      .run();
    return (res.meta?.changes ?? 0) > 0;
  }

  // ---------------------------------------------------------------------------
  // Admin File Management
  // ---------------------------------------------------------------------------

  async listAdminLinks(opts: {
    nowSec: number;
    filter?: AdminFileFilter;
    query?: string;
    limit: number;
    offset: number;
  }): Promise<{ rows: AdminLinkRow[]; total: number }> {
    const conditions: string[] = [];
    const params: unknown[] = [];
    const filter = opts.filter ?? "all";

    if (filter === "active") {
      conditions.push(
        "(l.expires_at IS NULL OR l.expires_at > ?) AND (l.max_downloads IS NULL OR l.download_count < l.max_downloads)",
      );
      params.push(opts.nowSec);
    } else if (filter === "forever") {
      conditions.push("l.expires_at IS NULL");
    } else if (filter === "e2ee") {
      conditions.push("b.encryption_mode != 'none'");
    } else if (filter === "expired") {
      conditions.push(
        "((l.expires_at IS NOT NULL AND l.expires_at <= ?) OR (l.max_downloads IS NOT NULL AND l.download_count >= l.max_downloads))",
      );
      params.push(opts.nowSec);
    }

    const q = opts.query?.trim();
    if (q) {
      conditions.push("(l.filename LIKE ? OR l.id LIKE ? OR l.blob_hash LIKE ?)");
      const like = `%${q}%`;
      params.push(like, like, like);
    }

    const whereSql =
      conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const [countRow, rowsRes] = await Promise.all([
      this.db
        .prepare(
          `SELECT COUNT(*) AS total
           FROM links l
           JOIN blobs b ON l.blob_hash = b.hash
           ${whereSql}`,
        )
        .bind(...params)
        .first<{ total: number }>(),
      this.db
        .prepare(
          `SELECT
            l.*,
            b.storage_key,
            b.size_bytes,
            b.status AS blob_status,
            b.encryption_mode,
            (SELECT COUNT(*) FROM links l2 WHERE l2.blob_hash = l.blob_hash) AS blob_ref_count
           FROM links l
           JOIN blobs b ON l.blob_hash = b.hash
           ${whereSql}
           ORDER BY l.created_at DESC
           LIMIT ? OFFSET ?`,
        )
        .bind(...params, opts.limit, opts.offset)
        .all<AdminLinkRow>(),
    ]);

    return {
      rows: rowsRes.results ?? [],
      total: Number(countRow?.total ?? 0),
    };
  }

  async updateLinkLifecycle(
    id: string,
    patch: {
      hasExpiresAt: boolean;
      expiresAt: number | null;
      hasMaxDownloads: boolean;
      maxDownloads: number | null;
    },
  ): Promise<boolean> {
    const sets: string[] = [];
    const params: unknown[] = [];

    if (patch.hasExpiresAt) {
      sets.push("expires_at = ?");
      params.push(patch.expiresAt);
    }
    if (patch.hasMaxDownloads) {
      sets.push("max_downloads = ?");
      params.push(patch.maxDownloads);
    }
    if (sets.length === 0) return false;

    params.push(id);
    const res = await this.db
      .prepare(`UPDATE links SET ${sets.join(", ")} WHERE id = ?`)
      .bind(...params)
      .run();
    return (res.meta?.changes ?? 0) > 0;
  }

  // ---------------------------------------------------------------------------
  // Garbage Collection
  // ---------------------------------------------------------------------------

  async deleteExpiredSessions(nowSec: number): Promise<number> {
    const res = await this.db
      .prepare("DELETE FROM upload_sessions WHERE expires_at <= ?")
      .bind(nowSec)
      .run();
    return res.meta?.changes ?? 0;
  }

  async deleteExpiredAndExhaustedLinks(nowSec: number): Promise<number> {
    const res = await this.db
      .prepare(
        `DELETE FROM links
         WHERE (expires_at IS NOT NULL AND expires_at <= ?)
            OR (max_downloads IS NOT NULL AND download_count >= max_downloads)`,
      )
      .bind(nowSec)
      .run();
    return res.meta?.changes ?? 0;
  }

  async markOrphanedBlobs(
    nowSec: number,
    pendingCutoffSec: number,
  ): Promise<number> {
    const res = await this.db
      .prepare(
        `UPDATE blobs
         SET orphaned_at = ?
         WHERE orphaned_at IS NULL
           AND (status = 'ready' OR created_at <= ?)
           AND NOT EXISTS (SELECT 1 FROM links WHERE links.blob_hash = blobs.hash)
           AND NOT EXISTS (SELECT 1 FROM upload_sessions WHERE upload_sessions.blob_hash = blobs.hash)`,
      )
      .bind(nowSec, pendingCutoffSec)
      .run();
    return res.meta?.changes ?? 0;
  }

  async reclaimOrphanedBlobs(
    orphanCutoffSec: number,
    limit: number,
  ): Promise<{ reclaimedKeys: string[]; reclaimedBytes: number }> {
    const candidates = await this.db
      .prepare(
        `SELECT hash, storage_key, size_bytes
         FROM blobs
         WHERE orphaned_at IS NOT NULL
           AND orphaned_at <= ?
           AND NOT EXISTS (SELECT 1 FROM links WHERE links.blob_hash = blobs.hash)
           AND NOT EXISTS (SELECT 1 FROM upload_sessions WHERE upload_sessions.blob_hash = blobs.hash)
         ORDER BY orphaned_at ASC
         LIMIT ?`,
      )
      .bind(orphanCutoffSec, limit)
      .all<{ hash: string; storage_key: string; size_bytes: number }>();

    const rows = candidates.results ?? [];
    if (rows.length === 0) {
      return { reclaimedKeys: [], reclaimedBytes: 0 };
    }

    const deleteStmts = rows.map((row) =>
      this.db
        .prepare(
          `DELETE FROM blobs
           WHERE hash = ?
             AND orphaned_at IS NOT NULL
             AND orphaned_at <= ?
             AND NOT EXISTS (SELECT 1 FROM links WHERE links.blob_hash = blobs.hash)
             AND NOT EXISTS (SELECT 1 FROM upload_sessions WHERE upload_sessions.blob_hash = blobs.hash)`,
        )
        .bind(row.hash, orphanCutoffSec),
    );
    const results = await this.db.batch(deleteStmts);

    const reclaimedKeys: string[] = [];
    let reclaimedBytes = 0;
    for (let i = 0; i < rows.length; i++) {
      if ((results[i]?.meta?.changes ?? 0) > 0) {
        reclaimedKeys.push(rows[i].storage_key);
        reclaimedBytes += Number(rows[i].size_bytes);
      }
    }

    return { reclaimedKeys, reclaimedBytes };
  }

  async listReadyBlobs(
    limit = 1000,
  ): Promise<{ hash: string; storage_key: string; size_bytes: number }[]> {
    const res = await this.db
      .prepare(
        "SELECT hash, storage_key, size_bytes FROM blobs WHERE status = 'ready' LIMIT ?",
      )
      .bind(limit)
      .all<{ hash: string; storage_key: string; size_bytes: number }>();
    return res.results ?? [];
  }

  /**
   * Purge D1 links and blobs whose underlying R2/storage object was deleted
   * externally (e.g. from the Cloudflare Dashboard).
   */
  async purgeMissingBlobs(
    hashes: string[],
  ): Promise<{ linksDeleted: number; blobsDeleted: number }> {
    if (hashes.length === 0) {
      return { linksDeleted: 0, blobsDeleted: 0 };
    }

    let linksDeleted = 0;
    let blobsDeleted = 0;
    const chunkSize = 50;

    for (let i = 0; i < hashes.length; i += chunkSize) {
      const slice = hashes.slice(i, i + chunkSize);
      const placeholders = slice.map(() => "?").join(",");
      const [linksRes, blobsRes] = await this.db.batch([
        this.db
          .prepare(`DELETE FROM links WHERE blob_hash IN (${placeholders})`)
          .bind(...slice),
        this.db
          .prepare(
            `DELETE FROM blobs
             WHERE hash IN (${placeholders})
               AND NOT EXISTS (SELECT 1 FROM upload_sessions WHERE upload_sessions.blob_hash = blobs.hash)`,
          )
          .bind(...slice),
      ]);
      linksDeleted += linksRes?.meta?.changes ?? 0;
      blobsDeleted += blobsRes?.meta?.changes ?? 0;
    }

    return { linksDeleted, blobsDeleted };
  }
}
