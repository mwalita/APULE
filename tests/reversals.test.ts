import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createServer, type ApuleServer } from '../src/server/app.ts';

let srv: ApuleServer;
let admin: string;
let clerk: string;

async function call(method: string, url: string, body?: unknown, token = admin) {
  const res = await srv.app.inject({ method: method as any, url, payload: body as any, headers: token ? { authorization: `Bearer ${token}` } : {} });
  return { status: res.statusCode, body: res.body ? res.json() : undefined };
}

beforeEach(async () => {
  srv = createServer({ dbPath: ':memory:' });
  admin = (await call('POST', '/api/setup', { username: 'admin', fullName: 'Admin', password: 'secret1' }, '')).body.token;
  await call('POST', '/api/users', { username: 'clerk', fullName: 'Clerk One', password: 'secret2', role: 'CLERK' });
  clerk = (await call('POST', '/api/auth/login', { username: 'clerk', password: 'secret2' }, '')).body.token;
});
afterEach(async () => {
  await srv.close();
});

async function seed(fee = 400000) {
  const c = await call('POST', '/api/courses', { licenceClass: 'B', durationDays: 20, price: fee });
  const s = await call('POST', '/api/students', { fullName: 'Test Student', phone: '0999000000' });
  const e = await call('POST', `/api/students/${s.body.id}/enrolments`, { courseTypeId: c.body.id, enrolDate: '2026-10-01' });
  return { studentId: s.body.id as number, enrolmentId: e.body.enrolments[0].id as number };
}
const pay = (enrolmentId: number, amount: number, kind = 'PAYMENT', date = '2026-10-05') =>
  call('POST', '/api/receipts', { date, items: [{ enrolmentId, kind, amount }] }).then((r) => r.body);
const statement = async (id: number) => (await call('GET', `/api/students/${id}/statement`)).body;
const balanceOf = async (id: number) => (await call('GET', `/api/students/${id}`)).body.enrolments[0].balance;

describe('reversals on statements', () => {
  it('shows the original entry and a reversal that cancels it, with the reason', async () => {
    const a = await seed();
    const r = await pay(a.enrolmentId, 100000);
    const t = (await call('GET', `/api/students/${a.studentId}`)).body.enrolments[0].transactions[0];
    expect((await call('POST', `/api/transactions/${t.id}/void`, { reason: 'Wrong student' })).status).toBe(200);

    const acc = (await statement(a.studentId)).accounts[0];
    const types = acc.lines.map((l: any) => l.type);
    expect(types).toEqual(['FEE', 'PAYMENT', 'REVERSAL']);
    const rev = acc.lines[2];
    expect(rev).toMatchObject({ debit: 100000, credit: 0, balance: 400000 });
    expect(rev.description).toContain(`receipt ${r.receiptNo}`);
    expect(rev.description).toContain('Wrong student');
    expect(acc.reversals).toBe(1);
    expect(acc.totals).toMatchObject({ paid: 0, balance: 400000, debits: 500000, credits: 100000 });

    const txn = (await call('GET', `/api/students/${a.studentId}`)).body.enrolments[0].transactions[0];
    expect(txn).toMatchObject({ voided: true, voidReason: 'Wrong student', voidedBy: 'Admin' });
    expect(txn.voidedAt).toBeTruthy();
  });

  it('a reversed RTD fee is marked and left out of the RTD total', async () => {
    const a = await seed();
    await pay(a.enrolmentId, 53000, 'RTD_FEE');
    const t = (await call('GET', `/api/students/${a.studentId}`)).body.enrolments[0].transactions[0];
    await call('POST', `/api/transactions/${t.id}/void`, { reason: 'Paid twice' });
    const acc = (await statement(a.studentId)).accounts[0];
    expect(acc.rtd[0]).toMatchObject({ amount: 53000, reversed: true });
    expect(acc.totals.rtd).toBe(0);
  });
});

