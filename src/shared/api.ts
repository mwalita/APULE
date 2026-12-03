import { z } from 'zod';
import { LICENCE_CLASSES } from './courses.ts';
import { TXN_KINDS } from './ledger.ts';

export const API_VERSION = 1;
export const DEFAULT_PORT = 4100;
export const MDNS_SERVICE_TYPE = 'apule';
/** Fixed network name of the APULE Server; clients always connect by this name, never by IP address. */
export const SERVER_HOSTNAME = 'apule-server.local';
export const DEFAULT_SERVER_URL = `http://${SERVER_HOSTNAME}:${DEFAULT_PORT}`;

export const ROLES = ['ADMIN', 'CLERK'] as const;
export type Role = (typeof ROLES)[number];

const money = z.number().int().nonnegative();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'expected yyyy-mm-dd');
const optText = z.string().trim().max(500).optional().nullable();

export const SetupBody = z.object({
  username: z.string().trim().min(3).max(40),
  fullName: z.string().trim().min(1).max(100),
  password: z.string().min(6).max(200),
});

export const LoginBody = z.object({
  username: z.string().trim().min(1),
  password: z.string().min(1),
});

export const CreateUserBody = SetupBody.extend({ role: z.enum(ROLES) });
export const UpdateUserBody = z.object({
  fullName: z.string().trim().min(1).max(100).optional(),
  role: z.enum(ROLES).optional(),
  active: z.boolean().optional(),
  password: z.string().min(6).max(200).optional(),
});

export const CreateCourseBody = z.object({
  licenceClass: z.enum(LICENCE_CLASSES),
  durationDays: z.number().int().positive().nullable().optional(),
  name: z.string().trim().min(1).max(100).optional(),
  price: money,
});
export const UpdateCourseBody = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  active: z.boolean().optional(),
});
export const AddPriceBody = z.object({
  amount: money,
  effectiveFrom: isoDate,
  label: optText,
});

export const StudentBody = z.object({
  fullName: z.string().trim().min(1).max(150),
  phone: z.string().trim().max(40).optional().nullable(),
  trn: z.string().trim().max(40).optional().nullable(),
  notes: optText,
});
export const UpdateStudentBody = StudentBody.partial();

export const StudentSearchQuery = z.object({
  q: z.string().trim().optional().default(''),
  withBalance: z.coerce.boolean().optional().default(false),
  limit: z.coerce.number().int().min(1).max(500).optional().default(50),
  offset: z.coerce.number().int().min(0).optional().default(0),
});

export const EnrolBody = z.object({
  courseTypeId: z.number().int().positive(),
  /** Omit to use the current price. Changing it requires a reason for clerks. */
  agreedFee: money.optional(),
  feeReason: optText,
  enrolDate: isoDate.optional(),
  notes: optText,
});
export const UpdateEnrolmentBody = z.object({
  agreedFee: money.optional(),
  feeReason: optText,
  status: z.enum(['ACTIVE', 'COMPLETED', 'CANCELLED']).optional(),
  /** why the course was cancelled (required) or reinstated */
  statusReason: optText,
  /** a fee change made through Adjust: an extra charge, an amount written off, or a correction */
  adjustment: z.enum(['CHARGE', 'WRITE_OFF', 'CORRECTION']).optional(),
  notes: optText,
});

export const PAYMENT_METHODS = ['CASH', 'MOBILE', 'BANK'] as const;

export const ReceiptBody = z.object({
  method: z.enum(PAYMENT_METHODS).default('CASH'),
  date: isoDate.optional(),
  items: z
    .array(
      z.object({
        enrolmentId: z.number().int().positive(),
        kind: z.enum(TXN_KINDS),
        amount: z.number().int().positive(),
        note: optText,
      }),
    )
    .min(1)
    .max(20),
});

export const VoidBody = z.object({ reason: z.string().trim().min(3).max(300) });

// ---- Response shapes (kept as plain TS types; the UI imports these) ----

export interface UserDTO {
  id: number;
  username: string;
  fullName: string;
  role: Role;
  active: boolean;
}

export interface CourseDTO {
  id: number;
  key: string;
  licenceClass: string;
  durationDays: number | null;
  name: string;
  active: boolean;
  currentPrice: number | null;
}

export interface StudentSummaryDTO {
  id: number;
  fullName: string;
  phone: string | null;
  trn: string | null;
  courses: string;
  totalFee: number;
  balance: number;
}

export interface TransactionDTO {
  id: number;
  enrolmentId: number;
  kind: (typeof TXN_KINDS)[number];
  amount: number;
  receiptNo: number | null;
  date: string | null;
  method: string | null;
  note: string | null;
  legacy: boolean;
  voided: boolean;
  voidReason: string | null;
  /** when it was reversed, and by whom */
  voidedAt: string | null;
  voidedBy: string | null;
  createdBy: string | null;
  createdAt: string;
}

export interface EnrolmentDTO {
  id: number;
  courseTypeId: number;
  courseName: string;
  agreedFee: number;
  enrolDate: string | null;
  status: string;
  notes: string | null;
  legacyCode: string | null;
  balance: number;
  rtdFees: number;
  transactions: TransactionDTO[];
  /** adjustments, cancellations, reinstatements and completions, oldest first */
  events: AccountEventDTO[];
}

export type AccountEventType = 'ADJUSTMENT' | 'CANCELLED' | 'REINSTATED' | 'COMPLETED' | 'REOPENED';

export interface AccountEventDTO {
  /** when it was recorded (UTC, as stored) */
  at: string;
  date: string;
  type: AccountEventType;
  title: string;
  reason: string | null;
  by: string | null;
  feeFrom?: number;
  feeTo?: number;
}

export interface StudentDetailDTO {
  id: number;
  fullName: string;
  phone: string | null;
  trn: string | null;
  notes: string | null;
  createdAt: string;
  enrolments: EnrolmentDTO[];
  balance: number;
}

export interface ReceiptDTO {
  receiptNo: number;
  issuedAt: string;
  issuedBy: string | null;
  method: string;
  total: number;
  student: { id: number; fullName: string; phone: string | null; trn: string | null };
  lines: { kind: string; amount: number; courseName: string; balanceAfter: number; note: string | null; voided: boolean }[];
  school: { name: string; address: string; phone: string };
}
