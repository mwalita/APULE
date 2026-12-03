/**
 * Paging + per-column filtering for the big tables (students, receipt book, outstanding balances, activity log).
 * The table query is wrapped as a sub-query; filters apply to its output columns, so what users filter
 * is exactly what they see. Only one page of rows is returned, which keeps the screens fast.
 *
 * Query string: limit, offset, and f_<column>=<value> for each filter.
 */
import type { DB } from '../db/db.ts';

export type FilterKind =
  | 'text' // contains (case-insensitive)
  | 'number' // digits contained in the number, e.g. "150" matches 150000
  | 'date' // starts with, e.g. "2026-11" for a month
  | 'enum' // exact value
  | 'sign'; // positive | zero | negative (e.g. balance owing / paid / in credit)

export interface PagedResult<T> {
  rows: T[];
  total: number;
  sums: Record<string, number>;
}

const MAX_LIMIT = 500;

export function paged<T = any>(
  db: DB,
  innerSql: string,
  innerParams: (string | number | null)[],
  query: Record<string, unknown>,
  columns: Record<string, FilterKind>,
  orderBy: string,
  sumColumns: string[] = [],
): PagedResult<T> {
  const where: string[] = [];
  const params: (string | number)[] = [];
  for (const [col, kind] of Object.entries(columns)) {
    const raw = query[`f_${col}`];
    if (raw === undefined || raw === null || String(raw).trim() === '') continue;
    const v = String(raw).trim();
    const id = `"${col}"`; // whitelisted alias, safe to quote
    if (kind === 'text') {
      where.push(`CAST(${id} AS TEXT) LIKE ?`);
      params.push(`%${v}%`);
    } else if (kind === 'number') {
      const digits = v.replace(/\D/g, '');
      if (!digits) continue;
      where.push(`CAST(${id} AS TEXT) LIKE ?`);
      params.push(`%${digits}%`);
    } else if (kind === 'date') {
      where.push(`${id} LIKE ?`);
      params.push(`${v}%`);
    } else if (kind === 'enum') {
      where.push(`${id} = ?`);
      params.push(v);
    } else if (kind === 'sign') {
      if (v === 'positive') where.push(`${id} > 0`);
      else if (v === 'zero') where.push(`${id} = 0`);
      else if (v === 'negative') where.push(`${id} < 0`);
    }
  }
  const limit = Math.min(MAX_LIMIT, Math.max(1, Number(query.limit) || 20));
  const offset = Math.max(0, Number(query.offset) || 0);
  const filtered = `SELECT * FROM (${innerSql}) ${where.length ? 'WHERE ' + where.join(' AND ') : ''}`;
  const sumSql = sumColumns.map((c) => `COALESCE(SUM("${c}"), 0) AS "${c}"`).join(', ');
  const agg = db
    .prepare(`SELECT COUNT(*) AS __total${sumSql ? ', ' + sumSql : ''} FROM (${filtered})`)
    .get(...innerParams, ...params) as Record<string, number>;
  const rows = db.prepare(`${filtered} ORDER BY ${orderBy} LIMIT ? OFFSET ?`).all(...innerParams, ...params, limit, offset) as T[];
  const sums: Record<string, number> = {};
  for (const c of sumColumns) sums[c] = agg[c] ?? 0;
  return { rows, total: agg.__total ?? 0, sums };
}
