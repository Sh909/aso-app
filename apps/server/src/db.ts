import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

export const DEFAULT_DB = process.env.ASO_DB ?? join(import.meta.dirname, "../../../data/aso.sqlite");

const MIGRATIONS = [
  `
  CREATE TABLE apps (
    id INTEGER PRIMARY KEY,
    country TEXT NOT NULL,
    added_at TEXT NOT NULL
  );
  CREATE TABLE app_info (
    id INTEGER NOT NULL,
    country TEXT NOT NULL,
    name TEXT NOT NULL,
    seller TEXT,
    icon TEXT,
    rating REAL,
    rating_count INTEGER,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (id, country)
  );
  CREATE TABLE keywords (
    id INTEGER PRIMARY KEY,
    term TEXT NOT NULL,
    country TEXT NOT NULL,
    UNIQUE (term, country)
  );
  CREATE TABLE tracked (
    app_id INTEGER NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
    keyword_id INTEGER NOT NULL REFERENCES keywords(id),
    added_at TEXT NOT NULL,
    PRIMARY KEY (app_id, keyword_id)
  );
  -- Una fila por consulta. result_ids guarda la lista completa, así que añadir otra app no exige volver a buscar.
  CREATE TABLE searches (
    id INTEGER PRIMARY KEY,
    keyword_id INTEGER NOT NULL REFERENCES keywords(id),
    day TEXT NOT NULL,
    checked_at TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('ok', 'error')),
    source TEXT CHECK (source IN ('appstore', 'itunes')),
    result_ids TEXT,
    error TEXT,
    CHECK ((status = 'ok') = (result_ids IS NOT NULL AND source IS NOT NULL))
  );
  CREATE INDEX searches_by_keyword ON searches (keyword_id, day);
  CREATE TABLE locks (name TEXT PRIMARY KEY, owner TEXT NOT NULL, expires_at INTEGER NOT NULL);
  `,
];

export function openDb(path: string = DEFAULT_DB): DatabaseSync {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path, { timeout: 5000 });
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  // La versión se lee con la base bloqueada, por si el servidor y la tarea diaria arrancan a la vez.
  db.exec("BEGIN IMMEDIATE");
  try {
    const { user_version } = db.prepare("PRAGMA user_version").get() as { user_version: number };
    for (const sql of MIGRATIONS.slice(user_version)) db.exec(sql);
    db.exec(`PRAGMA user_version = ${MIGRATIONS.length}; COMMIT`);
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return db;
}
