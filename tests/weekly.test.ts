import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addressesFor } from '../src/main/hostname.ts';
import { createServer, type ApuleServer } from '../src/server/app.ts';
import { weekStart } from '../src/server/services/weekly.ts';

let srv: ApuleServer;
let admin: string;

async function call(method: string, url: string, body?: unknown, token = admin) {
  const res = await srv.app.inject({ method: method as any, url, payload: body as any, headers: token ? { authorization: `Bearer ${token}` } : {} });
  return { status: res.statusCode, body: res.body ? res.json() : undefined };
}

beforeEach(async () => {
  srv = createServer({ dbPath: ':memory:' });
  admin = (await call('POST', '/api/setup', { username: 'admin', fullName: 'Admin', password: 'secret1' }, '')).body.token;
});
afterEach(async () => {
  await srv.close();
});

async function seed() {
  await call('POST', '/api/users', { username: 'clerk', fullName: 'Clerk One', password: 'secret2', role: 'CLERK' });
  const clerk = (await call('POST', '/api/auth/login', { username: 'clerk', password: 'secret2' }, '')).body.token as string;
  const c = await call('POST', '/api/courses', { licenceClass: 'C1', durationDays: 40, price: 395000 });
  const s = await call('POST', '/api/students', { fullName: 'Chisomo Sapala' });
  const e = await call('POST', `/api/students/${s.body.id}/enrolments`, { courseTypeId: c.body.id });
  return { clerk, courseId: c.body.id as number, studentId: s.body.id as number, enrolmentId: e.body.enrolments[0].id as number };
}

describe('weekly report', () => {
  it('weeks run Monday to Sunday', () => {
    expect(weekStart('2026-11-02')).toBe('2026-11-02'); // Monday
    expect(weekStart('2026-11-05')).toBe('2026-11-02');
    expect(weekStart('2026-11-08')).toBe('2026-11-02'); // Sunday
  });

  it('summarises the week and lists issues', async () => {
    const { clerk, courseId, studentId, enrolmentId } = await seed();
    await call(
      'POST',
      '/api/receipts',
      {
        date: '2026-11-03',
        method: 'MOBILE',
        items: [
          { enrolmentId, kind: 'PAYMENT', amount: 100000 },
          { enrolmentId, kind: 'RTD_FEE', amount: 50000 },
          { enrolmentId, kind: 'DISCOUNT', amount: 5000 },
        ],
      },
      clerk,
    );
    await call('POST', '/api/receipts', { date: '2026-11-10', items: [{ enrolmentId, kind: 'PAYMENT', amount: 1 }] }); // next week
    await call('POST', `/api/students/${studentId}/enrolments`, { courseTypeId: courseId, agreedFee: 300000, feeReason: 'Promotion', enrolDate: '2026-11-04' }, clerk);

    const r = await call('GET', '/api/reports/weekly?from=2026-11-05');
    expect(r.status).toBe(200);
    const w = r.body;
    expect(w.period).toEqual({ from: '2026-11-02', to: '2026-11-08' });
    expect(w.byDay).toHaveLength(7);
    expect(w.byDay[1]).toMatchObject({ period: '2026-11-03', payments: 100000, rtdFees: 50000, cashIn: 150000 });
    expect(w.summary).toMatchObject({ cashIn: 150000, discounts: 5000, receipts: 1, newEnrolments: 1 });
    expect(w.transactions).toHaveLength(3);
    expect(w.byMethod).toEqual([{ method: 'MOBILE', cashIn: 150000 }]);
    expect(w.issues.discounts).toHaveLength(1);
    expect(w.issues.feeOverrides).toEqual([expect.objectContaining({ agreedFee: 300000, listPrice: 395000, byUser: 'Clerk One' })]);
    expect(w.issues.backupWarning).toMatch(/No backup/);
  });

  it('does not count imported students as new', async () => {
    await seed(); // one new student
    const legacy = Number(srv.db.prepare("INSERT INTO students(full_name) VALUES ('Imported Person')").run().lastInsertRowid);
    srv.db.prepare('INSERT INTO enrolments(student_id, course_type_id, agreed_fee, legacy_row) VALUES (?, 1, 100, 42)').run(legacy);
    const w = (await call('GET', `/api/reports/weekly?from=${new Date().toISOString().slice(0, 10)}`)).body;
    expect(w.summary.newStudents).toBe(1);
  });

  it('flags students who owe money and have not paid for 30 days', async () => {
    const { enrolmentId } = await seed();
    srv.db.prepare("UPDATE enrolments SET enrol_date = '2026-01-05' WHERE id = ?").run(enrolmentId);
    const w = (await call('GET', '/api/reports/weekly?from=2026-11-02')).body;
    expect(w.issues.staleDebtors.count).toBe(1);
    expect(w.issues.staleDebtors.top[0]).toMatchObject({ studentName: 'Chisomo Sapala', balance: 395000 });
  });

  it('lists voids and fee changes made during the week', async () => {
    const { enrolmentId, studentId } = await seed();
    const today = new Date().toISOString().slice(0, 10);
    await call('POST', '/api/receipts', { items: [{ enrolmentId, kind: 'PAYMENT', amount: 1000 }] });
    const txn = (await call('GET', `/api/students/${studentId}`)).body.enrolments[0].transactions[0].id;
    await call('POST', `/api/transactions/${txn}/void`, { reason: 'typed twice' });
    await call('PATCH', `/api/enrolments/${enrolmentId}`, { agreedFee: 350000, feeReason: 'Manager approved' });
    const w = (await call('GET', `/api/reports/weekly?from=${today}`)).body;
    expect(w.issues.voided).toEqual([expect.objectContaining({ amount: 1000, reason: 'typed twice' })]);
    expect(w.issues.feeChanges).toEqual([expect.objectContaining({ from: 395000, to: 350000, reason: 'Manager approved' })]);
  });
});

describe('server name responder', () => {
  it("answers with the address on the asker's subnet", () => {
    const ifaces = [
      { address: '10.8.0.2', netmask: '255.255.255.0' }, // VPN
      { address: '192.168.1.212', netmask: '255.255.255.0' }, // Wi-Fi
    ];
    expect(addressesFor('192.168.1.40', ifaces)).toEqual(['192.168.1.212']);
    expect(addressesFor('172.16.0.9', ifaces)).toEqual(['10.8.0.2', '192.168.1.212']);
  });
});
