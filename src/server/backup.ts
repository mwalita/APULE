import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { backup as sqliteBackup, DatabaseSync } from 'node:sqlite';
import type { DB } from './db/db.ts';

export interface BackupInfo {
  file: string;
  path: string;
  size: number;
  createdAt: string;
}

const PREFIX = 'apule-backup-';

/** Online, consistent copy of the live database (safe while people are working). */
export async function runBackup(db: DB, dir: string, keep = 30): Promise<BackupInfo> {
  mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const path = join(dir, `${PREFIX}${stamp}.db`);
  await sqliteBackup(db, path);
  pruneBackups(dir, keep);
  const st = statSync(path);
  return { file: path.split(/[\\/]/).pop()!, path, size: st.size, createdAt: st.mtime.toISOString() };
}

export function listBackups(dir: string): BackupInfo[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.startsWith(PREFIX) && f.endsWith('.db'))
    .map((f) => {
      const st = statSync(join(dir, f));
      return { file: f, path: join(dir, f), size: st.size, createdAt: st.mtime.toISOString() };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function pruneBackups(dir: string, keep: number): void {
  for (const b of listBackups(dir).slice(keep)) rmSync(b.path, { force: true });
}

/** Check that a file is an APULE database before restoring it. */
export function validateBackup(path: string): void {
  const probe = new DatabaseSync(path, { readOnly: true });
  try {
    const ok = probe.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name IN ('students','enrolments','transactions')").get() as { n: number };
    if (ok.n !== 3) throw new Error('This file is not an APULE backup');
    const integrity = probe.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
    if (integrity.integrity_check !== 'ok') throw new Error('The backup file is damaged');
  } finally {
    probe.close();
  }
}

/**
 * Replace the database file with a backup. The server must be stopped (database closed) first.
 * The current database is kept next to it as a safety copy.
 */
export function restoreBackup(backupPath: string, dbPath: string): string {
  validateBackup(backupPath);
  const safety = `${dbPath}.before-restore-${Date.now()}`;
  if (existsSync(dbPath)) copyFileSync(dbPath, safety);
  for (const suffix of ['-wal', '-shm']) rmSync(dbPath + suffix, { force: true });
  copyFileSync(backupPath, dbPath);
  return safety;
}
