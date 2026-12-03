/**
 * Fictional demo data for the user manual's screenshots (never real customers).
 * Builds a complete ledger through the real API: courses and prices, ~40 students, enrolments,
 * payments and RTD fees over the last few months, late payers, a discount, a void, a fee override,
 * messages and a snoozed reminder.
 */
import { createServer } from '../src/server/app.ts';

export const DEMO_USERS = {
  admin: { username: 'admin', password: 'demo1234', fullName: 'Chikondi Mbewe' },
  clerk: { username: 'peter', password: 'demo1234', fullName: 'Peter Phiri' },
};

const FIRST = ['Tiwonge', 'Mphatso', 'Chisomo', 'Kondwani', 'Thokozani', 'Yamikani', 'Madalitso', 'Limbani', 'Chimwemwe', 'Takondwa', 'Dalitso', 'Tamanda', 'Kettie', 'Blessings', 'Esther', 'Gift', 'Innocent', 'Memory', 'Patience', 'Wezi', 'Lusungu', 'Mercy', 'Joseph', 'Grace'];
const LAST = ['Banda', 'Phiri', 'Mwale', 'Chirwa', 'Nyirenda', 'Kumwenda', 'Gondwe', 'Mvula', 'Zulu', 'Kamanga', 'Mkandawire', 'Chisale', 'Jere', 'Msiska', 'Tembo', 'Lungu'];

const COURSES: [string, number | null, number][] = [
  ['A1', 5, 120000],
  ['A1', 10, 160000],
  ['A1', 15, 200000],
  ['B', 10, 280000],
  ['B', 15, 340000],
  ['B', 20, 420000],
  ['B', 30, 560000],
  ['B', 40, 680000],
  ['C1', 20, 520000],
  ['C1', 30, 650000],
  ['C1', 40, 790000],
  ['ASSESSMENT', null, 60000],
  ['HIGHWAY_CODE', null, 45000],
];

/** Small deterministic random generator so the manual looks the same every time. */
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

const day = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
};

export async function seedDemo(dbPath: string): Promise<void> {
  const srv = createServer({ dbPath });
  const tokens: Record<string, string> = {};
  const call = async (method: string, url: string, body?: unknown, who: 'admin' | 'clerk' = 'admin') => {
    const res = await srv.app.inject({ method: method as any, url, payload: body as any, headers: tokens[who] ? { authorization: `Bearer ${tokens[who]}` } : {} });
    if (res.statusCode >= 400) throw new Error(`${method} ${url} -> ${res.statusCode} ${res.body}`);
    return res.body ? res.json() : undefined;
  };
  const r = rng(20261203);
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)]!;

  tokens.admin = (await call('POST', '/api/setup', DEMO_USERS.admin)).token;
  await call('POST', '/api/users', { ...DEMO_USERS.clerk, role: 'CLERK' });
  tokens.clerk = (await call('POST', '/api/auth/login', { username: DEMO_USERS.clerk.username, password: DEMO_USERS.clerk.password })).token;
  await call('PUT', '/api/settings', { school_name: 'APULE Driving School', school_address: 'Lilongwe, Malawi', school_phone: '0999 000 000', print_style: 'draft', idle_logout_minutes: '30' });

  const courses: { id: number; price: number; name: string }[] = [];
  for (const [cls, days, price] of COURSES) {
    const c = await call('POST', '/api/courses', { licenceClass: cls, durationDays: days, price });
    courses.push({ id: c.id, price, name: c.name });
  }

  const used = new Set<string>();
  for (let i = 0; i < 40; i++) {
    let name = '';
    do name = `${pick(FIRST)} ${pick(LAST)}`;
    while (used.has(name));
    used.add(name);
    const who = i % 3 === 0 ? 'clerk' : 'admin';
    const s = await call(
      'POST',
      '/api/students',
      {
        fullName: name,
        phone: `0${pick(['88', '99', '98', '89'])}${String(Math.floor(r() * 1e7)).padStart(7, '0')}`,
        trn: r() > 0.25 ? `2026${String(Math.floor(r() * 1e10)).padStart(10, '0')}` : undefined,
      },
      who,
    );
    const course = i < 4 ? courses[6]! : pick(courses);
    const late = i % 6 === 3; // these students stopped paying a while ago
    const startedDaysAgo = late ? 60 + Math.floor(r() * 40) : 3 + Math.floor(r() * 100);
    const st = await call('POST', `/api/students/${s.id}/enrolments`, { courseTypeId: course.id, enrolDate: day(startedDaysAgo) }, who);
    const enrolmentId = st.enrolments[0].id;

    // Payment pattern: some paid in full, some partly, some late (nothing for 30+ days)
    const parts = late ? 1 : 1 + Math.floor(r() * 3);
    let paid = 0;
    const target = late ? Math.round(course.price * 0.4 / 1000) * 1000 : r() > 0.4 ? course.price : Math.round((course.price * (0.3 + r() * 0.5)) / 1000) * 1000;
    for (let p = 0; p < parts; p++) {
      const ago = late ? Math.min(startedDaysAgo, 45 + Math.floor(r() * 30)) : Math.max(0, Math.floor(startedDaysAgo * (1 - (p + 1) / (parts + 1))));
      const amount = p === parts - 1 ? target - paid : Math.round(target / parts / 1000) * 1000;
      if (amount <= 0) continue;
      paid += amount;
      const items: any[] = [{ enrolmentId, kind: 'PAYMENT', amount }];
      if (p === 0 && course.name.match(/^(B|C1)/) && r() > 0.4) items.push({ enrolmentId, kind: 'RTD_FEE', amount: 53000 });
      await call('POST', '/api/receipts', { date: day(ago), method: pick(['CASH', 'CASH', 'MOBILE', 'BANK']), items }, p % 2 ? 'clerk' : 'admin');
    }
    if (paid >= course.price && r() > 0.5) await call('PATCH', `/api/enrolments/${enrolmentId}`, { status: 'COMPLETED' });
  }

  // A few things for the notifications, activity log and weekly report
  const list = (await call('GET', '/api/students?limit=40')).rows as { id: number; fullName: string }[];
  const first = await call('GET', `/api/students/${list[2]!.id}`);
  await call('POST', '/api/receipts', { items: [{ enrolmentId: first.enrolments[0].id, kind: 'DISCOUNT', amount: 20000, note: 'Paid early' }] }, 'clerk');
  const oops = await call('POST', '/api/receipts', { items: [{ enrolmentId: first.enrolments[0].id, kind: 'PAYMENT', amount: 5000 }] }, 'clerk');
  await call('POST', `/api/receipts/${oops.receiptNo}/void`, { reason: 'Typed twice' });
  await call('POST', `/api/students/${list[5]!.id}/enrolments`, { courseTypeId: courses[11]!.id, agreedFee: 50000, feeReason: 'Returning student', enrolDate: day(1) }, 'clerk');
  await call('POST', '/api/messages', { body: 'Mr Banda is at the front desk asking about his C1 balance. Can an administrator come?' }, 'clerk');
  const late = (await call('GET', '/api/reminders/late')).late as { studentId: number }[];
  if (late[0]) await call('POST', `/api/reminders/${late[0].studentId}/snooze`, { days: 7, note: 'Phoned, will pay on Friday' }, 'clerk');
  await srv.close();
}
