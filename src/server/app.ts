import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import cors from '@fastify/cors';
import { Server as IOServer } from 'socket.io';
import { z, ZodError } from 'zod';
import {
  AddPriceBody,
  API_VERSION,
  CreateCourseBody,
  CreateUserBody,
  EnrolBody,
  LoginBody,
  ReceiptBody,
  SetupBody,
  StudentBody,
  StudentSearchQuery,
  UpdateCourseBody,
  UpdateEnrolmentBody,
  UpdateStudentBody,
  UpdateUserBody,
  VoidBody,
} from '../shared/api.ts';
import {
  authenticate,
  bearer,
  clearLoginFailures,
  hashPassword,
  jwtSecret,
  loginThrottled,
  recordLoginFailure,
  requireRole,
  signToken,
  userToDTO,
  verifyPassword,
} from './auth.ts';
import { audit, getSetting, openDb, setSetting, tx, type DB } from './db/db.ts';
import { listBackups, runBackup } from './backup.ts';
import { WeeklyQuery, weeklyReport } from './services/weekly.ts';
import { listReceipts, ReceiptListQuery, reportsOverview, studentStatement, voidReceipt } from './services/receipting.ts';
import { dashboard } from './services/dashboard.ts';
import {
  addNotification,
  findLatePayers,
  listNotifications,
  MarkReadBody,
  MessageBody,
  markRead,
  sendMessage,
  SnoozeBody,
  snoozeReminder,
} from './services/notifications.ts';
import { enrolmentsReport, EXPORTS, exportXlsx, outstandingPaged, RangeQuery, takings } from './services/reports.ts';
import { paged } from './services/table.ts';
import { BulkDemandBody, getDemandNotice, issueDemandNotice, issueDemandNotices, listDemandNotices } from './services/demand.ts';
import { deleteCourse, deletePrice, deleteStudent, removeUser, studentRemovalCheck } from './services/removal.ts';
import { addPrice, ensureCourse, getCourse, listCourses, priceHistory } from './services/courses.ts';
import {
  createStudent,
  enrol,
  getReceipt,
  getStudent,
  HttpError,
  issueReceipt,
  searchStudents,
  updateEnrolment,
  updateStudent,
  voidTransaction,
} from './services/ledger.ts';

const DeleteStudentBody = z.object({ reason: z.string().trim().min(3, 'Please give a reason (at least 3 characters)').max(500) });

export interface ServerOptions {
  dbPath: string;
  /** Folder for automatic and manual backups (Primary only). */
  backupDir?: string;
  version?: string;
  logger?: boolean;
}

export interface ApuleServer {
  app: FastifyInstance;
  io: IOServer;
  db: DB;
  listen(port: number, host?: string): Promise<string>;
  close(): Promise<void>;
}

/** Live-update event sent to every connected computer after a change. */
export type ChangeEvent = { entity: 'student' | 'course' | 'user' | 'settings' | 'notifications' | 'presence'; id?: number };

const parse = <T extends z.ZodTypeAny>(schema: T, data: unknown): z.infer<T> => schema.parse(data);
const idParam = (req: FastifyRequest) => z.coerce.number().int().positive().parse((req.params as any).id);

/** RFC1918 / loopback / link-local only: the API is for the office network, not the internet. */
export function isPrivateAddress(ip: string): boolean {
  const v4 = ip.replace(/^::ffff:/, '');
  return (
    v4 === '::1' ||
    /^127\./.test(v4) ||
    /^10\./.test(v4) ||
    /^192\.168\./.test(v4) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(v4) ||
    /^169\.254\./.test(v4) ||
    /^f[cd][0-9a-f]{2}:/i.test(ip) ||
    /^fe80:/i.test(ip)
  );
}

