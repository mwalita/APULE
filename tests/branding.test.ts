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

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

describe('school logo', () => {
  it('is public, can be uploaded by an administrator only, and reset', async () => {
    expect((await call('GET', '/api/branding', undefined, '')).body).toEqual({ schoolName: 'APULE Driving School', logo: null });
    expect((await call('PUT', '/api/branding/logo', { logo: PNG }, clerk)).status).toBe(403);
    expect((await call('PUT', '/api/branding/logo', { logo: PNG })).status).toBe(200);
    expect((await call('GET', '/api/branding', undefined, '')).body.logo).toBe(PNG);
    await call('PUT', '/api/branding/logo', { logo: null });
    expect((await call('GET', '/api/branding', undefined, '')).body.logo).toBeNull();
  });

  it('refuses things that are not pictures', async () => {
    expect((await call('PUT', '/api/branding/logo', { logo: 'data:text/html;base64,PGgxPmhpPC9oMT4=' })).status).toBe(400);
    expect((await call('PUT', '/api/branding/logo', { logo: 'https://example.com/logo.png' })).status).toBe(400);
  });
});

describe('dashboard breakdowns', () => {
  it('splits this month by type and what is owed by licence class', async () => {
    const c = await call('POST', '/api/courses', { licenceClass: 'B', durationDays: 20, price: 400000 });
    const s = await call('POST', '/api/students', { fullName: 'Test Student' });
    const today = new Date();
    const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const e = await call('POST', `/api/students/${s.body.id}/enrolments`, { courseTypeId: c.body.id, enrolDate: iso });
    const enrolmentId = e.body.enrolments[0].id;
    await call('POST', '/api/receipts', { date: iso, items: [{ enrolmentId, kind: 'PAYMENT', amount: 100000 }, { enrolmentId, kind: 'RTD_FEE', amount: 53000 }] });

    const d = (await call('GET', '/api/dashboard')).body;
    expect(Object.fromEntries(d.monthByKind.map((m: any) => [m.kind, m.amount]))).toMatchObject({ PAYMENT: 100000, RTD_FEE: 53000 });
    expect(d.owedByClass).toEqual([{ label: 'B car', amount: 300000, students: 1 }]);
    expect(d.enrolByClass).toEqual([{ label: 'B car', count: 1 }]);
    expect(d.coursesByStatus).toEqual([{ status: 'ACTIVE', count: 1 }]);
  });
});
