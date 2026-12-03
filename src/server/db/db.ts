import { DatabaseSync } from 'node:sqlite';

export type DB = DatabaseSync;

/** Each entry upgrades the schema by one version (tracked in PRAGMA user_version). Never edit an applied entry; append. */
const MIGRATIONS: string[] = [
  /* v1 */ `
  CREATE TABLE users (
    id            INTEGER PRIMARY KEY,
    username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
    full_name     TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role          TEXT NOT NULL CHECK (role IN ('ADMIN','CLERK')),
    active        INTEGER NOT NULL DEFAULT 1,
    created_at    TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE course_types (
    id             INTEGER PRIMARY KEY,
    key            TEXT NOT NULL UNIQUE,
    licence_class  TEXT NOT NULL,
    duration_days  INTEGER,
    name           TEXT NOT NULL,
    active         INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE price_list (
    id              INTEGER PRIMARY KEY,
    course_type_id  INTEGER NOT NULL REFERENCES course_types(id),
    amount          INTEGER NOT NULL CHECK (amount >= 0),
    effective_from  TEXT NOT NULL,
    label           TEXT,
    created_at      TEXT NOT NULL DEFAULT (datetime('now')),
    created_by      INTEGER REFERENCES users(id)
  );
  CREATE INDEX ix_price_course ON price_list(course_type_id, effective_from);

  CREATE TABLE students (
    id          INTEGER PRIMARY KEY,
    full_name   TEXT NOT NULL,
    phone       TEXT,
    trn         TEXT,
    notes       TEXT,
    created_at  TEXT NOT NULL DEFAULT (datetime('now')),
    created_by  INTEGER REFERENCES users(id)
  );
  CREATE INDEX ix_students_name  ON students(full_name COLLATE NOCASE);
  CREATE INDEX ix_students_phone ON students(phone);
  CREATE INDEX ix_students_trn   ON students(trn);

  CREATE TABLE enrolments (
    id              INTEGER PRIMARY KEY,
    student_id      INTEGER NOT NULL REFERENCES students(id),
    course_type_id  INTEGER NOT NULL REFERENCES course_types(id),
    agreed_fee      INTEGER NOT NULL CHECK (agreed_fee >= 0),
    enrol_date      TEXT,
    status          TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','COMPLETED','CANCELLED')),
    notes           TEXT,
    legacy_code     TEXT,
    legacy_row      INTEGER,
    created_at      TEXT NOT NULL DEFAULT (datetime('now')),
    created_by      INTEGER REFERENCES users(id)
  );
  CREATE INDEX ix_enrolments_student ON enrolments(student_id);

  CREATE TABLE receipts (
    receipt_no  INTEGER PRIMARY KEY,
    issued_at   TEXT NOT NULL DEFAULT (datetime('now')),
    issued_by   INTEGER REFERENCES users(id),
    student_id  INTEGER NOT NULL REFERENCES students(id),
    method      TEXT NOT NULL DEFAULT 'CASH',
    total       INTEGER NOT NULL
  );

  CREATE TABLE transactions (
    id            INTEGER PRIMARY KEY,
    enrolment_id  INTEGER NOT NULL REFERENCES enrolments(id),
    kind          TEXT NOT NULL CHECK (kind IN ('PAYMENT','DISCOUNT','RTD_FEE','REFUND')),
    amount        INTEGER NOT NULL CHECK (amount > 0),
    receipt_no    INTEGER,             -- legacy receipts are not in the receipts table and may repeat
    txn_date      TEXT,
    method        TEXT,
    note          TEXT,
    legacy        INTEGER NOT NULL DEFAULT 0,
    voided        INTEGER NOT NULL DEFAULT 0,
    void_reason   TEXT,
    voided_by     INTEGER REFERENCES users(id),
    created_at    TEXT NOT NULL DEFAULT (datetime('now')),
    created_by    INTEGER REFERENCES users(id)
  );
  CREATE INDEX ix_txn_enrolment ON transactions(enrolment_id);
  CREATE INDEX ix_txn_receipt   ON transactions(receipt_no);
  CREATE INDEX ix_txn_date      ON transactions(txn_date);

  CREATE TABLE audit_log (
    id         INTEGER PRIMARY KEY,
    at         TEXT NOT NULL DEFAULT (datetime('now')),
    user_id    INTEGER REFERENCES users(id),
    action     TEXT NOT NULL,
    entity     TEXT NOT NULL,
    entity_id  INTEGER,
    before_json TEXT,
    after_json  TEXT
  );
  CREATE INDEX ix_audit_at ON audit_log(at);

  CREATE TABLE settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  -- Course balance = fee - (payments + discounts - refunds). RTD fees are tracked separately.
  CREATE VIEW enrolment_balances AS
  SELECT e.id AS enrolment_id,
         e.student_id,
         e.status,
         e.agreed_fee,
         e.agreed_fee - COALESCE(SUM(CASE WHEN t.voided = 0 AND t.kind IN ('PAYMENT','DISCOUNT') THEN t.amount
                                          WHEN t.voided = 0 AND t.kind = 'REFUND' THEN -t.amount END), 0) AS balance,
         COALESCE(SUM(CASE WHEN t.voided = 0 AND t.kind = 'RTD_FEE' THEN t.amount END), 0) AS rtd_fees
  FROM enrolments e
  LEFT JOIN transactions t ON t.enrolment_id = e.id
  GROUP BY e.id;
  `,
  /* v2: notification centre */ `
  CREATE TABLE notifications (
    id            INTEGER PRIMARY KEY,
    created_at    TEXT NOT NULL DEFAULT (datetime('now')),
    kind          TEXT NOT NULL CHECK (kind IN ('MESSAGE','ALERT')),
    title         TEXT NOT NULL,
    body          TEXT,
    link          TEXT,                                  -- e.g. /students/12
    from_user_id  INTEGER REFERENCES users(id),
    to_user_id    INTEGER REFERENCES users(id),          -- NULL = everyone
    to_role       TEXT CHECK (to_role IN ('ADMIN','CLERK')),  -- NULL = any role
    from_computer TEXT
  );
  CREATE INDEX ix_notifications_created ON notifications(created_at);

  CREATE TABLE notification_reads (
    notification_id INTEGER NOT NULL REFERENCES notifications(id),
    user_id         INTEGER NOT NULL REFERENCES users(id),
    read_at         TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (notification_id, user_id)
  );

  -- A late-payment reminder that someone has dealt with (e.g. phoned the student) is hidden until snoozed_until.
  CREATE TABLE payment_reminders (
    student_id    INTEGER PRIMARY KEY REFERENCES students(id),
    snoozed_until TEXT NOT NULL,
    note          TEXT,
    updated_by    INTEGER REFERENCES users(id),
    updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
  );
  `,
  /* v3: when a course was finished (for statements) */ `
  ALTER TABLE enrolments ADD COLUMN completed_at TEXT;
  `,
  /* v4: staff accounts removed but kept for history (receipts and the activity log still name them) */ `
  ALTER TABLE users ADD COLUMN removed_at TEXT;
  `,
  /* v5: when an entry was reversed (shown on statements), and demand notices for late payers */ `
  ALTER TABLE transactions ADD COLUMN voided_at TEXT;
  UPDATE transactions SET voided_at = (SELECT MAX(a.at) FROM audit_log a WHERE a.entity = 'transaction' AND a.action = 'void' AND a.entity_id = transactions.id)
   WHERE voided = 1;
  UPDATE transactions SET voided_at = created_at WHERE voided = 1 AND voided_at IS NULL;

  CREATE TABLE demand_notices (
    id            INTEGER PRIMARY KEY,                 -- notice number DN-000001
    student_id    INTEGER NOT NULL REFERENCES students(id),
    issued_at     TEXT NOT NULL DEFAULT (datetime('now')),
    issued_by     INTEGER REFERENCES users(id),
    level         INTEGER NOT NULL,                     -- 1 first notice, 2 second, 3 or more final demand
    amount        INTEGER NOT NULL,                     -- total demanded
    due_date      TEXT NOT NULL,
    details_json  TEXT NOT NULL                         -- what was printed (courses, balances), so a reprint is identical
  );
  CREATE INDEX ix_demand_student ON demand_notices(student_id);
  `,
];