describe('cancellations and adjustments', () => {
  it('cancelling needs a reason and writes off what is owed; reinstating charges it again', async () => {
    const a = await seed();
    await pay(a.enrolmentId, 150000);
    expect((await call('PATCH', `/api/enrolments/${a.enrolmentId}`, { status: 'CANCELLED' })).status).toBe(400);
    expect((await call('PATCH', `/api/enrolments/${a.enrolmentId}`, { status: 'CANCELLED', statusReason: 'Moved to Lilongwe' })).status).toBe(200);

    let acc = (await statement(a.studentId)).accounts[0];
    const cancel = acc.lines.find((l: any) => l.type === 'CANCELLATION');
    expect(cancel).toMatchObject({ credit: 250000, balance: 0 });
    expect(cancel.description).toContain('Moved to Lilongwe');
    expect(acc.cancellation).toMatchObject({ reason: 'Moved to Lilongwe', by: 'Admin' });
    expect(acc.totals.writtenOff).toBe(250000);

    await call('PATCH', `/api/enrolments/${a.enrolmentId}`, { status: 'ACTIVE', statusReason: 'Came back' });
    acc = (await statement(a.studentId)).accounts[0];
    expect(acc.lines.at(-1)).toMatchObject({ type: 'REINSTATEMENT', debit: 250000, balance: 250000 });
    expect(acc.totals.balance).toBe(await balanceOf(a.studentId));
    expect(acc.cancellation).toBeNull();

    const events = (await call('GET', `/api/students/${a.studentId}`)).body.enrolments[0].events;
    expect(events.map((e: any) => e.type)).toEqual(['CANCELLED', 'REINSTATED']);
  });

  it('adjustments: extra charge and write-off appear as adjustment lines, and only administrators can make them', async () => {
    const a = await seed();
    expect((await call('PATCH', `/api/enrolments/${a.enrolmentId}`, { agreedFee: 450000, feeReason: 'Extra lessons', adjustment: 'CHARGE' }, clerk)).status).toBe(403);
    await call('PATCH', `/api/enrolments/${a.enrolmentId}`, { agreedFee: 450000, feeReason: 'Extra lessons', adjustment: 'CHARGE' });
    await call('PATCH', `/api/enrolments/${a.enrolmentId}`, { agreedFee: 420000, feeReason: 'Goodwill', adjustment: 'WRITE_OFF' });
    const acc = (await statement(a.studentId)).accounts[0];
    const adj = acc.lines.filter((l: any) => l.type === 'ADJUSTMENT');
    expect(adj).toHaveLength(2);
    expect(adj[0]).toMatchObject({ debit: 50000, credit: 0 });
    expect(adj[0].description).toBe('Adjustment: additional charge - Extra lessons');
    expect(adj[1]).toMatchObject({ debit: 0, credit: 30000 });
    expect(adj[1].description).toBe('Adjustment: amount written off - Goodwill');
    expect(acc.totals).toMatchObject({ fees: 420000, balance: 420000 });
    expect(acc.adjustments).toBe(2);
    expect((await call('PATCH', `/api/enrolments/${a.enrolmentId}`, { agreedFee: 420000, feeReason: 'x', adjustment: 'CHARGE' })).status).toBe(400);
  });
});

describe('demand notices', () => {
  it('issues a numbered notice for what is owed, snoozes the reminder, and escalates on repeat', async () => {
    const a = await seed();
    await pay(a.enrolmentId, 100000);
    await call('PUT', '/api/settings', { demand_days: '10' });
    const n1 = await call('POST', `/api/students/${a.studentId}/demand-notices`, undefined, clerk);
    expect(n1.status).toBe(201);
    expect(n1.body).toMatchObject({ level: 1, title: 'Demand notice', amount: 300000, daysToPay: 10, lastPayment: '2026-10-05', issuedBy: 'Clerk One' });
    expect(n1.body.noticeNo).toMatch(/^DN-\d{6}$/);
    expect(n1.body.items).toEqual([{ courseName: 'B - 20 days', enrolDate: '2026-10-01', fee: 400000, paid: 100000, balance: 300000 }]);

    const n2 = (await call('POST', `/api/students/${a.studentId}/demand-notices`)).body;
    const n3 = (await call('POST', `/api/students/${a.studentId}/demand-notices`)).body;
    expect([n2.title, n3.title]).toEqual(['Second demand notice', 'Final demand notice']);
    expect(n3.previous.map((p: any) => p.noticeNo)).toEqual([n1.body.noticeNo, n2.noticeNo]);

    // reprint is identical even after a payment
    await pay(a.enrolmentId, 300000, 'PAYMENT', '2026-12-01');
    expect((await call('GET', `/api/demand-notices/${n1.body.id}`)).body.amount).toBe(300000);
    const reg = (await call('GET', '/api/demand-notices')).body;
    expect(reg.total).toBe(3);
    expect(reg.rows[0]).toMatchObject({ studentName: 'Test Student', status: 'PAID', balanceNow: 0 });
  });

  it('refuses a notice when nothing is owed, and bulk issue skips those students', async () => {
    const a = await seed();
    await pay(a.enrolmentId, 400000);
    expect((await call('POST', `/api/students/${a.studentId}/demand-notices`)).status).toBe(400);
    const b = await seed(200000);
    const r = (await call('POST', '/api/demand-notices', { studentIds: [a.studentId, b.studentId] })).body;
    expect(r.notices).toHaveLength(1);
    expect(r.skipped).toBe(1);
    expect(r.notices[0].student.id).toBe(b.studentId);
  });
});
