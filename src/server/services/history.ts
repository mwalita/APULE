/**
 * Changes to a student's course account after enrolment: fee adjustments, cancellations, reinstatements
 * and completions. Read from the activity log, so the full history is shown even for older changes.
 */
import type { AccountEventDTO, AccountEventType } from '../../shared/api.ts';
import type { DB } from '../db/db.ts';

export type AdjustmentKind = 'CHARGE' | 'WRITE_OFF' | 'CORRECTION';
export type AccountEvent = AccountEventDTO;

export const ADJUSTMENT_LABEL: Record<AdjustmentKind, string> = {
  CHARGE: 'Additional charge',
  WRITE_OFF: 'Amount written off',
  CORRECTION: 'Fee correction',
};

export function enrolmentEvents(db: DB, enrolmentId: number): AccountEvent[] {
  const rows = db
    .prepare(
      `SELECT a.at, a.before_json, a.after_json, u.full_name AS by_name FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
       WHERE a.entity = 'enrolment' AND a.action = 'update' AND a.entity_id = ? ORDER BY a.id`,
    )
    .all(enrolmentId) as { at: string; before_json: string | null; after_json: string | null; by_name: string | null }[];
  const out: AccountEvent[] = [];
  for (const r of rows) {
    const before = JSON.parse(r.before_json ?? '{}');
    const after = JSON.parse(r.after_json ?? '{}');
    const base = { at: r.at, date: r.at.slice(0, 10), by: r.by_name };
    if (after.agreedFee !== undefined && after.agreedFee !== before.agreed_fee) {
      const kind = after.adjustment as AdjustmentKind | undefined;
      out.push({
        ...base,
        type: 'ADJUSTMENT',
        title: kind ? ADJUSTMENT_LABEL[kind] : after.agreedFee > before.agreed_fee ? 'Fee increased' : 'Fee reduced',
        reason: after.feeReason ?? null,
        feeFrom: before.agreed_fee,
        feeTo: after.agreedFee,
      });
    }
    if (after.status && after.status !== before.status) {
      const type: AccountEventType =
        after.status === 'CANCELLED' ? 'CANCELLED' : before.status === 'CANCELLED' ? 'REINSTATED' : after.status === 'COMPLETED' ? 'COMPLETED' : 'REOPENED';
      const title = { CANCELLED: 'Course cancelled', REINSTATED: 'Course reinstated', COMPLETED: 'Course completed', REOPENED: 'Course re-opened', ADJUSTMENT: '' }[type];
      out.push({ ...base, type, title, reason: after.statusReason ?? null });
    }
  }
  return out;
}
