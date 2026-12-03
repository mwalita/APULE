import type { z } from 'zod';
import type {
  EnrolBody,
  EnrolmentDTO,
  ReceiptBody,
  ReceiptDTO,
  StudentBody,
  StudentDetailDTO,
  StudentSummaryDTO,
  TransactionDTO,
  UpdateEnrolmentBody,
  UpdateStudentBody,
} from '../../shared/api.ts';
import type { TxnKind } from '../../shared/ledger.ts';
import type { AuthUser } from '../auth.ts';
import { audit, getSetting, tx, type DB } from '../db/db.ts';
import { enrolmentEvents } from './history.ts';
import { getCourse } from './courses.ts';
import { paged } from './table.ts';
import { addNotification } from './notifications.ts';

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const today = () => new Date().toISOString().slice(0, 10);
const nz = (s: string | null | undefined) => (s && s.trim() ? s.trim() : null);

// ---------------------------------------------------------------- students

/** Students list: global search (name words, phone, TRN or receipt number) plus per-column filters and paging. */
export function searchStudents(
  db: DB,
  q: string,
  withBalanceOnly: boolean,
  query: Record<string, unknown>,
): { total: number; rows: StudentSummaryDTO[] } {
  const where: string[] = [];
  const params: (string | number)[] = [];
  const words = q.split(/\s+/).filter(Boolean);
  if (words.length) {
    const nameClause = words.map(() => 's.full_name LIKE ?').join(' AND ');
    params.push(...words.map((w) => `%${w}%`));
    const alt: string[] = ['s.phone LIKE ?', 's.trn LIKE ?'];
    params.push(`%${q}%`, `%${q}%`);
    if (/^\d+$/.test(q)) {
      alt.push('EXISTS (SELECT 1 FROM transactions t JOIN enrolments e2 ON e2.id = t.enrolment_id WHERE e2.student_id = s.id AND t.receipt_no = ?)');
      params.push(Number(q));
    }
    where.push(`((${nameClause}) OR ${alt.join(' OR ')})`);
  }
  const inner = `
    SELECT s.id AS id, s.full_name AS fullName, s.phone AS phone, s.trn AS trn,
           COALESCE(GROUP_CONCAT(c.name, ', '), '') AS courses,
           COALESCE(SUM(e.agreed_fee), 0) AS totalFee,
           COALESCE(SUM(b.balance), 0) AS balance
    FROM students s
    LEFT JOIN enrolments e ON e.student_id = s.id AND e.status <> 'CANCELLED'
    LEFT JOIN course_types c ON c.id = e.course_type_id
    LEFT JOIN enrolment_balances b ON b.enrolment_id = e.id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    GROUP BY s.id
    ${withBalanceOnly ? 'HAVING COALESCE(SUM(b.balance), 0) > 0' : ''}`;
  const r = paged<StudentSummaryDTO>(
    db,
    inner,
    params,
    query,
    { fullName: 'text', phone: 'text', trn: 'text', courses: 'text', totalFee: 'number', balance: 'sign' },
    'id DESC',
  );
  return { total: r.total, rows: r.rows };
}

export function createStudent(db: DB, user: AuthUser, body: z.infer<typeof StudentBody>): number {
  return tx(db, () => {
    const r = db
      .prepare('INSERT INTO students(full_name, phone, trn, notes, created_by) VALUES (?, ?, ?, ?, ?)')
      .run(body.fullName, nz(body.phone), nz(body.trn), nz(body.notes), user.id);
    const id = Number(r.lastInsertRowid);
    audit(db, user.id, 'create', 'student', id, undefined, body);
    return id;
  });
}

export function updateStudent(db: DB, user: AuthUser, id: number, body: z.infer<typeof UpdateStudentBody>): void {
  tx(db, () => {
    const before = db.prepare('SELECT * FROM students WHERE id = ?').get(id);
    if (!before) throw new HttpError(404, 'Student not found');
    const cols: Record<string, string | null | undefined> = {
      full_name: body.fullName,
      phone: body.phone === undefined ? undefined : nz(body.phone),
      trn: body.trn === undefined ? undefined : nz(body.trn),
      notes: body.notes === undefined ? undefined : nz(body.notes),
    };
    const sets = Object.entries(cols).filter(([, v]) => v !== undefined);
    if (!sets.length) return;
    db.prepare(`UPDATE students SET ${sets.map(([k]) => `${k} = ?`).join(', ')} WHERE id = ?`).run(
      ...sets.map(([, v]) => v ?? null),
      id,
    );
    audit(db, user.id, 'update', 'student', id, before, body);
  });
}

