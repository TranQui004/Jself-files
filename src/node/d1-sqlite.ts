import fs from "node:fs";
import path from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

function toSqlParams(values: unknown[]): SQLInputValue[] {
  return values.map((v) => {
    if (v === undefined || v === null) return null;
    if (typeof v === "boolean") return v ? 1 : 0;
    if (typeof v === "number" || typeof v === "string" || typeof v === "bigint") {
      return v;
    }
    if (v instanceof Uint8Array) return v;
    return String(v);
  });
}

function makeMeta(changes: number, lastRowId: number | bigint) {
  return {
    duration: 0,
    size_after: 0,
    rows_read: 0,
    rows_written: changes,
    last_row_id: Number(lastRowId),
    changed_db: changes > 0,
    changes,
  };
}

class SqlitePreparedStatement {
  constructor(
    private readonly db: DatabaseSync,
    private readonly sql: string,
    private readonly bound: unknown[] = [],
  ) {}

  bind(...values: unknown[]): SqlitePreparedStatement {
    return new SqlitePreparedStatement(this.db, this.sql, values);
  }

  async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
    const stmt = this.db.prepare(this.sql);
    const row = stmt.get(...toSqlParams(this.bound)) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;
    if (colName) {
      return (row[colName] ?? null) as T | null;
    }
    return row as T;
  }

  async all<T = Record<string, unknown>>() {
    const stmt = this.db.prepare(this.sql);
    const results = stmt.all(...toSqlParams(this.bound)) as T[];
    return {
      success: true as const,
      results,
      meta: makeMeta(0, 0),
    };
  }

  async run() {
    const stmt = this.db.prepare(this.sql);
    const info = stmt.run(...toSqlParams(this.bound));
    return {
      success: true as const,
      results: [],
      meta: makeMeta(Number(info.changes ?? 0), info.lastInsertRowid ?? 0),
    };
  }

  async raw() {
    const stmt = this.db.prepare(this.sql);
    const rows = stmt.all(...toSqlParams(this.bound)) as Record<string, unknown>[];
    return rows.map((r) => Object.values(r));
  }
}

export function createSqliteD1Adapter(
  dbPath: string,
  migrationsDir: string,
): { db: D1Database; close: () => void } {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const sqlite = new DatabaseSync(dbPath);
  sqlite.exec("PRAGMA journal_mode = WAL;");
  sqlite.exec("PRAGMA foreign_keys = ON;");

  // Track and apply migrations idempotently on startup
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS d1_migrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
    );
  `);

  if (fs.existsSync(migrationsDir)) {
    const applied = new Set(
      (
        sqlite.prepare("SELECT name FROM d1_migrations").all() as {
          name: string;
        }[]
      ).map((r) => r.name),
    );
    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith(".sql"))
      .sort();
    const pendingFiles = files.filter((file) => !applied.has(file));

    if (pendingFiles.length > 0 && applied.size > 0 && dbPath !== ":memory:") {
      const backupsDir = path.join(path.dirname(dbPath), "backups");
      fs.mkdirSync(backupsDir, { recursive: true });
      const prefix = pendingFiles[0]
        .replace(/[^a-zA-Z0-9_-]/g, "_")
        .slice(0, 24);
      const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
      const backupPath = path.join(
        backupsDir,
        `jself-files.pre-${prefix}-${timestamp}.sqlite`,
      );
      const escapedPath = backupPath.replace(/'/g, "''");
      sqlite.exec(`VACUUM INTO '${escapedPath}'`);
      console.log(
        JSON.stringify({
          message: "created pre-migration sqlite backup",
          backupPath,
          pendingMigrations: pendingFiles,
        }),
      );

      const snapshots = fs
        .readdirSync(backupsDir)
        .filter((f) => f.startsWith("jself-files.pre-") && f.endsWith(".sqlite"))
        .map((name) => ({
          name,
          fullPath: path.join(backupsDir, name),
          mtimeMs: fs.statSync(path.join(backupsDir, name)).mtimeMs,
        }))
        .sort((a, b) => b.mtimeMs - a.mtimeMs || b.name.localeCompare(a.name));

      for (const stale of snapshots.slice(5)) {
        fs.unlinkSync(stale.fullPath);
      }
    }

    for (const file of pendingFiles) {
      const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
      sqlite.exec("BEGIN");
      try {
        sqlite.exec(sql);
        sqlite.prepare("INSERT INTO d1_migrations (name) VALUES (?)").run(file);
        sqlite.exec("COMMIT");
        console.log(JSON.stringify({ message: "applied migration", file }));
      } catch (err) {
        sqlite.exec("ROLLBACK");
        sqlite.close();
        throw err;
      }
    }
  }

  const adapter = {
    prepare(query: string) {
      return new SqlitePreparedStatement(sqlite, query);
    },
    async batch(statements: SqlitePreparedStatement[]) {
      const results = [];
      sqlite.exec("BEGIN");
      try {
        for (const stmt of statements) {
          results.push(await stmt.run());
        }
        sqlite.exec("COMMIT");
      } catch (err) {
        sqlite.exec("ROLLBACK");
        throw err;
      }
      return results;
    },
    async exec(query: string) {
      sqlite.exec(query);
      return { count: 1, duration: 0 };
    },
    withSession() {
      return adapter;
    },
  };

  return {
    db: adapter as unknown as D1Database,
    close: () => sqlite.close(),
  };
}
