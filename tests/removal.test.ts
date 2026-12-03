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

async function seed(name = 'Test Student') {
  const c = await call('POST', '/api/courses', { licenceClass: 'B', durationDays: 30, price: 560000 });
  const s = await call('POST', '/api/students', { fullName: name });
  const e = await call('POST', `/api/students/${s.body.id}/enrolments`, { courseTypeId: c.body.id });
  return { courseId: c.body.id as number, studentId: s.body.id as number, enrolmentId: e.body.enrolments[0].id as number };
}

describe('deleting students', () => {
  it('an administrator can delete a student who has no receipts; the reason and a copy go in the activity log', async () => {
    const a = await seed();
    expect((await call('GET', `/api/students/${a.studentId}/removal`)).body).toMatchObject({ canDelete: true, receipts: 0, enrolments: 1 });
    expect((await call('DELETE', `/api/students/${a.studentId}`, { reason: 'x' })).status).toBe(400); // reason too short
    expect((await call('DELETE', `/api/students/${a.studentId}`, { reason: 'Entered twice' })).status).toBe(200);
    expect((await call('GET', `/api/students/${a.studentId}`)).status).toBe(404);
    const log = (await call('GET', '/api/audit?f_what=delete')).body.rows;
    expect(JSON.stringify(log)).toContain('Entered twice');
  });

  it('a student with receipts cannot be deleted, and clerks cannot delete at all', async () => {
    const a = await seed();
    await call('POST', '/api/receipts', { items: [{ enrolmentId: a.enrolmentId, kind: 'PAYMENT', amount: 1000 }] });
    const check = (await call('GET', `/api/students/${a.studentId}/removal`)).body;
    expect(check).toMatchObject({ canDelete: false, receipts: 1 });
    expect(check.reason).toMatch(/cancel their courses/);
    expect((await call('DELETE', `/api/students/${a.studentId}`, { reason: 'Mistake' })).status).toBe(409);
    expect((await call('DELETE', `/api/students/${a.studentId}`, { reason: 'Mistake' }, clerk)).status).toBe(403);
    expect((await call('GET', `/api/students/${a.studentId}`)).status).toBe(200);
  });
});

describe('deleting courses and prices', () => {
  it('a price entry can be deleted, but never the last one', async () => {
    const c = (await call('POST', '/api/courses', { licenceClass: 'A1', durationDays: 5, price: 120000 })).body;
    const only = (await call('GET', `/api/courses/${c.id}/prices`)).body;
    expect((await call('DELETE', `/api/prices/${only[0].id}`)).status).toBe(409);
    await call('POST', `/api/courses/${c.id}/prices`, { amount: 999999, effectiveFrom: '2020-01-01' });
    const typo = (await call('GET', `/api/courses/${c.id}/prices`)).body.find((p: any) => p.amount === 999999);
    expect((await call('DELETE', `/api/prices/${typo.id}`, undefined, clerk)).status).toBe(403);
    const r = await call('DELETE', `/api/prices/${typo.id}`);
    expect(r.status).toBe(200);
    expect(r.body.currentPrice).toBe(120000);
  });

  it('a course can be deleted only while nobody is enrolled on it', async () => {
    const a = await seed();
    expect((await call('DELETE', `/api/courses/${a.courseId}`)).status).toBe(409);
    const unused = (await call('POST', '/api/courses', { licenceClass: 'C1', durationDays: 5, price: 1 })).body;
    expect((await call('DELETE', `/api/courses/${unused.id}`)).status).toBe(200);
    expect((await call('GET', '/api/courses?all=1')).body.map((c: any) => c.id)).not.toContain(unused.id);
  });
});

describe('removing users', () => {
  it('an unused account is deleted; one with recorded work is kept for history, blocked and hidden', async () => {
    const users = (await call('GET', '/api/users')).body;
    const clerkId = users.find((u: any) => u.username === 'clerk').id;
    await call('POST', '/api/users', { username: 'temp', fullName: 'Temp User', password: 'secret3', role: 'CLERK' });
    const tempId = (await call('GET', '/api/users')).body.find((u: any) => u.username === 'temp').id;
    expect((await call('DELETE', `/api/users/${tempId}`)).body).toEqual({ deleted: true });

    await call('POST', '/api/students', { fullName: 'Made By Clerk' }, clerk); // recorded work
    expect((await call('DELETE', `/api/users/${clerkId}`)).body).toEqual({ deleted: false });
    expect((await call('GET', '/api/users')).body.map((u: any) => u.username)).toEqual(['admin']);
    expect((await call('GET', '/api/students', undefined, clerk)).status).toBe(401); // token no longer works
    expect((await call('POST', '/api/auth/login', { username: 'clerk', password: 'secret2' }, '')).status).toBe(401);
    // the username can be used again
    expect((await call('POST', '/api/users', { username: 'clerk', fullName: 'New Clerk', password: 'secret4', role: 'CLERK' })).status).toBe(201);
  });

  it('you cannot remove yourself or the last administrator', async () => {
    const me = (await call('GET', '/api/users')).body.find((u: any) => u.username === 'admin').id;
    expect((await call('DELETE', `/api/users/${me}`)).status).toBe(400);
    await call('POST', '/api/users', { username: 'boss', fullName: 'Second Admin', password: 'secret5', role: 'ADMIN' });
    const boss = (await call('POST', '/api/auth/login', { username: 'boss', password: 'secret5' }, '')).body.token;
    expect((await call('DELETE', `/api/users/${me}`, undefined, boss)).status).toBe(200);
  });
});
