import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { listBackups, restoreBackup } from '../src/server/backup.ts';
import { openDb } from '../src/server/db/db.ts';
import { createServer, isPrivateAddress, type ApuleServer } from '../src/server/app.ts';

let srv: ApuleServer;
let adminToken: string;

async function call(method: string, url: string, body?: unknown, token = adminToken) {
  const res = await srv.app.inject({
    method: method as any,
    url,
    payload: body as any,
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
  return { status: res.statusCode, body: res.body ? res.json() : undefined };
}

beforeEach(async () => {
  srv = createServer({ dbPath: ':memory:' });
  const r = await call('POST', '/api/setup', { username: 'admin', fullName: 'Admin', password: 'secret1' }, '');
  expect(r.status).toBe(201);
  adminToken = r.body.token;
});

afterEach(async () => {
  await srv.close();
});

async function makeClerk() {
  await call('POST', '/api/users', { username: 'clerk', fullName: 'Clerk One', password: 'secret2', role: 'CLERK' });
  const r = await call('POST', '/api/auth/login', { username: 'clerk', password: 'secret2' }, '');
  return r.body.token as string;
}

async function seedStudentWithCourse() {
  const c = await call('POST', '/api/courses', { licenceClass: 'C1', durationDays: 40, price: 395000 });
  const s = await call('POST', '/api/students', { fullName: 'Chisomo Sapala', phone: '0888000111', trn: '20220104000621' });
  const e = await call('POST', `/api/students/${s.body.id}/enrolments`, { courseTypeId: c.body.id });
  return { courseId: c.body.id as number, studentId: s.body.id as number, enrolmentId: e.body.enrolments[0].id as number };
}

describe('setup & auth', () => {
  it('health reports setup done; setup cannot run twice', async () => {
    expect((await call('GET', '/api/health', undefined, '')).body.needsSetup).toBe(false);
    const again = await call('POST', '/api/setup', { username: 'x', fullName: 'X', password: 'secret1' }, '');
    expect(again.status).toBe(409);
  });

  it('rejects requests without a token and bad passwords', async () => {
    expect((await call('GET', '/api/students', undefined, '')).status).toBe(401);
    expect((await call('POST', '/api/auth/login', { username: 'admin', password: 'nope' }, '')).status).toBe(401);
    expect((await call('POST', '/api/auth/login', { username: 'ADMIN', password: 'secret1' }, '')).status).toBe(200);
  });

  it('clerks cannot manage users or prices', async () => {
    const clerk = await makeClerk();
    expect((await call('GET', '/api/users', undefined, clerk)).status).toBe(403);
    expect((await call('POST', '/api/courses', { licenceClass: 'B', durationDays: 10, price: 1 }, clerk)).status).toBe(403);
  });

  it('cannot remove the last administrator', async () => {
    const r = await call('PATCH', '/api/users/1', { role: 'CLERK' });
    expect(r.status).toBe(400);
  });

  it('deactivated users are locked out immediately', async () => {
    const clerk = await makeClerk();
    await call('PATCH', '/api/users/2', { active: false });
    expect((await call('GET', '/api/students', undefined, clerk)).status).toBe(401);
  });
});

describe('ledger', () => {
  it('enrolment uses the current price and payments reduce the balance', async () => {
    const { studentId, enrolmentId } = await seedStudentWithCourse();
    const rec = await call('POST', '/api/receipts', {
      method: 'CASH',
      items: [
        { enrolmentId, kind: 'PAYMENT', amount: 200000 },
        { enrolmentId, kind: 'RTD_FEE', amount: 53000 },
      ],
    });
    expect(rec.status).toBe(201);
    expect(rec.body.total).toBe(253000);
    expect(rec.body.lines[0].balanceAfter).toBe(195000);

    const s = await call('GET', `/api/students/${studentId}`);
    expect(s.body.enrolments[0].agreedFee).toBe(395000);
    expect(s.body.balance).toBe(195000);
    expect(s.body.enrolments[0].rtdFees).toBe(53000);
  });

  it('receipt numbers are sequential and continue from receipt_start', async () => {
    const { enrolmentId } = await seedStudentWithCourse();
    srv.db.prepare("INSERT INTO settings(key, value) VALUES ('receipt_start', '25000')").run();
    const a = await call('POST', '/api/receipts', { items: [{ enrolmentId, kind: 'PAYMENT', amount: 1000 }] });
    const b = await call('POST', '/api/receipts', { items: [{ enrolmentId, kind: 'PAYMENT', amount: 1000 }] });
    expect(a.body.receiptNo).toBe(25000);
    expect(b.body.receiptNo).toBe(25001);
  });

  it('many concurrent receipts never share a number', async () => {
    const { enrolmentId } = await seedStudentWithCourse();
    const results = await Promise.all(
      Array.from({ length: 25 }, () => call('POST', '/api/receipts', { items: [{ enrolmentId, kind: 'PAYMENT', amount: 100 }] })),
    );
    const nos = results.map((r) => r.body.receiptNo);
    expect(new Set(nos).size).toBe(25);
  });

  it('clerk must give a reason to change the fee; only admin can void', async () => {
    const clerk = await makeClerk();
    const { courseId, studentId, enrolmentId } = await seedStudentWithCourse();
    const noReason = await call('POST', `/api/students/${studentId}/enrolments`, { courseTypeId: courseId, agreedFee: 300000 }, clerk);
    expect(noReason.status).toBe(400);
    const withReason = await call(
      'POST',
      `/api/students/${studentId}/enrolments`,
      { courseTypeId: courseId, agreedFee: 300000, feeReason: 'Promotion' },
      clerk,
    );
    expect(withReason.status).toBe(201);

    const rec = await call('POST', '/api/receipts', { items: [{ enrolmentId, kind: 'PAYMENT', amount: 5000 }] }, clerk);
    const txnId = (await call('GET', `/api/students/${studentId}`)).body.enrolments[0].transactions[0].id;
    expect(rec.status).toBe(201);
    expect((await call('POST', `/api/transactions/${txnId}/void`, { reason: 'typo' }, clerk)).status).toBe(403);
    const voided = await call('POST', `/api/transactions/${txnId}/void`, { reason: 'typo' });
    expect(voided.body.enrolments[0].balance).toBe(395000);
  });

  it('search finds by name words, phone, TRN and receipt number', async () => {
    const { enrolmentId } = await seedStudentWithCourse();
    await call('POST', '/api/students', { fullName: 'Abel Testuser' });
    const rec = await call('POST', '/api/receipts', { items: [{ enrolmentId, kind: 'PAYMENT', amount: 100 }] });
    const q = async (s: string) => (await call('GET', `/api/students?q=${encodeURIComponent(s)}`)).body.rows.map((r: any) => r.fullName);
    expect(await q('sapala chis')).toEqual(['Chisomo Sapala']);
    expect(await q('0888000')).toEqual(['Chisomo Sapala']);
    expect(await q('20220104000621')).toEqual(['Chisomo Sapala']);
    expect(await q(String(rec.body.receiptNo))).toEqual(['Chisomo Sapala']);
    expect((await call('GET', '/api/students?withBalance=true')).body.total).toBe(1);
  });

  it('validation errors are readable', async () => {
    const r = await call('POST', '/api/students', { fullName: '' });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/fullName/);
  });

  it('every change is in the audit log', async () => {
    await seedStudentWithCourse();
    const log = (await call('GET', '/api/audit')).body.rows as any[];
    expect(log.map((l) => l.entity)).toEqual(expect.arrayContaining(['user', 'course', 'student', 'enrolment']));
  });
});

describe('reports, export, backups', () => {
  it('takings, outstanding and enrolment reports', async () => {
    const { enrolmentId } = await seedStudentWithCourse();
    await call('POST', '/api/receipts', {
      date: '2026-11-03',
      items: [
        { enrolmentId, kind: 'PAYMENT', amount: 100000 },
        { enrolmentId, kind: 'RTD_FEE', amount: 50000 },
        { enrolmentId, kind: 'DISCOUNT', amount: 5000 },
      ],
    });
    const t = await call('GET', '/api/reports/takings?from=2026-11-01&to=2026-11-30&groupBy=month');
    expect(t.body.rows).toEqual([
      { period: '2026-11', payments: 100000, rtdFees: 50000, refunds: 0, discounts: 5000, cashIn: 150000, count: 3 },
    ]);
    const o = await call('GET', '/api/reports/outstanding');
    expect(o.body.total).toBe(290000);
    const today = new Date().toISOString().slice(0, 10);
    const e = await call('GET', `/api/reports/enrolments?from=2000-01-01&to=${today}`);
    expect(e.body[0]).toMatchObject({ enrolments: 1, fees: 395000, fullyPaid: 0 });
  });

  it('exports valid xlsx files', async () => {
    await seedStudentWithCourse();
    const res = await srv.app.inject({ url: '/api/export/students', headers: { authorization: `Bearer ${adminToken}` } });
    expect(res.statusCode).toBe(200);
    expect(res.rawPayload.subarray(0, 2).toString()).toBe('PK');
    expect((await call('GET', '/api/export/nonsense')).status).toBe(400);
  });

  it('backs up a live database and restores it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'apule-'));
    try {
      const dbPath = join(dir, 'live.db');
      const live = (await import('../src/server/app.ts')).createServer({ dbPath, backupDir: join(dir, 'backups') });
      const setup = await live.app.inject({ method: 'POST', url: '/api/setup', payload: { username: 'admin', fullName: 'A', password: 'secret1' } });
      const tok = setup.json().token;
      const auth = { authorization: `Bearer ${tok}` };
      await live.app.inject({ method: 'POST', url: '/api/students', headers: auth, payload: { fullName: 'Before Backup' } });
      const b = await live.app.inject({ method: 'POST', url: '/api/backups', headers: auth });
      expect(b.statusCode).toBe(200);
      await live.app.inject({ method: 'POST', url: '/api/students', headers: auth, payload: { fullName: 'After Backup' } });
      await live.close();

      restoreBackup(listBackups(join(dir, 'backups'))[0]!.path, dbPath);
      const db = openDb(dbPath);
      const names = (db.prepare('SELECT full_name FROM students').all() as any[]).map((r) => r.full_name);
      db.close();
      expect(names).toEqual(['Before Backup']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('isPrivateAddress', () => {
  it('accepts LAN and loopback, rejects public', () => {
    for (const ip of ['127.0.0.1', '::1', '192.168.1.20', '10.0.0.5', '172.20.1.1', '::ffff:192.168.0.3']) {
      expect(isPrivateAddress(ip)).toBe(true);
    }
    for (const ip of ['8.8.8.8', '172.32.0.1', '41.70.1.1']) expect(isPrivateAddress(ip)).toBe(false);
  });
});

describe('receipt numbering after import', () => {
  it('ignores huge legacy receipt numbers', async () => {
    const { enrolmentId } = await seedStudentWithCourse();
    srv.db.prepare("INSERT INTO transactions(enrolment_id, kind, amount, receipt_no, legacy) VALUES (?, 'PAYMENT', 1, 2414124142, 1)").run(enrolmentId);
    srv.db.prepare("INSERT INTO settings(key, value) VALUES ('receipt_start', '24985')").run();
    const r = await call('POST', '/api/receipts', { items: [{ enrolmentId, kind: 'PAYMENT', amount: 1000 }] });
    expect(r.body.receiptNo).toBe(24985);
  });
});
