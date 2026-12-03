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

async function seed() {
  const c = await call('POST', '/api/courses', { licenceClass: 'C1', durationDays: 40, price: 395000 });
  const s = await call('POST', '/api/students', { fullName: 'Chisomo Sapala', phone: '0888000111' });
  const e = await call('POST', `/api/students/${s.body.id}/enrolments`, { courseTypeId: c.body.id });
  return { courseId: c.body.id as number, studentId: s.body.id as number, enrolmentId: e.body.enrolments[0].id as number };
}

describe('messages', () => {
  it('a message to everyone reaches others as unread, but not the sender', async () => {
    const r = await call('POST', '/api/messages', { body: 'Please bring the receipt book to the front desk' }, clerk);
    expect(r.status).toBe(201);
    const forAdmin = (await call('GET', '/api/notifications')).body;
    expect(forAdmin.unread).toBe(1);
    expect(forAdmin.items[0]).toMatchObject({ kind: 'MESSAGE', from: 'Clerk One', read: false, body: 'Please bring the receipt book to the front desk' });
    const forClerk = (await call('GET', '/api/notifications', undefined, clerk)).body;
    expect(forClerk.unread).toBe(0);
    expect(forClerk.items[0]).toMatchObject({ mine: true });
  });

  it('a private message is only seen by sender and recipient', async () => {
    await call('POST', '/api/users', { username: 'clerk2', fullName: 'Clerk Two', password: 'secret3', role: 'CLERK' });
    const clerk2 = (await call('POST', '/api/auth/login', { username: 'clerk2', password: 'secret3' }, '')).body.token;
    const dir = (await call('GET', '/api/users/directory', undefined, clerk)).body as { id: number; fullName: string }[];
    const adminId = dir.find((u) => u.fullName === 'Admin')!.id;
    await call('POST', '/api/messages', { body: 'Can you approve a discount?', toUserId: adminId }, clerk);
    expect((await call('GET', '/api/notifications')).body.unread).toBe(1);
    expect((await call('GET', '/api/notifications', undefined, clerk2)).body.items).toHaveLength(0);
  });

  it('mark read', async () => {
    await call('POST', '/api/messages', { body: 'one' }, clerk);
    await call('POST', '/api/messages', { body: 'two' }, clerk);
    const list = (await call('GET', '/api/notifications')).body;
    await call('POST', '/api/notifications/read', { ids: [list.items[0].id] });
    expect((await call('GET', '/api/notifications')).body.unread).toBe(1);
    await call('POST', '/api/notifications/read', { all: true });
    expect((await call('GET', '/api/notifications')).body.unread).toBe(0);
  });

  it('rejects empty messages and unknown recipients', async () => {
    expect((await call('POST', '/api/messages', { body: '  ' }, clerk)).status).toBe(400);
    expect((await call('POST', '/api/messages', { body: 'hi', toUserId: 999 }, clerk)).status).toBe(400);
  });
});

describe('alerts', () => {
  it('administrators are alerted when a clerk changes a fee; clerks do not see admin alerts', async () => {
    const { courseId, studentId } = await seed();
    await call('POST', `/api/students/${studentId}/enrolments`, { courseTypeId: courseId, agreedFee: 300000, feeReason: 'Promotion' }, clerk);
    const a = (await call('GET', '/api/notifications')).body;
    expect(a.items[0]).toMatchObject({ kind: 'ALERT', title: 'Fee different from the price list', link: `/students/${studentId}`, read: false });
    expect(a.items[0].body).toMatch(/MK 300,000 \(list MK 395,000\).*Promotion/);
    expect((await call('GET', '/api/notifications', undefined, clerk)).body.items.filter((n: any) => n.kind === 'ALERT')).toHaveLength(0);
  });

  it('voids and price changes create alerts; price changes reach everyone', async () => {
    const { courseId, studentId, enrolmentId } = await seed();
    await call('POST', '/api/receipts', { items: [{ enrolmentId, kind: 'PAYMENT', amount: 1000 }] }, clerk);
    const txn = (await call('GET', `/api/students/${studentId}`)).body.enrolments[0].transactions[0].id;
    await call('POST', `/api/transactions/${txn}/void`, { reason: 'typed twice' });
    await call('POST', `/api/courses/${courseId}/prices`, { amount: 420000, effectiveFrom: '2027-01-01' });
    const clerkView = (await call('GET', '/api/notifications', undefined, clerk)).body.items.map((n: any) => n.title);
    expect(clerkView).toContain('Price changed');
    expect(clerkView).not.toContain('Entry voided'); // admin-only
    // the admin did both, so neither is unread for the admin
    expect((await call('GET', '/api/notifications')).body.unread).toBe(0);
  });
});