export function openDb(path: string): DB {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON;');
  if (path !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;');
  }
  migrate(db);
  return db;
}

function migrate(db: DB): void {
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number };
  for (let v = row.user_version; v < MIGRATIONS.length; v++) {
    tx(db, () => {
      db.exec(MIGRATIONS[v]!);
      db.exec(`PRAGMA user_version = ${v + 1}`);
    });
  }
}

/** Run fn inside a transaction (node:sqlite has no built-in helper). Nested calls join the outer transaction. */
export function tx<T>(db: DB, fn: () => T): T {
  if (db.isTransaction) return fn();
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function getSetting(db: DB, key: string): string | undefined {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value;
}

export function setSetting(db: DB, key: string, value: string): void {
  db.prepare(
    'INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  ).run(key, value);
}

export function audit(
  db: DB,
  userId: number | null,
  action: string,
  entity: string,
  entityId: number | bigint | null,
  before?: unknown,
  after?: unknown,
): void {
  db.prepare(
    'INSERT INTO audit_log(user_id, action, entity, entity_id, before_json, after_json) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(
    userId,
    action,
    entity,
    entityId === null ? null : Number(entityId),
    before === undefined ? null : JSON.stringify(before),
    after === undefined ? null : JSON.stringify(after),
  );
}