function txnRows(db: DB, enrolmentIds: number[]): TransactionDTO[] {
  if (!enrolmentIds.length) return [];
  const rows = db
    .prepare(
      `SELECT t.*, u.full_name AS created_by_name, v.full_name AS voided_by_name FROM transactions t
       LEFT JOIN users u ON u.id = t.created_by LEFT JOIN users v ON v.id = t.voided_by
       WHERE t.enrolment_id IN (${enrolmentIds.map(() => '?').join(',')})
       ORDER BY t.id`,
    )
    .all(...enrolmentIds) as any[];
  return rows.map((t) => ({
    id: t.id,
    enrolmentId: t.enrolment_id,
    kind: t.kind,
    amount: t.amount,
    receiptNo: t.receipt_no,
    date: t.txn_date,
    method: t.method,
    note: t.note,
    legacy: !!t.legacy,
    voided: !!t.voided,
    voidReason: t.void_reason,
    voidedAt: t.voided_at,
    voidedBy: t.voided_by_name,
    createdBy: t.created_by_name,
    createdAt: t.created_at,
  }));
}

export function getStudent(db: DB, id: number): StudentDetailDTO {
  const s = db.prepare('SELECT * FROM students WHERE id = ?').get(id) as any;
  if (!s) throw new HttpError(404, 'Student not found');
  const enrols = db
    .prepare(
      `SELECT e.*, c.name AS course_name, b.balance, b.rtd_fees
       FROM enrolments e
       JOIN course_types c ON c.id = e.course_type_id
       JOIN enrolment_balances b ON b.enrolment_id = e.id
       WHERE e.student_id = ? ORDER BY e.id`,
    )
    .all(id) as any[];
  const txns = txnRows(
    db,
    enrols.map((e) => e.id),
  );
  const enrolments: EnrolmentDTO[] = enrols.map((e) => ({
    id: e.id,
    courseTypeId: e.course_type_id,
    courseName: e.course_name,
    agreedFee: e.agreed_fee,
    enrolDate: e.enrol_date,
    status: e.status,
    notes: e.notes,
    legacyCode: e.legacy_code,
    balance: e.balance,
    rtdFees: e.rtd_fees,
    transactions: txns.filter((t) => t.enrolmentId === e.id),
    events: enrolmentEvents(db, e.id),
  }));
  return {
    id: s.id,
    fullName: s.full_name,
    phone: s.phone,
    trn: s.trn,
    notes: s.notes,
    createdAt: s.created_at,
    enrolments,
    balance: enrolments.filter((e) => e.status !== 'CANCELLED').reduce((a, e) => a + e.balance, 0),
  };
}

// ---------------------------------------------------------------- enrolments