describe('late payment reminders', () => {
  it('lists students owing money with no payment for 30+ days, and snoozing hides them', async () => {
    const { studentId, enrolmentId } = await seed();
    srv.db.prepare("UPDATE enrolments SET enrol_date = date('now', '-45 days') WHERE id = ?").run(enrolmentId);
    let r = (await call('GET', '/api/reminders/late', undefined, clerk)).body;
    expect(r.late).toHaveLength(1);
    expect(r.late[0]).toMatchObject({ studentName: 'Chisomo Sapala', balance: 395000, daysSince: 45 });

    expect((await call('POST', `/api/reminders/${studentId}/snooze`, { days: 7, note: 'Phoned, will pay Friday' }, clerk)).status).toBe(200);
    r = (await call('GET', '/api/reminders/late', undefined, clerk)).body;
    expect(r.late).toHaveLength(0);
    r = (await call('GET', '/api/reminders/late?includeSnoozed=true', undefined, clerk)).body;
    expect(r.late[0]).toMatchObject({ reminderNote: 'Phoned, will pay Friday' });
  });

  it('a recent payment clears the reminder', async () => {
    const { enrolmentId } = await seed();
    srv.db.prepare("UPDATE enrolments SET enrol_date = date('now', '-45 days') WHERE id = ?").run(enrolmentId);
    await call('POST', '/api/receipts', { items: [{ enrolmentId, kind: 'PAYMENT', amount: 1000 }] });
    expect((await call('GET', '/api/reminders/late')).body.late).toHaveLength(0);
  });

  it('the threshold is a setting', async () => {
    const { enrolmentId } = await seed();
    srv.db.prepare("UPDATE enrolments SET enrol_date = date('now', '-20 days') WHERE id = ?").run(enrolmentId);
    expect((await call('GET', '/api/reminders/late')).body.late).toHaveLength(0);
    await call('PUT', '/api/settings', { late_after_days: '14' });
    expect((await call('GET', '/api/reminders/late')).body).toMatchObject({ days: 14, late: [expect.anything()] });
  });
});

describe('status bar', () => {
  it('reports today, owing, late, unread and backup state', async () => {
    const { enrolmentId } = await seed();
    await call('POST', '/api/receipts', { items: [{ enrolmentId, kind: 'PAYMENT', amount: 95000 }, { enrolmentId, kind: 'RTD_FEE', amount: 50000 }] });
    await call('POST', '/api/messages', { body: 'hello' }, clerk);
    const s = (await call('GET', '/api/status')).body;
    expect(s.today).toEqual({ cashIn: 145000, receipts: 1 });
    expect(s.owing).toEqual({ count: 1, total: 300000 });
    expect(s.late).toMatchObject({ count: 0, days: 30 });
    expect(s.unread).toBe(1);
    expect(s.backupStale).toBe(true);
    expect(s.online).toEqual([]);
  });
});

describe('my profile', () => {
  it('changes my own name and password; the current password is required', async () => {
    expect((await call('PATCH', '/api/auth/me', { fullName: 'Clerk Renamed' }, clerk)).body.user.fullName).toBe('Clerk Renamed');
    expect((await call('PATCH', '/api/auth/me', { newPassword: 'newsecret' }, clerk)).status).toBe(400);
    expect((await call('PATCH', '/api/auth/me', { currentPassword: 'wrong', newPassword: 'newsecret' }, clerk)).status).toBe(400);
    expect((await call('PATCH', '/api/auth/me', { currentPassword: 'secret2', newPassword: 'newsecret' }, clerk)).status).toBe(200);
    expect((await call('POST', '/api/auth/login', { username: 'clerk', password: 'newsecret' }, '')).status).toBe(200);
  });

  it('long legal texts can be saved by an administrator only', async () => {
    const text = 'Terms. '.repeat(200);
    expect((await call('PUT', '/api/settings', { legal_receipt: text }, clerk)).status).toBe(403);
    expect((await call('PUT', '/api/settings', { legal_receipt: text, print_style: 'draft', idle_logout_minutes: '15' })).status).toBe(200);
    expect((await call('GET', '/api/settings', undefined, clerk)).body).toMatchObject({ legal_receipt: text.trim(), print_style: 'draft', idle_logout_minutes: '15' });
  });
});
