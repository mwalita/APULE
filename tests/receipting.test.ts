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

async function seed(name = 'Chisomo Sapala') {
  const c = await call('POST', '/api/courses', { licenceClass: 'C1', durationDays: 40, price: 395000 });
  const s = await call('POST', '/api/students', { fullName: name });
  const e = await call('POST', `/api/students/${s.body.id}/enrolments`, { courseTypeId: c.body.id, enrolDate: '2026-11-02' });
  return { studentId: s.body.id as number, enrolmentId: e.body.enrolments[0].id as number };
}

describe('receipt book', () => {
  it('lists receipts newest first with search by number or name', async () => {
    const a = await seed('Chisomo Sapala');
    const b = await seed('Abel Testuser');
    const r1 = (await call('POST', '/api/receipts', { date: '2026-11-03', items: [{ enrolmentId: a.enrolmentId, kind: 'PAYMENT', amount: 100000 }, { enrolmentId: a.enrolmentId, kind: 'RTD_FEE', amount: 53000 }] }, clerk)).body;
    const r2 = (await call('POST', '/api/receipts', { date: '2026-11-04', method: 'MOBILE', items: [{ enrolmentId: b.enrolmentId, kind: 'PAYMENT', amount: 50000 }] })).body;

    const all = (await call('GET', '/api/receipts', undefined, clerk)).body;
    expect(all.total).toBe(2);
    expect(all.sum).toBe(203000);
    expect(all.rows[0]).toMatchObject({ receiptNo: r2.receiptNo, studentName: 'Abel Testuser', method: 'MOBILE', status: 'OK', date: '2026-11-04' });
    expect(all.rows[1].items).toBe('Payment - C1 - 40 days; RTD fee - C1 - 40 days');
    expect(all.rows[1].issuedBy).toBe('Clerk One');

    expect((await call('GET', `/api/receipts?q=${r1.receiptNo}`)).body.rows.map((r: any) => r.receiptNo)).toEqual([r1.receiptNo]);
    expect((await call('GET', '/api/receipts?q=abel')).body.rows.map((r: any) => r.studentName)).toEqual(['Abel Testuser']);
  });

  it('an administrator can void a whole receipt; the balance is restored and the book shows VOID', async () => {
    const a = await seed();
    const r = (await call('POST', '/api/receipts', { items: [{ enrolmentId: a.enrolmentId, kind: 'PAYMENT', amount: 100000 }, { enrolmentId: a.enrolmentId, kind: 'RTD_FEE', amount: 53000 }] })).body;
    expect((await call('POST', `/api/receipts/${r.receiptNo}/void`, { reason: 'wrong student' }, clerk)).status).toBe(403);
    const v = await call('POST', `/api/receipts/${r.receiptNo}/void`, { reason: 'wrong student' });
    expect(v.status).toBe(200);
    expect(v.body.lines.every((l: any) => l.voided)).toBe(true);
    expect((await call('GET', '/api/receipts')).body.rows[0].status).toBe('VOID');
    expect((await call('GET', `/api/students/${a.studentId}`)).body.balance).toBe(395000);
    expect((await call('POST', `/api/receipts/${r.receiptNo}/void`, { reason: 'again' })).status).toBe(400);
  });
});