export function enrol(db: DB, user: AuthUser, studentId: number, body: z.infer<typeof EnrolBody>): number {
  return tx(db, () => {
    if (!db.prepare('SELECT 1 FROM students WHERE id = ?').get(studentId)) throw new HttpError(404, 'Student not found');
    const course = getCourse(db, body.courseTypeId);
    if (!course || !course.active) throw new HttpError(400, 'Unknown or inactive course');
    let fee = course.currentPrice;
    if (body.agreedFee !== undefined && body.agreedFee !== fee) {
      if (user.role !== 'ADMIN' && !nz(body.feeReason)) {
        throw new HttpError(400, 'A reason is required when changing the course fee');
      }
      fee = body.agreedFee;
    }
    if (fee === null || fee === undefined) throw new HttpError(400, 'This course has no price; enter the fee');
    const notes = [nz(body.notes), body.agreedFee !== undefined && nz(body.feeReason) ? `Fee set to ${fee}: ${body.feeReason}` : null]
      .filter(Boolean)
      .join('\n');
    const r = db
      .prepare(
        'INSERT INTO enrolments(student_id, course_type_id, agreed_fee, enrol_date, notes, created_by) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(studentId, course.id, fee, body.enrolDate ?? today(), notes || null, user.id);
    const id = Number(r.lastInsertRowid);
    audit(db, user.id, 'create', 'enrolment', id, undefined, { studentId, courseTypeId: course.id, fee });
    if (course.currentPrice !== null && fee !== course.currentPrice) {
      addNotification(db, {
        kind: 'ALERT',
        title: 'Fee different from the price list',
        body: `${(db.prepare('SELECT full_name FROM students WHERE id = ?').get(studentId) as { full_name: string }).full_name} enrolled in ${course.name} at MK ${fee.toLocaleString('en-US')} (list MK ${course.currentPrice.toLocaleString('en-US')}) by ${user.fullName}${body.feeReason ? `: ${body.feeReason}` : ''}`,
        link: `/students/${studentId}`,
        fromUserId: user.id,
        toRole: 'ADMIN',
      });
    }
    return id;
  });
}

export function updateEnrolment(db: DB, user: AuthUser, id: number, body: z.infer<typeof UpdateEnrolmentBody>): number {
  return tx(db, () => {
    const before = db.prepare('SELECT * FROM enrolments WHERE id = ?').get(id) as any;
    if (!before) throw new HttpError(404, 'Enrolment not found');
    if (body.agreedFee !== undefined && body.agreedFee !== before.agreed_fee) {
      if (user.role !== 'ADMIN') throw new HttpError(403, 'Only an administrator can change an existing fee');
      if (!nz(body.feeReason)) throw new HttpError(400, 'A reason is required when changing the course fee');
    }
    if (body.status === 'CANCELLED' && before.status !== 'CANCELLED' && (nz(body.statusReason) ?? '').length < 3) {
      throw new HttpError(400, 'Please give a reason for cancelling the course');
    }
    if (body.adjustment && (body.agreedFee === undefined || body.agreedFee === before.agreed_fee)) throw new HttpError(400, 'The adjustment does not change the balance');
    let notes = body.notes === undefined ? before.notes : nz(body.notes);
    const status = body.status ?? before.status;
    // Remember when the course was finished (cleared again if it is re-opened).
    const completedAt = status === 'COMPLETED' ? (before.status === 'COMPLETED' ? before.completed_at : today()) : null;
    db.prepare('UPDATE enrolments SET agreed_fee = ?, status = ?, notes = ?, completed_at = ? WHERE id = ?').run(
      body.agreedFee ?? before.agreed_fee,
      status,
      notes,
      completedAt,
      id,
    );
    audit(db, user.id, 'update', 'enrolment', id, before, body);
    const who = (db.prepare('SELECT full_name FROM students WHERE id = ?').get(before.student_id) as { full_name: string }).full_name;
    const courseName = (db.prepare('SELECT name FROM course_types WHERE id = ?').get(before.course_type_id) as { name: string }).name;
    if (body.agreedFee !== undefined && body.agreedFee !== before.agreed_fee) {
      addNotification(db, {
        kind: 'ALERT',
        title: 'Course fee changed',
        body: `${who} - ${courseName}: MK ${before.agreed_fee.toLocaleString('en-US')} → MK ${body.agreedFee.toLocaleString('en-US')} by ${user.fullName}: ${body.feeReason}`,
        link: `/students/${before.student_id}`,
        fromUserId: user.id,
        toRole: 'ADMIN',
      });
    }
    if (body.status === 'CANCELLED' && before.status !== 'CANCELLED') {
      addNotification(db, {
        kind: 'ALERT',
        title: 'Course cancelled',
        body: `${who} - ${courseName} (fee MK ${before.agreed_fee.toLocaleString('en-US')}) cancelled by ${user.fullName}: ${body.statusReason}`,
        link: `/students/${before.student_id}`,
        fromUserId: user.id,
        toRole: 'ADMIN',
      });
    }
    return before.student_id as number;
  });
}

// ---------------------------------------------------------------- receipts & transactions

export function nextReceiptNo(db: DB): number {
  const r = db
    .prepare(
      // Imported receipt numbers are not trusted (typos such as 2414124142); the import sets receipt_start instead.
      `SELECT MAX(n) AS n FROM (
         SELECT MAX(receipt_no) AS n FROM receipts
         UNION ALL SELECT MAX(receipt_no) FROM transactions WHERE legacy = 0
         UNION ALL SELECT CAST(value AS INTEGER) - 1 FROM settings WHERE key = 'receipt_start')`,
    )
    .get() as { n: number | null };
  return (r.n ?? 0) + 1;
}

export function issueReceipt(db: DB, user: AuthUser, body: z.infer<typeof ReceiptBody>): number {
  return tx(db, () => {
    const enrolIds = [...new Set(body.items.map((i) => i.enrolmentId))];
    const enrols = db
      .prepare(`SELECT id, student_id, status FROM enrolments WHERE id IN (${enrolIds.map(() => '?').join(',')})`)
      .all(...enrolIds) as { id: number; student_id: number; status: string }[];
    if (enrols.length !== enrolIds.length) throw new HttpError(404, 'Enrolment not found');
    const studentIds = new Set(enrols.map((e) => e.student_id));
    if (studentIds.size !== 1) throw new HttpError(400, 'A receipt can only cover one student');
    if (enrols.some((e) => e.status === 'CANCELLED')) throw new HttpError(400, 'Cannot record money against a cancelled course');
    if (user.role !== 'ADMIN' && body.items.some((i) => i.kind === 'REFUND')) {
      throw new HttpError(403, 'Only an administrator can record refunds');
    }

    const receiptNo = nextReceiptNo(db);
    const date = body.date ?? today();
    const total = body.items.reduce((a, i) => a + (i.kind === 'REFUND' ? -i.amount : i.kind === 'DISCOUNT' ? 0 : i.amount), 0);
    db.prepare('INSERT INTO receipts(receipt_no, issued_by, student_id, method, total) VALUES (?, ?, ?, ?, ?)').run(
      receiptNo,
      user.id,
      [...studentIds][0]!,
      body.method,
      total,
    );
    const ins = db.prepare(
      'INSERT INTO transactions(enrolment_id, kind, amount, receipt_no, txn_date, method, note, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    );
    for (const i of body.items) {
      ins.run(i.enrolmentId, i.kind, i.amount, receiptNo, date, body.method, nz(i.note), user.id);
    }
    audit(db, user.id, 'create', 'receipt', receiptNo, undefined, body);
    const refund = body.items.filter((i) => i.kind === 'REFUND').reduce((a, i) => a + i.amount, 0);
    if (refund > 0) {
      const sid = [...studentIds][0]!;
      addNotification(db, {
        kind: 'ALERT',
        title: 'Refund paid out',
        body: `MK ${refund.toLocaleString('en-US')} refunded to ${(db.prepare('SELECT full_name FROM students WHERE id = ?').get(sid) as { full_name: string }).full_name} on receipt ${receiptNo} by ${user.fullName}`,
        link: `/students/${sid}`,
        fromUserId: user.id,
        toRole: 'ADMIN',
      });
    }
    return receiptNo;
  });
}

export function voidTransaction(db: DB, user: AuthUser, id: number, reason: string): number {
  return tx(db, () => {
    const t = db
      .prepare('SELECT t.*, e.student_id FROM transactions t JOIN enrolments e ON e.id = t.enrolment_id WHERE t.id = ?')
      .get(id) as any;
    if (!t) throw new HttpError(404, 'Transaction not found');
    if (t.voided) throw new HttpError(400, 'This entry has already been reversed');
    db.prepare("UPDATE transactions SET voided = 1, void_reason = ?, voided_by = ?, voided_at = datetime('now') WHERE id = ?").run(reason, user.id, id);
    audit(db, user.id, 'void', 'transaction', id, t, { reason });
    addNotification(db, {
      kind: 'ALERT',
      title: 'Entry reversed',
      body: `${t.kind === 'RTD_FEE' ? 'RTD fee' : t.kind.charAt(0) + t.kind.slice(1).toLowerCase()} of MK ${t.amount.toLocaleString('en-US')}${t.receipt_no ? ` (receipt ${t.receipt_no})` : ''} for ${(db.prepare('SELECT full_name FROM students WHERE id = ?').get(t.student_id) as { full_name: string }).full_name} reversed by ${user.fullName}: ${reason}`,
      link: `/students/${t.student_id}`,
      fromUserId: user.id,
      toRole: 'ADMIN',
    });
    return t.student_id as number;
  });
}

export function getReceipt(db: DB, receiptNo: number): ReceiptDTO {
  const r = db
    .prepare(
      `SELECT r.*, u.full_name AS issued_by_name, s.full_name, s.phone, s.trn
       FROM receipts r JOIN students s ON s.id = r.student_id LEFT JOIN users u ON u.id = r.issued_by
       WHERE r.receipt_no = ?`,
    )
    .get(receiptNo) as any;
  if (!r) throw new HttpError(404, 'Receipt not found');
  const lines = db
    .prepare(
      `SELECT t.kind, t.amount, t.note, t.voided, c.name AS course_name, t.enrolment_id, t.id
       FROM transactions t JOIN enrolments e ON e.id = t.enrolment_id JOIN course_types c ON c.id = e.course_type_id
       WHERE t.receipt_no = ? AND t.legacy = 0 ORDER BY t.id`,
    )
    .all(receiptNo) as any[];
  // Balance after this receipt: fee minus everything up to and including this receipt's transactions.
  const balanceAfter = db.prepare(
    `SELECT e.agreed_fee - COALESCE(SUM(CASE WHEN t.kind IN ('PAYMENT','DISCOUNT') THEN t.amount
                                             WHEN t.kind = 'REFUND' THEN -t.amount END), 0) AS bal
     FROM enrolments e LEFT JOIN transactions t ON t.enrolment_id = e.id AND t.voided = 0 AND t.id <= ?
     WHERE e.id = ?`,
  );
  return {
    receiptNo: r.receipt_no,
    issuedAt: r.issued_at,
    issuedBy: r.issued_by_name,
    method: r.method,
    total: r.total,
    student: { id: r.student_id, fullName: r.full_name, phone: r.phone, trn: r.trn },
    lines: lines.map((l) => ({
      kind: l.kind as TxnKind,
      amount: l.amount,
      courseName: l.course_name,
      note: l.note,
      voided: !!l.voided,
      balanceAfter: (balanceAfter.get(l.id, l.enrolment_id) as { bal: number }).bal,
    })),
    school: {
      name: getSetting(db, 'school_name') ?? 'APULE Driving School',
      address: getSetting(db, 'school_address') ?? '',
      phone: getSetting(db, 'school_phone') ?? '',
    },
  };
}
