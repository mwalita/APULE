import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Role, UserDTO } from '../shared/api.ts';
import { getSetting, setSetting, type DB } from './db/db.ts';

export interface AuthUser {
  id: number;
  username: string;
  fullName: string;
  role: Role;
}

declare module 'fastify' {
  interface FastifyRequest {
    user?: AuthUser;
  }
}

const TOKEN_TTL = '12h';

export function hashPassword(pw: string): string {
  return bcrypt.hashSync(pw, 10);
}

export function verifyPassword(pw: string, hash: string): boolean {
  return bcrypt.compareSync(pw, hash);
}

/** Per-installation signing secret, created on first start and stored in the database. */
export function jwtSecret(db: DB): string {
  let s = getSetting(db, 'jwt_secret');
  if (!s) {
    s = randomBytes(48).toString('hex');
    setSetting(db, 'jwt_secret', s);
  }
  return s;
}

export function signToken(secret: string, user: AuthUser): string {
  return jwt.sign({ sub: user.id, role: user.role }, secret, { expiresIn: TOKEN_TTL });
}

interface UserRow {
  id: number;
  username: string;
  full_name: string;
  role: Role;
  active: number;
  password_hash: string;
}

export function userToDTO(r: UserRow): UserDTO {
  return { id: r.id, username: r.username, fullName: r.full_name, role: r.role, active: !!r.active };
}

/** Verify a bearer token and load the (still active) user. */
export function authenticate(db: DB, secret: string, token: string | undefined): AuthUser | null {
  if (!token) return null;
  try {
    const payload = jwt.verify(token, secret) as unknown as { sub: number };
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.sub) as UserRow | undefined;
    if (!row || !row.active) return null;
    return { id: row.id, username: row.username, fullName: row.full_name, role: row.role };
  } catch {
    return null;
  }
}

export function bearer(req: FastifyRequest): string | undefined {
  const h = req.headers.authorization;
  return h?.startsWith('Bearer ') ? h.slice(7) : undefined;
}

export function requireRole(...roles: Role[]) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    if (!req.user) return reply.code(401).send({ error: 'Not logged in' });
    if (roles.length && !roles.includes(req.user.role)) {
      return reply.code(403).send({ error: 'You do not have permission to do this' });
    }
  };
}

/** Very small in-memory login throttle: 10 failed attempts per username+IP per 10 minutes. */
const failures = new Map<string, { count: number; until: number }>();
export function loginThrottled(key: string): boolean {
  const f = failures.get(key);
  return !!f && f.count >= 10 && f.until > Date.now();
}
export function recordLoginFailure(key: string): void {
  const f = failures.get(key);
  const until = Date.now() + 10 * 60_000;
  if (!f || f.until < Date.now()) failures.set(key, { count: 1, until });
  else failures.set(key, { count: f.count + 1, until });
}
export function clearLoginFailures(key: string): void {
  failures.delete(key);
}