describe('student statement', () => {
  it('charges the fee, credits payments and discounts, keeps RTD separate, with a running balance', async () => {
    const a = await seed();
    await call('POST', '/api/receipts', { date: '2026-11-03', items: [{ enrolmentId: a.enrolmentId, kind: 'PAYMENT', amount: 200000 }, { enrolmentId: a.enrolmentId, kind: 'RTD_FEE', amount: 53000 }] });
    await call('POST', '/api/receipts', { date: '2026-11-10', items: [{ enrolmentId: a.enrolmentId, kind: 'DISCOUNT', amount: 15000, note: 'Loyal customer' }] });
    await call('POST', '/api/receipts', { date: '2026-11-20', method: 'MOBILE', items: [{ enrolmentId: a.enrolmentId, kind: 'PAYMENT', amount: 180000 }] });

    const st = (await call('GET', `/api/students/${a.studentId}/statement`, undefined, clerk)).body;
    const acc = st.accounts[0];
    expect(acc.lines.map((l: any) => [l.date, l.description, l.debit, l.credit, l.balance])).toEqual([
      ['2026-11-02', 'Course fee - C1 - 40 days', 395000, 0, 395000],
      ['2026-11-03', 'Payment - cash', 0, 200000, 195000],
      ['2026-11-10', 'Discount (Loyal customer)', 0, 15000, 180000],
      ['2026-11-20', 'Payment - mobile', 0, 180000, 0],
    ]);
    expect(acc.rtd).toEqual([expect.objectContaining({ date: '2026-11-03', amount: 53000 })]);
    expect(acc.totals).toEqual({ debits: 395000, credits: 395000, fees: 395000, paid: 380000, discounts: 15000, refunds: 0, writtenOff: 0, balance: 0, rtd: 53000 });
    expect(st.balance).toBe(0);
    expect(st.generatedBy).toBe('Clerk One');
  });

  it('shows fee changes as adjustments and records when the course was completed', async () => {
    const a = await seed();
    await call('PATCH', `/api/enrolments/${a.enrolmentId}`, { agreedFee: 350000, feeReason: 'Manager approved' });
    await call('POST', '/api/receipts', { items: [{ enrolmentId: a.enrolmentId, kind: 'PAYMENT', amount: 350000 }] });
    await call('PATCH', `/api/enrolments/${a.enrolmentId}`, { status: 'COMPLETED' });
    const acc = (await call('GET', `/api/students/${a.studentId}/statement?enrolmentId=${a.enrolmentId}`)).body.accounts[0];
    expect(acc.lines.map((l: any) => [l.description, l.debit, l.credit, l.balance])).toEqual([
      ['Course fee - C1 - 40 days', 395000, 0, 395000],
      ['Adjustment: fee reduced - Manager approved', 0, 45000, 350000],
      ['Payment - cash', 0, 350000, 0],
    ]);
    expect(acc.status).toBe('COMPLETED');
    expect(acc.completedAt).toBe(new Date().toISOString().slice(0, 10));
    // re-opening clears the completion date
    await call('PATCH', `/api/enrolments/${a.enrolmentId}`, { status: 'ACTIVE' });
    expect((await call('GET', `/api/students/${a.studentId}/statement`)).body.accounts[0].completedAt).toBeNull();
  });

  it('a voided receipt shows on the statement with its reversal', async () => {
    const a = await seed();
    const r = (await call('POST', '/api/receipts', { items: [{ enrolmentId: a.enrolmentId, kind: 'PAYMENT', amount: 1000 }] })).body;
    await call('POST', `/api/receipts/${r.receiptNo}/void`, { reason: 'typo' });
    const acc = (await call('GET', `/api/students/${a.studentId}/statement`)).body.accounts[0];
    expect(acc.lines.map((l: any) => [l.type, l.debit, l.credit, l.balance])).toEqual([
      ['FEE', 395000, 0, 395000],
      ['PAYMENT', 0, 1000, 394000],
      ['REVERSAL', 1000, 0, 395000],
    ]);
    expect(acc.lines[2].description).toBe(`Reversal of payment (receipt ${r.receiptNo}) - Receipt ${r.receiptNo} voided: typo`);
    expect(acc.reversals).toBe(1);
  });

  it('unknown course for the student is a 404', async () => {
    const a = await seed();
    expect((await call('GET', `/api/students/${a.studentId}/statement?enrolmentId=999`)).status).toBe(404);
  });
});

describe('dashboard', () => {
  it('today vs yesterday, owing, recent activity and prices to review', async () => {
    const a = await seed();
    const d = (n: number) => {
      const x = new Date();
      x.setDate(x.getDate() - n);
      return x.toISOString().slice(0, 10);
    };
    await call('POST', '/api/receipts', { date: d(1), items: [{ enrolmentId: a.enrolmentId, kind: 'PAYMENT', amount: 100000 }] });
    await call('POST', '/api/receipts', { date: d(0), items: [{ enrolmentId: a.enrolmentId, kind: 'PAYMENT', amount: 150000 }, { enrolmentId: a.enrolmentId, kind: 'RTD_FEE', amount: 50000 }] });
    srv.db.prepare("INSERT INTO price_list(course_type_id, amount, effective_from, label) VALUES (1, 500000, date('now'), 'Latest fee in old ledger (row 9) - please review')").run();
    const r = (await call('GET', '/api/dashboard', undefined, clerk)).body;
    expect(r.today).toMatchObject({ cashIn: 200000, receipts: 1, yesterday: 100000, change: 100 });
    expect(r.owing).toEqual({ count: 1, total: 145000 });
    expect(r.week).toHaveLength(7);
    expect(r.week[6]).toMatchObject({ payments: 150000, rtdFees: 50000 });
    expect(r.recentMoney[0]).toMatchObject({ kind: 'RTD_FEE', studentName: 'Chisomo Sapala', byUser: 'Admin' });
    expect(r.recentEnrolments[0]).toMatchObject({ courseName: 'C1 - 40 days', fee: 395000 });
    expect(r.pricesToReview).toBe(1);
    expect(r.newStudents.month).toBe(1);
  });
});

