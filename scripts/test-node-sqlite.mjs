import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, test } from "node:test";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

let tempRoot = "";
let createSqliteD1Adapter;

before(async () => {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jself-sqlite-test-"));
  const outfile = path.join(tempRoot, "d1-sqlite.mjs");
  await build({
    entryPoints: [path.resolve("src/node/d1-sqlite.ts")],
    bundle: true,
    platform: "node",
    format: "esm",
    packages: "external",
    outfile,
  });
  const mod = await import(pathToFileURL(outfile).href);
  createSqliteD1Adapter = mod.createSqliteD1Adapter;
});

after(() => {
  if (tempRoot) {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

function listBackups(dataDir) {
  const backupsDir = path.join(dataDir, "backups");
  if (!fs.existsSync(backupsDir)) return [];
  return fs
    .readdirSync(backupsDir)
    .filter((f) => f.startsWith("jself-files.pre-") && f.endsWith(".sqlite"))
    .sort();
}

test("creates no pre-migration backup on a fresh database", async () => {
  const caseDir = fs.mkdtempSync(path.join(tempRoot, "fresh-"));
  const migrationsDir = path.join(caseDir, "migrations");
  fs.mkdirSync(migrationsDir, { recursive: true });
  fs.writeFileSync(
    path.join(migrationsDir, "0001_init.sql"),
    "CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT NOT NULL);",
  );

  const { db, close } = createSqliteD1Adapter(
    path.join(caseDir, "jself-files.sqlite"),
    migrationsDir,
  );
  try {
    await db.prepare("INSERT INTO items (name) VALUES (?)").bind("alpha").run();
    assert.equal(listBackups(caseDir).length, 0);
  } finally {
    close();
  }
});

test("snapshots existing database before applying pending migrations", async () => {
  const caseDir = fs.mkdtempSync(path.join(tempRoot, "upgrade-"));
  const migrationsDir = path.join(caseDir, "migrations");
  const dbPath = path.join(caseDir, "jself-files.sqlite");
  fs.mkdirSync(migrationsDir, { recursive: true });
  fs.writeFileSync(
    path.join(migrationsDir, "0001_init.sql"),
    "CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT NOT NULL);",
  );

  const first = createSqliteD1Adapter(dbPath, migrationsDir);
  await first.db.prepare("INSERT INTO items (name) VALUES (?)").bind("before").run();
  first.close();

  fs.writeFileSync(
    path.join(migrationsDir, "0002_add_col.sql"),
    "ALTER TABLE items ADD COLUMN note TEXT DEFAULT 'ok';",
  );

  const second = createSqliteD1Adapter(dbPath, migrationsDir);
  try {
    const backups = listBackups(caseDir);
    assert.equal(backups.length, 1);

    const snapshotPath = path.join(caseDir, "backups", backups[0]);
    const snap = new DatabaseSync(snapshotPath);
    try {
      const snapRow = snap.prepare("SELECT name FROM items").get();
      assert.equal(snapRow.name, "before");
      const snapCols = snap
        .prepare("PRAGMA table_info(items)")
        .all()
        .map((c) => c.name);
      assert.deepEqual(snapCols, ["id", "name"]);
    } finally {
      snap.close();
    }

    const row = await second.db.prepare("SELECT name, note FROM items").first();
    assert.deepEqual({ ...row }, { name: "before", note: "ok" });
  } finally {
    second.close();
  }
});

test("rolls back failed migration while preserving backup and prior data", async () => {
  const caseDir = fs.mkdtempSync(path.join(tempRoot, "rollback-"));
  const migrationsDir = path.join(caseDir, "migrations");
  const dbPath = path.join(caseDir, "jself-files.sqlite");
  fs.mkdirSync(migrationsDir, { recursive: true });
  fs.writeFileSync(
    path.join(migrationsDir, "0001_init.sql"),
    "CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT NOT NULL);",
  );

  const first = createSqliteD1Adapter(dbPath, migrationsDir);
  await first.db.prepare("INSERT INTO items (name) VALUES (?)").bind("safe").run();
  first.close();

  fs.writeFileSync(
    path.join(migrationsDir, "0002_add_col.sql"),
    "ALTER TABLE items ADD COLUMN note TEXT DEFAULT 'v2';",
  );
  const second = createSqliteD1Adapter(dbPath, migrationsDir);
  second.close();

  fs.writeFileSync(
    path.join(migrationsDir, "0003_broken.sql"),
    "ALTER TABLE items ADD COLUMN partial TEXT;\nINVALID SQL STATEMENT;",
  );

  assert.throws(() => createSqliteD1Adapter(dbPath, migrationsDir));
  assert.equal(listBackups(caseDir).length, 2);

  const verify = new DatabaseSync(dbPath);
  try {
    const applied = verify
      .prepare("SELECT name FROM d1_migrations ORDER BY name")
      .all()
      .map((r) => r.name);
    assert.deepEqual(applied, ["0001_init.sql", "0002_add_col.sql"]);
    const cols = verify
      .prepare("PRAGMA table_info(items)")
      .all()
      .map((c) => c.name);
    assert.deepEqual(cols, ["id", "name", "note"]);
    const row = verify.prepare("SELECT name, note FROM items").get();
    assert.equal(row.name, "safe");
    assert.equal(row.note, "v2");
  } finally {
    verify.close();
  }
});

test("retains only the 5 most recent pre-migration backups", async () => {
  const caseDir = fs.mkdtempSync(path.join(tempRoot, "retention-"));
  const migrationsDir = path.join(caseDir, "migrations");
  const dbPath = path.join(caseDir, "jself-files.sqlite");
  fs.mkdirSync(migrationsDir, { recursive: true });
  fs.writeFileSync(
    path.join(migrationsDir, "0001_init.sql"),
    "CREATE TABLE items (id INTEGER PRIMARY KEY);",
  );

  let handle = createSqliteD1Adapter(dbPath, migrationsDir);
  handle.close();

  for (let i = 2; i <= 8; i++) {
    const num = String(i).padStart(4, "0");
    fs.writeFileSync(
      path.join(migrationsDir, `${num}_step_${i}.sql`),
      `ALTER TABLE items ADD COLUMN c${i} TEXT;`,
    );
    await new Promise((resolve) => setTimeout(resolve, 15));
    handle = createSqliteD1Adapter(dbPath, migrationsDir);
    handle.close();
  }

  const backups = listBackups(caseDir);
  assert.equal(backups.length, 5);
  assert.ok(backups.some((f) => f.includes("0008_step_8")));
  assert.ok(!backups.some((f) => f.includes("0002_step_2")));
  assert.ok(!backups.some((f) => f.includes("0003_step_3")));
});