export function createServer(opts: ServerOptions): ApuleServer {
  const db = openDb(opts.dbPath);
  const secret = jwtSecret(db);
  const app = Fastify({ logger: opts.logger ?? false, bodyLimit: 1_000_000 });
  const io = new IOServer(app.server, { cors: { origin: true } });

  const notify = (e: ChangeEvent) => io.emit('changed', e);
  const backupDir = () => getSetting(db, 'backup_dir') || opts.backupDir;

  app.register(cors, { origin: true });

  app.addHook('onRequest', async (req, reply) => {
    if (!isPrivateAddress(req.ip)) return reply.code(403).send({ error: 'Only computers on the local network may connect' });
    req.user = authenticate(db, secret, bearer(req)) ?? undefined;
  });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof ZodError) {
      return reply.code(400).send({ error: err.issues.map((i) => `${i.path.join('.') || 'value'}: ${i.message}`).join('; ') });
    }
    if (err instanceof HttpError) return reply.code(err.status).send({ error: err.message });
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status < 500) return reply.code(status).send({ error: (err as Error).message });
    app.log.error(err);
    return reply.code(500).send({ error: 'Internal error' });
  });

  io.use((socket, next) => {
    const user = authenticate(db, secret, socket.handshake.auth?.token as string | undefined);
    if (!user) return next(new Error('unauthorised'));
    socket.data.user = user;
    socket.data.computer = String(socket.handshake.auth?.computer ?? '').slice(0, 64) || null;
    next();
  });

  // Who is connected right now (one entry per open APULE window), shown in the status bar.
  const online = new Map<string, { userId: number; name: string; role: string; computer: string | null; ip: string; since: string }>();
  io.on('connection', (socket) => {
    const u = socket.data.user as { id: number; fullName: string; role: string };
    online.set(socket.id, {
      userId: u.id,
      name: u.fullName,
      role: u.role,
      computer: socket.data.computer as string | null,
      ip: socket.handshake.address.replace(/^::ffff:/, ''),
      since: new Date().toISOString(),
    });
    notify({ entity: 'presence' });
    socket.on('disconnect', () => {
      online.delete(socket.id);
      notify({ entity: 'presence' });
    });
  });
  const computerOf = (req: { headers: Record<string, unknown> }) => String(req.headers['x-apule-computer'] ?? '').slice(0, 64) || null;

  const anyUser = { preHandler: requireRole() };
  const admin = { preHandler: requireRole('ADMIN') };

  // ------------------------------------------------------------ public
  const userCount = () => (db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n;

  app.get('/api/health', async () => ({
    ok: true,
    app: 'apule',
    apiVersion: API_VERSION,
    version: opts.version ?? 'dev',
    needsSetup: userCount() === 0,
  }));

  /** School name and uploaded logo: public, so the login screen can show them. */
  app.get('/api/branding', async () => ({
    schoolName: getSetting(db, 'school_name') || 'APULE Driving School',
    logo: getSetting(db, 'school_logo') || null,
  }));

  app.post('/api/setup', async (req, reply) => {
    if (!/^(127.|::1$|::ffff:127.)/.test(req.ip)) {
      throw new HttpError(403, 'First-time setup must be done on the APULE Server computer');
    }
    if (userCount() > 0) throw new HttpError(409, 'Setup has already been completed');
    const body = parse(SetupBody, req.body);
    const id = tx(db, () => {
      if (userCount() > 0) throw new HttpError(409, 'Setup has already been completed');
      const r = db
        .prepare("INSERT INTO users(username, full_name, password_hash, role) VALUES (?, ?, ?, 'ADMIN')")
        .run(body.username, body.fullName, hashPassword(body.password));
      return Number(r.lastInsertRowid);
    });
    audit(db, id, 'create', 'user', id, undefined, { username: body.username, role: 'ADMIN' });
    const user = { id, username: body.username, fullName: body.fullName, role: 'ADMIN' as const };
    return reply.code(201).send({ token: signToken(secret, user), user: { ...user, active: true } });
  });

  app.post('/api/auth/login', async (req, reply) => {
    const body = parse(LoginBody, req.body);
    const key = `${body.username.toLowerCase()}|${req.ip}`;
    if (loginThrottled(key)) return reply.code(429).send({ error: 'Too many failed attempts. Try again in 10 minutes.' });
    const row = db.prepare('SELECT * FROM users WHERE username = ?').get(body.username) as any;
    if (!row || !row.active || !verifyPassword(body.password, row.password_hash)) {
      recordLoginFailure(key);
      return reply.code(401).send({ error: 'Wrong username or password' });
    }
    clearLoginFailures(key);
    const user = userToDTO(row);
    return { token: signToken(secret, user), user };
  });

  app.get('/api/auth/me', anyUser, async (req) => ({ user: req.user }));

  /** My profile: anyone can change their own display name and password (the current password is required). */
  app.patch('/api/auth/me', anyUser, async (req) => {
    const body = z
      .object({
        fullName: z.string().trim().min(1).max(100).optional(),
        currentPassword: z.string().optional(),
        newPassword: z.string().min(6).max(200).optional(),
      })
      .parse(req.body);
    const me = req.user!;
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(me.id) as any;
    if (body.newPassword) {
      if (!body.currentPassword || !verifyPassword(body.currentPassword, row.password_hash)) {
        throw new HttpError(400, 'Your current password is not correct');
      }
    }
    db.prepare('UPDATE users SET full_name = ?, password_hash = ? WHERE id = ?').run(
      body.fullName ?? row.full_name,
      body.newPassword ? hashPassword(body.newPassword) : row.password_hash,
      me.id,
    );
    audit(db, me.id, 'update', 'profile', me.id, { fullName: row.full_name }, { fullName: body.fullName, passwordChanged: !!body.newPassword });
    notify({ entity: 'user', id: me.id });
    return { user: userToDTO(db.prepare('SELECT * FROM users WHERE id = ?').get(me.id) as any) };
  });

  // ------------------------------------------------------------ users (admin)
  app.get('/api/users', admin, async () =>
    (db.prepare('SELECT * FROM users WHERE removed_at IS NULL ORDER BY username').all() as any[]).map(userToDTO),
  );

  app.post('/api/users', admin, async (req, reply) => {
    const body = parse(CreateUserBody, req.body);
    if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(body.username)) {
      throw new HttpError(409, 'That username is already taken');
    }
    const r = db
      .prepare('INSERT INTO users(username, full_name, password_hash, role) VALUES (?, ?, ?, ?)')
      .run(body.username, body.fullName, hashPassword(body.password), body.role);
    const id = Number(r.lastInsertRowid);
    audit(db, req.user!.id, 'create', 'user', id, undefined, { username: body.username, role: body.role });
    notify({ entity: 'user', id });
    return reply.code(201).send({ id });
  });

  app.patch('/api/users/:id', admin, async (req) => {
    const id = idParam(req);
    const body = parse(UpdateUserBody, req.body);
    tx(db, () => {
      const before = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as any;
      if (!before) throw new HttpError(404, 'User not found');
      const demoting = (body.role && body.role !== 'ADMIN') || body.active === false;
      if (demoting && before.role === 'ADMIN') {
        const admins = (db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'ADMIN' AND active = 1").get() as any).n;
        if (admins <= 1) throw new HttpError(400, 'There must always be at least one active administrator');
      }
      db.prepare('UPDATE users SET full_name = ?, role = ?, active = ?, password_hash = ? WHERE id = ?').run(
        body.fullName ?? before.full_name,
        body.role ?? before.role,
        body.active === undefined ? before.active : body.active ? 1 : 0,
        body.password ? hashPassword(body.password) : before.password_hash,
        id,
      );
      const { password, ...logged } = body;
      audit(db, req.user!.id, 'update', 'user', id, userToDTO(before), { ...logged, passwordChanged: !!password });
    });
    notify({ entity: 'user', id });
    return { ok: true };
  });

  app.delete('/api/users/:id', admin, async (req) => {
    const id = idParam(req);
    const r = removeUser(db, req.user!, id);
    notify({ entity: 'user', id });
    return r;
  });

  // ------------------------------------------------------------ courses & prices
  app.get('/api/courses', anyUser, async (req) => listCourses(db, (req.query as any)?.all === '1'));

  app.post('/api/courses', admin, async (req, reply) => {
    const body = parse(CreateCourseBody, req.body);
    const id = tx(db, () => {
      const id = ensureCourse(db, body.licenceClass, body.durationDays ?? null, body.name);
      addPrice(db, id, body.price, new Date().toISOString().slice(0, 10), null, req.user!.id);
      audit(db, req.user!.id, 'create', 'course', id, undefined, body);
      return id;
    });
    notify({ entity: 'course', id });
    return reply.code(201).send(getCourse(db, id));
  });

  app.patch('/api/courses/:id', admin, async (req) => {
    const id = idParam(req);
    const body = parse(UpdateCourseBody, req.body);
    const before = getCourse(db, id);
    if (!before) throw new HttpError(404, 'Course not found');
    db.prepare('UPDATE course_types SET name = ?, active = ? WHERE id = ?').run(
      body.name ?? before.name,
      body.active === undefined ? (before.active ? 1 : 0) : body.active ? 1 : 0,
      id,
    );
    audit(db, req.user!.id, 'update', 'course', id, before, body);
    notify({ entity: 'course', id });
    return getCourse(db, id);
  });

  app.get('/api/courses/:id/prices', anyUser, async (req) => priceHistory(db, idParam(req)));

  app.post('/api/courses/:id/prices', admin, async (req, reply) => {
    const id = idParam(req);
    const body = parse(AddPriceBody, req.body);
    if (!getCourse(db, id)) throw new HttpError(404, 'Course not found');
    const priceId = addPrice(db, id, body.amount, body.effectiveFrom, body.label ?? null, req.user!.id);
    audit(db, req.user!.id, 'create', 'price', priceId, undefined, { courseTypeId: id, ...body });
    const course = getCourse(db, id)!;
    addNotification(db, {
      kind: 'ALERT',
      title: 'Price changed',
      body: `${course.name}: MK ${body.amount.toLocaleString('en-US')} from ${body.effectiveFrom} (set by ${req.user!.fullName})`,
      link: '/prices',
      fromUserId: req.user!.id,
    });
    notify({ entity: 'course', id });
    notify({ entity: 'notifications' });
    return reply.code(201).send(getCourse(db, id));
  });

  app.delete('/api/courses/:id', admin, async (req) => {
    const id = idParam(req);
    deleteCourse(db, req.user!, id);
    notify({ entity: 'course', id });
    return { ok: true };
  });

  app.delete('/api/prices/:id', admin, async (req) => {
    const { courseTypeId } = deletePrice(db, req.user!, idParam(req));
    notify({ entity: 'course', id: courseTypeId });
    return getCourse(db, courseTypeId);
  });

  // ------------------------------------------------------------ students
  app.get('/api/students', anyUser, async (req) => {
    const q = parse(StudentSearchQuery, req.query);
    return searchStudents(db, q.q, q.withBalance, req.query as Record<string, unknown>);
  });

  app.post('/api/students', anyUser, async (req, reply) => {
    const id = createStudent(db, req.user!, parse(StudentBody, req.body));
    notify({ entity: 'student', id });
    return reply.code(201).send(getStudent(db, id));
  });

  app.get('/api/students/:id', anyUser, async (req) => getStudent(db, idParam(req)));

  app.patch('/api/students/:id', anyUser, async (req) => {
    const id = idParam(req);
    updateStudent(db, req.user!, id, parse(UpdateStudentBody, req.body));
    notify({ entity: 'student', id });
    return getStudent(db, id);
  });

  /** Can this student be deleted? (No receipts in the receipt book.) */
  app.get('/api/students/:id/removal', admin, async (req) => studentRemovalCheck(db, idParam(req)));

  app.delete('/api/students/:id', admin, async (req) => {
    const id = idParam(req);
    const { reason } = parse(DeleteStudentBody, req.body ?? {});
    if (!studentRemovalCheck(db, id).canDelete) deleteStudent(db, req.user!, id, reason); // throws the explanation
    // safety copy first, on the server computer
    const dir = backupDir();
    if (dir) {
      await runBackup(db, dir);
      setSetting(db, 'last_backup_at', String(Date.now()));
    }
    deleteStudent(db, req.user!, id, reason);
    notify({ entity: 'student', id });
    return { ok: true };
  });

  // ------------------------------------------------------------ demand notices (late payments)
  app.post('/api/students/:id/demand-notices', anyUser, async (req, reply) => {
    const n = issueDemandNotice(db, req.user!, idParam(req));
    notify({ entity: 'student', id: n.student.id });
    return reply.code(201).send(n);
  });
  app.get('/api/students/:id/demand-notices', anyUser, async (req) => listDemandNotices(db, req.query as Record<string, unknown>, idParam(req)));
  app.post('/api/demand-notices', anyUser, async (req, reply) => {
    const r = issueDemandNotices(db, req.user!, parse(BulkDemandBody, req.body).studentIds);
    notify({ entity: 'student' });
    return reply.code(201).send(r);
  });
  app.get('/api/demand-notices', anyUser, async (req) => listDemandNotices(db, req.query as Record<string, unknown>));
  app.get('/api/demand-notices/:id', anyUser, async (req) => getDemandNotice(db, idParam(req)));

  app.post('/api/students/:id/enrolments', anyUser, async (req, reply) => {
    const id = idParam(req);
    enrol(db, req.user!, id, parse(EnrolBody, req.body));
    notify({ entity: 'student', id });
    notify({ entity: 'notifications' });
    return reply.code(201).send(getStudent(db, id));
  });

  app.patch('/api/enrolments/:id', anyUser, async (req) => {
    const studentId = updateEnrolment(db, req.user!, idParam(req), parse(UpdateEnrolmentBody, req.body));
    notify({ entity: 'student', id: studentId });
    notify({ entity: 'notifications' });
    return getStudent(db, studentId);
  });

  // ------------------------------------------------------------ money
  app.post('/api/receipts', anyUser, async (req, reply) => {
    const receiptNo = issueReceipt(db, req.user!, parse(ReceiptBody, req.body));
    const receipt = getReceipt(db, receiptNo);
    notify({ entity: 'student', id: receipt.student.id });
    notify({ entity: 'notifications' });
    return reply.code(201).send(receipt);
  });

  app.get('/api/receipts/:id', anyUser, async (req) => getReceipt(db, idParam(req)));

  // ------------------------------------------------------------ receipting: receipt book & statements
  app.get('/api/receipts', anyUser, async (req) => listReceipts(db, parse(ReceiptListQuery, req.query), req.query as Record<string, unknown>));

  app.post('/api/receipts/:id/void', admin, async (req) => {
    const receiptNo = idParam(req);
    const studentId = voidReceipt(db, req.user!, receiptNo, parse(VoidBody, req.body).reason);
    notify({ entity: 'student', id: studentId });
    notify({ entity: 'notifications' });
    return getReceipt(db, receiptNo);
  });

  app.get('/api/students/:id/statement', anyUser, async (req) => {
    const enrolmentId = z.coerce.number().int().positive().optional().parse((req.query as any)?.enrolmentId || undefined);
    return studentStatement(db, idParam(req), req.user!.fullName, enrolmentId);
  });

  app.get('/api/reports/overview', anyUser, async () => reportsOverview(db));
  app.get('/api/dashboard', anyUser, async () => dashboard(db));

  app.post('/api/transactions/:id/void', admin, async (req) => {
    const studentId = voidTransaction(db, req.user!, idParam(req), parse(VoidBody, req.body).reason);
    notify({ entity: 'student', id: studentId });
    notify({ entity: 'notifications' });
    return getStudent(db, studentId);
  });

  // ------------------------------------------------------------ notifications, messages, reminders, status
  app.get('/api/notifications', anyUser, async (req) => {
    const limit = z.coerce.number().int().min(1).max(200).default(50).parse((req.query as any)?.limit);
    return listNotifications(db, req.user!, limit);
  });
  app.post('/api/notifications/read', anyUser, async (req) => {
    markRead(db, req.user!, parse(MarkReadBody, req.body));
    notify({ entity: 'notifications' });
    return { ok: true };
  });
  app.post('/api/messages', anyUser, async (req, reply) => {
    const msg = sendMessage(db, req.user!, parse(MessageBody, req.body), computerOf(req));
    io.emit('chat-message', msg);
    notify({ entity: 'notifications' });
    return reply.code(201).send(msg);
  });
  /** Names of active staff, so anyone can address a message. */
  app.get('/api/users/directory', anyUser, async () =>
    db.prepare('SELECT id, full_name AS fullName, role FROM users WHERE active = 1 ORDER BY full_name').all(),
  );
  app.get('/api/reminders/late', anyUser, async (req) => {
    const q = z.object({ includeSnoozed: z.coerce.boolean().default(false) }).parse(req.query);
    return findLatePayers(db, { includeSnoozed: q.includeSnoozed });
  });
  app.post('/api/reminders/:id/snooze', anyUser, async (req) => {
    snoozeReminder(db, req.user!, idParam(req), parse(SnoozeBody, req.body));
    notify({ entity: 'notifications' });
    return { ok: true };
  });
  /** Everything the status bar at the bottom of the window shows. */
  app.get('/api/status', anyUser, async (req) => {
    const day = new Date().toISOString().slice(0, 10);
    const today = db
      .prepare(
        `SELECT COALESCE(SUM(CASE WHEN kind IN ('PAYMENT','RTD_FEE') THEN amount WHEN kind = 'REFUND' THEN -amount END), 0) AS cashIn,
                COUNT(DISTINCT receipt_no) AS receipts
         FROM transactions WHERE voided = 0 AND legacy = 0 AND txn_date = ?`,
      )
      .get(day) as { cashIn: number; receipts: number };
    const owing = db
      .prepare(
        `SELECT COUNT(*) AS count, COALESCE(SUM(bal), 0) AS total FROM (
           SELECT SUM(balance) AS bal FROM enrolment_balances WHERE status <> 'CANCELLED' GROUP BY student_id HAVING SUM(balance) > 0)`,
      )
      .get() as { count: number; total: number };
    const late = findLatePayers(db);
    const unread = listNotifications(db, req.user!, 1).unread;
    const lastBackupAt = Number(getSetting(db, 'last_backup_at') ?? 0) || null;
    return {
      serverTime: new Date().toISOString(),
      version: opts.version ?? 'dev',
      today,
      owing,
      late: { count: late.late.length, total: late.total, days: late.days },
      unread,
      lastBackupAt,
      backupStale: !lastBackupAt || Date.now() - lastBackupAt > 2 * 86_400_000,
      online: [...online.values()],
    };
  });

  // ------------------------------------------------------------ reports & export
  app.get('/api/reports/takings', anyUser, async (req) => {
    const q = parse(RangeQuery, req.query);
    return takings(db, q.from, q.to, q.groupBy);
  });
  app.get('/api/reports/outstanding', anyUser, async (req) => outstandingPaged(db, req.query as Record<string, unknown>));
  app.get('/api/reports/weekly', anyUser, async (req) => weeklyReport(db, parse(WeeklyQuery, req.query).from, req.user!.fullName));
  app.get('/api/reports/enrolments', anyUser, async (req) => {
    const q = parse(RangeQuery, req.query);
    return enrolmentsReport(db, q.from, q.to);
  });
  app.get('/api/export/:kind', anyUser, async (req, reply) => {
    const kind = z.enum(EXPORTS).parse((req.params as any).kind);
    const buf = await exportXlsx(db, kind, req.query);
    const name = `apule-${kind}-${new Date().toISOString().slice(0, 10)}.xlsx`;
    return reply
      .header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('content-disposition', `attachment; filename="${name}"`)
      .send(buf);
  });

  // ------------------------------------------------------------ settings & backups
  const SETTING_KEYS = [
    'school_name',
    'school_address',
    'school_phone',
    'late_after_days',
    'idle_logout_minutes', // automatic log-out after inactivity (0 = never)
    'print_style', // 'draft' (dot-matrix, ink saving) or 'standard'
    'receipt_paper', // default paper size for receipts: A4 (default), A5, Letter or 80mm roll
    'legal_receipt',
    'legal_statement',
    'legal_report',
    'legal_demand',
    'demand_days', // days given to pay on a demand notice (default 7)
  ] as const;
  const LONG_SETTINGS = new Set<string>(['legal_receipt', 'legal_statement', 'legal_report', 'legal_demand']);
  app.get('/api/settings', anyUser, async () =>
    Object.fromEntries(SETTING_KEYS.map((k) => [k, getSetting(db, k) ?? ''])),
  );
  app.put('/api/settings', admin, async (req) => {
    const body = z.object(Object.fromEntries(SETTING_KEYS.map((k) => [k, z.string().trim().max(LONG_SETTINGS.has(k) ? 3000 : 200).optional()]))).parse(req.body);
    tx(db, () => {
      for (const [k, v] of Object.entries(body)) if (v !== undefined) setSetting(db, k, v);
      audit(db, req.user!.id, 'update', 'settings', null, undefined, body);
    });
    notify({ entity: 'settings' });
    return { ok: true };
  });

  const LogoBody = z.object({
    logo: z
      .string()
      .max(900_000, 'The picture is too large. Use one under 600 KB.')
      .regex(/^data:image\/(png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/, 'Choose a PNG, JPG, WEBP or SVG picture')
      .nullable(),
  });
  app.put('/api/branding/logo', { ...admin, bodyLimit: 1_200_000 }, async (req) => {
    const { logo } = parse(LogoBody, req.body);
    tx(db, () => {
      setSetting(db, 'school_logo', logo ?? '');
      audit(db, req.user!.id, 'update', 'settings', null, undefined, {
        school_logo: logo ? `uploaded (${Math.round((logo.length * 3) / 4 / 1024)} KB)` : 'reset to the APULE logo',
      });
    });
    notify({ entity: 'settings' });
    return { ok: true };
  });

  app.get('/api/backups', admin, async () => {
    const dir = backupDir();
    return { dir: dir ?? null, lastBackupAt: Number(getSetting(db, 'last_backup_at') ?? 0) || null, backups: dir ? listBackups(dir) : [] };
  });
  app.post('/api/backups', admin, async (req) => {
    const dir = backupDir();
    if (!dir) throw new HttpError(400, 'Backups are only available on the APULE Server computer');
    const b = await runBackup(db, dir);
    setSetting(db, 'last_backup_at', String(Date.now()));
    audit(db, req.user!.id, 'create', 'backup', null, undefined, { file: b.file });
    return b;
  });

  // ------------------------------------------------------------ audit
  /** Activity log: newest first, with column filters and paging. */
  app.get('/api/audit', admin, async (req) =>
    paged(
      db,
      `SELECT a.id AS id, a.at AS at, a.action AS action, a.entity AS entity, a.entity_id AS entityId,
              a.action || ' ' || a.entity || COALESCE(' ' || a.entity_id, '') AS what,
              a.before_json AS beforeJson, a.after_json AS afterJson, COALESCE(u.full_name, 'System') AS userName
       FROM audit_log a LEFT JOIN users u ON u.id = a.user_id`,
      [],
      req.query as Record<string, unknown>,
      { at: 'date', userName: 'text', what: 'text', afterJson: 'text', entity: 'enum' },
      'id DESC',
    ),
  );

  return {
    app,
    io,
    db,
    async listen(port, host = '0.0.0.0') {
      return app.listen({ port, host });
    },
    async close() {
      io.disconnectSockets(true);
      await app.close();
      db.close();
    },
  };
}