describe('reports overview (chart data)', () => {
  it('returns 12 months, methods, outstanding and enrolments by course', async () => {
    const a = await seed();
    const today = new Date().toISOString().slice(0, 10);
    await call('POST', '/api/receipts', { date: today, method: 'MOBILE', items: [{ enrolmentId: a.enrolmentId, kind: 'PAYMENT', amount: 95000 }, { enrolmentId: a.enrolmentId, kind: 'RTD_FEE', amount: 5000 }] });
    const o = (await call('GET', '/api/reports/overview')).body;
    expect(o.monthly).toHaveLength(12);
    expect(o.monthly[11]).toMatchObject({ month: today.slice(0, 7), payments: 95000, rtdFees: 5000, cashIn: 100000 });
    expect(o.byMethod).toEqual([{ method: 'MOBILE', cashIn: 100000 }]);
    expect(o.outstandingByCourse).toEqual([{ courseName: 'C1 - 40 days', students: 1, balance: 300000 }]);
  });
});

describe('table filters and paging', () => {
  it('students: page size, column filters and balance status', async () => {
    await seed('Chisomo Sapala');
    const c = (await call('GET', '/api/courses')).body[0];
    for (const n of ['Abel Testuser', 'Grace Phiri', 'Tiwonge Banda']) {
      const s = await call('POST', '/api/students', { fullName: n, phone: '0999' + n.length });
      await call('POST', `/api/students/${s.body.id}/enrolments`, { courseTypeId: c.id });
    }
    const page = (await call('GET', '/api/students?limit=2&offset=0')).body;
    expect(page.rows).toHaveLength(2);
    expect(page.total).toBe(4);
    expect((await call('GET', '/api/students?f_fullName=phiri')).body.rows.map((r: any) => r.fullName)).toEqual(['Grace Phiri']);
    expect((await call('GET', '/api/students?f_balance=positive')).body.total).toBe(4);
    expect((await call('GET', '/api/students?f_balance=zero')).body.total).toBe(0);
    expect((await call('GET', '/api/students?f_totalFee=395')).body.total).toBe(4);
  });

  it('receipt book and outstanding balances filter by column and sum the filtered rows', async () => {
    const a = await seed('Chisomo Sapala');
    const b = await seed('Abel Testuser');
    await call('POST', '/api/receipts', { method: 'MOBILE', items: [{ enrolmentId: a.enrolmentId, kind: 'PAYMENT', amount: 100000 }] });
    await call('POST', '/api/receipts', { method: 'CASH', items: [{ enrolmentId: b.enrolmentId, kind: 'PAYMENT', amount: 50000 }] });
    const mobile = (await call('GET', '/api/receipts?f_method=MOBILE')).body;
    expect(mobile).toMatchObject({ total: 1, sum: 100000 });
    expect((await call('GET', '/api/receipts?f_studentName=abel')).body.rows[0].studentName).toBe('Abel Testuser');
    const out = (await call('GET', '/api/reports/outstanding?limit=1')).body;
    expect(out.rows).toHaveLength(1);
    expect(out).toMatchObject({ count: 2, total: 295000 + 345000 });
    expect((await call('GET', '/api/reports/outstanding?f_fullName=chisomo')).body).toMatchObject({ count: 1, total: 295000 });
  });

  it('activity log filters by user and action', async () => {
    await seed();
    const all = (await call('GET', '/api/audit?limit=5')).body;
    expect(all.rows.length).toBeLessThanOrEqual(5);
    expect(all.total).toBeGreaterThan(3);
    const students = (await call('GET', '/api/audit?f_what=student')).body;
    expect(students.rows.every((r: any) => r.what.includes('student'))).toBe(true);
    expect((await call('GET', '/api/audit', undefined, clerk)).status).toBe(403);
  });
});
