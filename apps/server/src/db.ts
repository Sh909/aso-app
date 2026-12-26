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
  `
  -- Respuestas del autocompletado, para no repetir prefijos entre palabras.
  CREATE TABLE hints (
    country TEXT NOT NULL,
    prefix TEXT NOT NULL,
    day TEXT NOT NULL,
    terms TEXT NOT NULL,
    PRIMARY KEY (country, prefix)
  );
  CREATE TABLE evaluations (
    keyword_id INTEGER PRIMARY KEY REFERENCES keywords(id),
    day TEXT NOT NULL,
    popularity INTEGER,
    popularity_source TEXT NOT NULL CHECK (popularity_source IN ('estimate', 'apple')),
    difficulty INTEGER NOT NULL,
    factors TEXT NOT NULL,
    brand INTEGER NOT NULL
  );
  CREATE TABLE research (
    id INTEGER PRIMARY KEY,
    seed TEXT NOT NULL,
    country TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE research_keywords (
    research_id INTEGER NOT NULL REFERENCES research(id) ON DELETE CASCADE,
    keyword_id INTEGER NOT NULL REFERENCES keywords(id),
    origin TEXT NOT NULL CHECK (origin IN ('seed', 'hint', 'title')),
    error TEXT,
    PRIMARY KEY (research_id, keyword_id)
  );
  `,
  `
  -- 'draft': un borrador por idioma. 'live': una fila por cada versión publicada, para medir su efecto.
  CREATE TABLE listings (
    id INTEGER PRIMARY KEY,
    app_id INTEGER NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
    locale TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('draft', 'live')),
    title TEXT NOT NULL,
    subtitle TEXT NOT NULL,
    keywords TEXT,
    day TEXT NOT NULL
  );
  CREATE UNIQUE INDEX one_draft ON listings (app_id, locale) WHERE kind = 'draft';
  CREATE TABLE dismissed (
    app_id INTEGER NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
    key TEXT NOT NULL,
    PRIMARY KEY (app_id, key)
  );
  `,
  `
  -- Una fila por cada versión distinta de la ficha pública: vista por primera vez en day y por última en last_day.
  CREATE TABLE store_states (
    id INTEGER PRIMARY KEY,
    app_id INTEGER NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
    country TEXT NOT NULL,
    day TEXT NOT NULL,
    last_day TEXT NOT NULL,
    state TEXT NOT NULL
  );
  CREATE INDEX store_states_by_app ON store_states (app_id, country, id);
  `,
  `
  -- 0 si es de un competidor: de esas solo se avisa cuando cambian la ficha.
  ALTER TABLE apps ADD COLUMN own INTEGER NOT NULL DEFAULT 1;
  CREATE TABLE reviews (
    app_id INTEGER NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    country TEXT NOT NULL,
    rating INTEGER NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    version TEXT NOT NULL,
    day TEXT NOT NULL,
    PRIMARY KEY (app_id, id)
  );
  -- Último día en que se consultaron, aunque no hubiera ninguna.
  CREATE TABLE review_checks (
    app_id INTEGER NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
    country TEXT NOT NULL,
    day TEXT NOT NULL,
    PRIMARY KEY (app_id, country)
  );
  -- app_id es nulo en los avisos que no son de una app, como que fallen todas las consultas.
  CREATE TABLE alerts (
    id INTEGER PRIMARY KEY,
    app_id INTEGER REFERENCES apps(id) ON DELETE CASCADE,
    key TEXT NOT NULL,
    day TEXT NOT NULL,
    data TEXT NOT NULL,
    read INTEGER NOT NULL DEFAULT 0
  );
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
