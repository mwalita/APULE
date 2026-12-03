import AddIcon from '@mui/icons-material/Add';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import BlockIcon from '@mui/icons-material/Block';
import UndoIcon from '@mui/icons-material/Undo';
import DeleteOutlineIcon from '@mui/icons-material/Delete';
import DescriptionIcon from '@mui/icons-material/Description';
import EditIcon from '@mui/icons-material/Edit';
import PaymentsIcon from '@mui/icons-material/Payments';
import SchoolIcon from '@mui/icons-material/School';
import TuneIcon from '@mui/icons-material/Tune';
import GavelIcon from '@mui/icons-material/Gavel';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  IconButton,
  Link,
  MenuItem,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import { useEffect, useMemo, useState } from 'react';
import { Link as RouterLink, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { AccountEventDTO, CourseDTO, EnrolmentDTO, ReceiptDTO, StudentDetailDTO, TransactionDTO } from '../../shared/api.ts';
import { ReceiptDialog } from '../components/Receipt.tsx';
import { openDemandNotices } from '../components/DemandNotice.tsx';
import type { DemandNoticeDTO, DemandRegisterRow } from '../../server/services/demand.ts';
import { api } from '../api.ts';
import { DataTable } from '../components/DataTable.tsx';
import { AccentBar, BalanceChip, DateField, InitialsAvatar, MoneyField, PageBanner, StatTile } from '../components/ui.tsx';
import { BLUE } from '../theme.ts';
import { fmtDate, isAdmin, KIND_LABEL, mk, notifyError, notifyOk, today, useApi, useApiMutation } from '../util.tsx';
import { queryClient } from '../api.ts';
import { StudentFormDialog } from './Students.tsx';
import { useUnsavedChanges } from '../session.tsx';

export function StudentDetailPage() {
  const id = Number(useParams().id);
  const [search, setSearch] = useSearchParams();
  const { data: s, error } = useApi<StudentDetailDTO>(['student', id], `/api/students/${id}`);
  const [editing, setEditing] = useState(false);
  const [enrolling, setEnrolling] = useState(false);
  const [paying, setPaying] = useState<number | null>(null);
  const [receipt, setReceipt] = useState<ReceiptDTO | null>(null);
  const [showReceipt, setShowReceipt] = useState<number | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [demanding, setDemanding] = useState(false);

  useEffect(() => {
    if (search.get('enrol')) {
      setEnrolling(true);
      setSearch({}, { replace: true });
    }
  }, [search, setSearch]);

  const update = useApiMutation<object>('PATCH', `/api/students/${id}`, [['student', id], ['students']], () => setEditing(false));

  if (error) return <Alert severity="error">{(error as Error).message}</Alert>;
  if (!s) return null;
  const active = s.enrolments.filter((e) => e.status !== 'CANCELLED');

  return (
    <>
      <PageBanner
        crumbs={[{ label: 'Students', to: '/students' }, { label: s.fullName }]}
        avatar={<InitialsAvatar name={s.fullName} size={64} />}
        title={s.fullName}
        status={<BalanceChip balance={s.balance} />}
        subtitle={
          <Stack direction="row" spacing={3} sx={{ whiteSpace: 'nowrap', flexWrap: 'wrap', columnGap: 3, rowGap: 0.5, '& > *': { ml: '0 !important' } }}>
            <span>Phone: {s.phone || '-'}</span>
            <span>TRN: {s.trn || '-'}</span>
            <span>Student since {fmtDate(s.createdAt.slice(0, 10))}</span>
          </Stack>
        }
        actions={
          <>
            {isAdmin() && (
              <Tooltip title="Delete this student (administrators only)">
                <IconButton color="error" aria-label="Delete student" onClick={() => setDeleting(true)}>
                  <DeleteOutlineIcon />
                </IconButton>
              </Tooltip>
            )}
            <Button variant="outlined" startIcon={<EditIcon />} onClick={() => setEditing(true)}>
              Edit
            </Button>
            <Button variant="outlined" startIcon={<DescriptionIcon />} component={RouterLink} to={`/receipts?tab=statements&student=${id}`}>
              Statement
            </Button>
            {s.balance > 0 && (
              <Button variant="outlined" color="warning" startIcon={<GavelIcon />} onClick={() => setDemanding(true)}>
                Demand notice
              </Button>
            )}
            <Button variant="outlined" startIcon={<SchoolIcon />} onClick={() => setEnrolling(true)}>
              Enrol
            </Button>
            <Button
              variant="contained"
              startIcon={<PaymentsIcon />}
              disabled={!active.length}
              onClick={() => setPaying([...active].sort((a, b) => b.balance - a.balance)[0]?.id ?? null)}
            >
              Record payment
            </Button>
          </>
        }
      />
      {deleting && <DeleteStudentDialog studentId={id} name={s.fullName} onClose={() => setDeleting(false)} />}

      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 2, mb: 3 }}>
        <StatTile label="Balance" sublabel={s.balance > 0 ? 'still to pay' : s.balance < 0 ? 'in credit' : 'fully paid'} value={mk(Math.abs(s.balance))} color={s.balance > 0 ? '#B42318' : s.balance < 0 ? '#B54708' : '#027A48'} />
        <StatTile label="Course fees" sublabel={`${active.length} active course${active.length === 1 ? '' : 's'}`} value={mk(active.reduce((a, e) => a + e.agreedFee, 0))} />
        <StatTile label="Paid" sublabel="payments and discounts" value={mk(active.reduce((a, e) => a + e.agreedFee - e.balance, 0))} />
        <StatTile label="RTD fees" sublabel="passed on to the Directorate" value={mk(s.enrolments.reduce((a, e) => a + e.rtdFees, 0))} />
      </Box>
      {s.notes && (
        <Alert severity="info" icon={false} sx={{ mb: 3, whiteSpace: 'pre-wrap', bgcolor: '#F9FAFB', color: 'text.primary', border: '1px solid', borderColor: 'divider' }}>
          <b>Notes:</b> {s.notes}
        </Alert>
      )}

      {!s.enrolments.length && <Alert severity="info">This student is not enrolled in any course yet.</Alert>}
      {s.enrolments.map((e) => (
        <EnrolmentCard key={e.id} e={e} studentId={id} onPay={() => setPaying(e.id)} onShowReceipt={setShowReceipt} />
      ))}
      <DemandNoticeList studentId={id} />
      {demanding && <IssueDemandDialog studentId={id} name={s.fullName} balance={s.balance} onClose={() => setDemanding(false)} />}

      <StudentFormDialog
        open={editing}
        title="Edit student"
        initial={{ fullName: s.fullName, phone: s.phone ?? '', trn: s.trn ?? '', notes: s.notes ?? '' }}
        submitLabel="Save"
        busy={update.isPending}
        onClose={() => setEditing(false)}
        onSubmit={(v) => update.mutate(v)}
      />
      <EnrolDialog open={enrolling} onClose={() => setEnrolling(false)} studentId={id} />
      {paying !== null && (
        <PaymentDialog
          student={s}
          initialEnrolment={paying}
          onClose={() => setPaying(null)}
          onIssued={(r) => {
            setPaying(null);
            setReceipt(r);
          }}
        />
      )}
      <ReceiptDialog
        receipt={receipt}
        receiptNo={showReceipt}
        onClose={() => {
          setReceipt(null);
          setShowReceipt(null);
        }}
      />
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Box>
      <Typography variant="caption" color="text.secondary">
        {label}
      </Typography>
      <Typography variant="subtitle1" sx={{ fontWeight: 500 }}>
        {value}
      </Typography>
    </Box>
  );
}

function EnrolmentCard({ e, studentId, onPay, onShowReceipt }: { e: EnrolmentDTO; studentId: number; onPay: () => void; onShowReceipt: (n: number) => void }) {
  const [voiding, setVoiding] = useState<TransactionDTO | null>(null);
  const [editing, setEditing] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  return (
    <Card
      sx={{
        mb: 2,
        ...(e.status === 'CANCELLED' ? { opacity: 0.7 } : {}),
      }}
    >
      <CardContent>
        <Stack sx={{ justifyContent: 'space-between', alignItems: 'center' }} direction="row">
          <Stack sx={{ alignItems: 'center' }} direction="row" spacing={1.5}>
            {/* bar colour: blue running, teal completed, grey cancelled */}
            <AccentBar color={e.status === 'CANCELLED' ? '#98A2B3' : e.status === 'COMPLETED' ? '#0E9384' : BLUE.main} sx={{ mr: -0.5 }} />
            <Typography variant="h6">{e.courseName}</Typography>
            <BalanceChip balance={e.balance} cancelled={e.status === 'CANCELLED'} />
            {e.status === 'COMPLETED' && <Chip size="small" label="Completed" color="primary" variant="outlined" />}
            {e.legacyCode && <Chip size="small" variant="outlined" label={`Old ledger: ${e.legacyCode}`} />}
          </Stack>
          <Stack direction="row" spacing={1}>
            {e.status !== 'CANCELLED' && (
              <Button size="small" variant="contained" startIcon={<PaymentsIcon />} onClick={onPay}>
                Record payment
              </Button>
            )}
            {isAdmin() && e.status !== 'CANCELLED' && (
              <Button size="small" startIcon={<TuneIcon />} onClick={() => setAdjusting(true)}>
                Adjust
              </Button>
            )}
            <Button size="small" startIcon={<EditIcon />} onClick={() => setEditing(true)}>
              Edit
            </Button>
          </Stack>
        </Stack>
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 2, mt: 2 }}>
          <Stat label="Course fee" value={mk(e.agreedFee)} />
          <Stat label="Paid + discounts" value={mk(e.agreedFee - e.balance)} />
          <Stat label="Balance" value={mk(e.balance)} />
          <Stat label="RTD fees collected" value={mk(e.rtdFees)} />
        </Box>
        <Typography variant="caption" color="text.secondary">
          Enrolled {e.enrolDate ?? 'date unknown'}
        </Typography>
        {e.notes && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1, whiteSpace: 'pre-wrap' }}>
            {e.notes}
          </Typography>
        )}
        {e.events.length > 0 && <AccountChanges events={e.events} />}
        {e.transactions.length > 0 && (
          <>
            <Divider sx={{ my: 1.5 }} />
            <DataTable<TransactionDTO>
              id="student-transactions"
              rows={e.transactions}
              rowKey={(t) => t.id}
              rowSx={(t) => (t.voided ? { '& td:not(:nth-last-of-type(2))': { textDecoration: 'line-through', color: 'text.disabled' } } : undefined)}
              columns={[
                { key: 'date', label: 'Date', filter: 'date', nowrap: true, render: (t) => t.date ?? '-' },
                {
                  key: 'receiptNo',
                  label: 'Receipt',
                  filter: 'number',
                  render: (t) =>
                    t.receiptNo && !t.legacy ? (
                      <Link component="button" onClick={() => onShowReceipt(t.receiptNo!)}>
                        {t.receiptNo}
                      </Link>
                    ) : (
                      (t.receiptNo ?? '')
                    ),
                },
                {
                  key: 'kind',
                  label: 'Type',
                  filter: { options: Object.entries(KIND_LABEL).map(([value, label]) => ({ value, label })) },
                  render: (t) => KIND_LABEL[t.kind],
                },
                { key: 'amount', label: 'Amount', filter: 'number', align: 'right', nowrap: true, render: (t) => mk(t.amount) },
                { key: 'method', label: 'Method', filter: { options: [{ value: 'CASH', label: 'Cash' }, { value: 'MOBILE', label: 'Mobile' }, { value: 'BANK', label: 'Bank' }] }, render: (t) => t.method ?? '' },
                { key: 'createdBy', label: 'Recorded by', filter: 'text', value: (t) => (t.legacy ? 'Imported' : t.createdBy), render: (t) => (t.legacy ? 'Imported' : t.createdBy) },
                {
                  key: 'note',
                  label: 'Note',
                  filter: 'text',
                  value: (t) => (t.voided ? `Reversed ${t.voidReason ?? ''}` : t.note),
                  render: (t) =>
                    t.voided ? (
                      <Box component="span" sx={{ textDecoration: 'none', display: 'inline-block', color: 'error.main' }}>
                        <b>Reversed</b>
                        {t.voidedAt ? ` ${fmtDate(t.voidedAt.slice(0, 10))}` : ''}
                        {t.voidedBy ? ` by ${t.voidedBy}` : ''}: {t.voidReason}
                      </Box>
                    ) : (
                      t.note
                    ),
                },
                {
                  key: 'void',
                  label: '',
                  render: (t) =>
                    isAdmin() && !t.voided ? (
                      <Tooltip title="Reverse this entry">
                        <IconButton size="small" color="error" onClick={() => setVoiding(t)}>
                          <UndoIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    ) : null,
                },
              ]}
            />
          </>
        )}
      </CardContent>
      <VoidDialog txn={voiding} studentId={studentId} onClose={() => setVoiding(null)} />
      <EditEnrolmentDialog e={e} studentId={studentId} open={editing} onClose={() => setEditing(false)} />
      {adjusting && <AdjustDialog e={e} studentId={studentId} onClose={() => setAdjusting(false)} />}
    </Card>
  );
}

const EVENT_TONE: Record<AccountEventDTO['type'], 'error' | 'success' | 'info' | 'secondary' | 'default'> = {
  CANCELLED: 'error',
  REINSTATED: 'success',
  COMPLETED: 'info',
  REOPENED: 'default',
  ADJUSTMENT: 'secondary',
};

/** Adjustments, cancellations, reinstatements and completions for one course, newest first. */
function AccountChanges({ events }: { events: AccountEventDTO[] }) {
  return (
    <Box sx={{ mt: 1.5, p: 1.5, border: '1px solid', borderColor: 'divider', borderRadius: 1, bgcolor: '#FCFCFD' }}>
      <Typography variant="overline" color="text.secondary" sx={{ lineHeight: 1.5 }}>
        Changes to this account
      </Typography>
      <Stack spacing={0.75} sx={{ mt: 0.5 }}>
        {[...events].reverse().map((x, i) => (
          <Stack key={i} direction="row" spacing={1.5} sx={{ alignItems: 'baseline' }}>
            <Typography variant="body2" color="text.secondary" sx={{ width: 92, flexShrink: 0 }}>
              {fmtDate(x.date)}
            </Typography>
            <Chip size="small" variant="outlined" color={EVENT_TONE[x.type]} label={x.title} sx={{ flexShrink: 0 }} />
            <Typography variant="body2">
              {x.feeFrom !== undefined && x.feeTo !== undefined && (
                <b>
                  {x.feeTo > x.feeFrom ? '+' : '−'}
                  {mk(Math.abs(x.feeTo - x.feeFrom))} (fee {mk(x.feeFrom)} → {mk(x.feeTo)}){' '}
                </b>
              )}
              {x.reason}
              {x.by && (
                <Typography component="span" variant="body2" color="text.secondary">
                  {' '}
                  · {x.by}
                </Typography>
              )}
            </Typography>
          </Stack>
        ))}
      </Stack>
    </Box>
  );
}

/** Adjust a course balance: add a charge, write off an amount, or correct the fee. Shown on the statement as an adjustment. */
function AdjustDialog({ e, studentId, onClose }: { e: EnrolmentDTO; studentId: number; onClose: () => void }) {
  const [kind, setKind] = useState<'CHARGE' | 'WRITE_OFF' | 'CORRECTION'>('CHARGE');
  const [amount, setAmount] = useState<number | ''>('');
  const [reason, setReason] = useState('');
  const newFee = amount === '' ? null : kind === 'CHARGE' ? e.agreedFee + amount : kind === 'WRITE_OFF' ? e.agreedFee - amount : amount;
  const m = useApiMutation<object>('PATCH', `/api/enrolments/${e.id}`, [['student', studentId], ['students'], ['statement'], ['reports']], () => {
    notifyOk('Adjustment saved');
    onClose();
  });
  const invalid = newFee === null || newFee < 0 || newFee === e.agreedFee || reason.trim().length < 3;
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>Adjust {e.courseName}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <TextField select label="Type of adjustment" value={kind} onChange={(ev) => setKind(ev.target.value as typeof kind)}>
            <MenuItem value="CHARGE">Add a charge (e.g. extra lessons) - the balance goes up</MenuItem>
            <MenuItem value="WRITE_OFF">Write off an amount - the balance goes down</MenuItem>
            <MenuItem value="CORRECTION">Correct the course fee (enter the right fee)</MenuItem>
          </TextField>
          <MoneyField label={kind === 'CORRECTION' ? 'Correct course fee' : 'Amount'} autoFocus value={amount} onChange={setAmount} />
          <TextField label="Reason" required placeholder={kind === 'CHARGE' ? 'e.g. 5 extra lessons' : kind === 'WRITE_OFF' ? 'e.g. Agreed by the director' : 'e.g. Fee typed wrongly'} value={reason} onChange={(ev) => setReason(ev.target.value)} />
          {newFee !== null && (
            <Alert severity={newFee < 0 ? 'error' : 'info'}>
              {newFee < 0
                ? 'The write-off is bigger than the course fee.'
                : `Course fee ${mk(e.agreedFee)} → ${mk(newFee)}. Balance ${mk(e.balance)} → ${mk(e.balance + newFee - e.agreedFee)}.`}
            </Alert>
          )}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" disabled={invalid || m.isPending} onClick={() => m.mutate({ agreedFee: newFee, feeReason: reason, adjustment: kind })}>
          Save adjustment
        </Button>
      </DialogActions>
    </Dialog>
  );
}

async function reprintDemand(id: number) {
  try {
    openDemandNotices([await api<DemandNoticeDTO>(`/api/demand-notices/${id}`, { busy: 'Opening the notice…' })]);
  } catch (e) {
    notifyError(e);
  }
}

const DEMAND_STATUS: Record<DemandRegisterRow['status'], { label: string; color: 'success' | 'warning' | 'error' }> = {
  PAID: { label: 'Paid', color: 'success' },
  OPEN: { label: 'Waiting', color: 'warning' },
  OVERDUE: { label: 'Past due date', color: 'error' },
};

/** Demand notices already issued to this student, with reprint. */
function DemandNoticeList({ studentId }: { studentId: number }) {
  const { data } = useApi<{ rows: DemandRegisterRow[]; total: number }>(['demand', 'student', studentId], `/api/students/${studentId}/demand-notices?limit=100`);
  if (!data?.rows.length) return null;
  return (
    <Card sx={{ mb: 2 }}>
      <CardContent>
        <Typography variant="h6" sx={{ mb: 1 }}>
          Demand notices
        </Typography>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Notice</TableCell>
              <TableCell>Issued</TableCell>
              <TableCell>Type</TableCell>
              <TableCell align="right">Amount demanded</TableCell>
              <TableCell>Pay by</TableCell>
              <TableCell>Issued by</TableCell>
              <TableCell>Status</TableCell>
              <TableCell />
            </TableRow>
          </TableHead>
          <TableBody>
            {data.rows.map((n) => (
              <TableRow key={n.id}>
                <TableCell>{n.noticeNo}</TableCell>
                <TableCell>{fmtDate(n.issuedDate)}</TableCell>
                <TableCell>{n.level >= 3 ? 'Final demand' : n.level === 2 ? 'Second notice' : 'First notice'}</TableCell>
                <TableCell align="right">{mk(n.amount)}</TableCell>
                <TableCell>{fmtDate(n.dueDate)}</TableCell>
                <TableCell>{n.issuedBy}</TableCell>
                <TableCell>
                  <Chip size="small" variant="outlined" color={DEMAND_STATUS[n.status].color} label={DEMAND_STATUS[n.status].label} />
                </TableCell>
                <TableCell align="right">
                  <Button size="small" onClick={() => reprintDemand(n.id)}>
                    Reprint
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

/** Confirm, issue and print a demand notice for what the student owes now. */
function IssueDemandDialog({ studentId, name, balance, onClose }: { studentId: number; name: string; balance: number; onClose: () => void }) {
  const { data: settings } = useApi<Record<string, string>>(['settings'], '/api/settings');
  const { data: earlier } = useApi<{ total: number }>(['demand', 'student', studentId, 'count'], `/api/students/${studentId}/demand-notices?limit=1`);
  const days = Number(settings?.demand_days) || 7;
  const level = (earlier?.total ?? 0) + 1;
  const kind = level >= 3 ? 'a final demand notice' : level === 2 ? 'a second demand notice' : 'a demand notice';
  const m = useApiMutation<undefined, DemandNoticeDTO>('POST', `/api/students/${studentId}/demand-notices`, [['demand'], ['reminders'], ['student', studentId]], (n) => {
    onClose();
    openDemandNotices([n]);
  });
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>Demand notice for {name}</DialogTitle>
      <DialogContent>
        <Typography variant="body2">
          Issue {kind} for <b>{mk(balance)}</b>, to be paid within <b>{days} days</b>? It gets a notice number and is kept in Reports → Demand notices. The
          late-payment reminder for {name} is put on hold until the due date.
        </Typography>
        {level >= 3 && (
          <Alert severity="warning" sx={{ mt: 2 }}>
            This will be the final demand: it says lessons and tests will be suspended and the debt referred for collection.
          </Alert>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" color="warning" startIcon={<GavelIcon />} disabled={m.isPending} onClick={() => m.mutate(undefined)}>
          Issue and print
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/** Permanently deletes a student. Refused (with the reason) when the student has receipts in the receipt book. */
function DeleteStudentDialog({ studentId, name, onClose }: { studentId: number; name: string; onClose: () => void }) {
  const navigate = useNavigate();
  const { data: check } = useApi<{ canDelete: boolean; receipts: number; enrolments: number; payments: number; reason?: string }>(
    ['student', studentId, 'removal'],
    `/api/students/${studentId}/removal`,
  );
  const [reason, setReason] = useState('');
  const [confirm, setConfirm] = useState('');
  const m = useApiMutation<object>('DELETE', `/api/students/${studentId}`, [['students'], ['receipts'], ['reports'], ['dashboard'], ['notifications']], () => {
    queryClient.removeQueries({ queryKey: ['student', studentId] });
    notifyOk(`${name} was deleted`);
    navigate('/students', { replace: true });
  });
  const typedOk = confirm.trim().toLowerCase() === 'delete';
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>Delete {name}?</DialogTitle>
      <DialogContent>
        {!check ? null : !check.canDelete ? (
          <Alert severity="info">{check.reason}</Alert>
        ) : (
          <Stack spacing={2} sx={{ pt: 0.5 }}>
            <Alert severity="warning">
              This permanently removes {name}
              {check.enrolments ? ` with ${check.enrolments} course${check.enrolments === 1 ? '' : 's'}` : ''}
              {check.payments ? ` and ${check.payments} imported payment${check.payments === 1 ? '' : 's'}` : ''}. Use it for students entered by mistake or twice. A
              backup is made first, and a full copy is kept in the activity log.
            </Alert>
            <TextField label="Reason" required autoFocus placeholder="e.g. Entered twice" value={reason} onChange={(e) => setReason(e.target.value)} />
            <TextField label='Type "delete" to confirm' value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </Stack>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose}>{check && !check.canDelete ? 'Close' : 'Cancel'}</Button>
        {check?.canDelete && (
          <Button color="error" variant="contained" startIcon={<DeleteOutlineIcon />} disabled={reason.trim().length < 3 || !typedOk || m.isPending} onClick={() => m.mutate({ reason })}>
            Delete student
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}

/** Reverses (voids) an entry. It stays in the history; statements show it with a matching reversal line. */
function VoidDialog({ txn, studentId, onClose }: { txn: TransactionDTO | null; studentId: number; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const m = useApiMutation<object>('POST', () => `/api/transactions/${txn!.id}/void`, [['student', studentId], ['students'], ['receipts'], ['statement'], ['reports']], () => {
    notifyOk('Entry reversed');
    setReason('');
    onClose();
  });
  return (
    <Dialog open={!!txn} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>Reverse entry</DialogTitle>
      {txn && (
        <DialogContent>
          <Typography variant="body2" sx={{ mb: 2 }}>
            Reverse the {KIND_LABEL[txn.kind].toLowerCase()} of {mk(txn.amount)}
            {txn.receiptNo ? ` (receipt ${txn.receiptNo})` : ''}? It stays in the history, crossed out, and no longer counts. The statement shows it
            together with a reversal line dated today.
          </Typography>
          <TextField label="Reason" required autoFocus value={reason} onChange={(e) => setReason(e.target.value)} />
        </DialogContent>
      )}
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose}>Cancel</Button>
        <Button color="error" variant="contained" disabled={reason.trim().length < 3 || m.isPending} onClick={() => m.mutate({ reason })}>
          Reverse
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function EnrolDialog({ open, onClose, studentId }: { open: boolean; onClose: () => void; studentId: number }) {
  const { data: courses } = useApi<CourseDTO[]>(['courses'], '/api/courses');
  const [course, setCourse] = useState<CourseDTO | null>(null);
  const [fee, setFee] = useState<number | ''>('');
  const [reason, setReason] = useState('');
  const [date, setDate] = useState(today());
  useEffect(() => setFee(course?.currentPrice ?? ''), [course]);
  const changed = !!course && fee !== '' && fee !== course.currentPrice;
  useUnsavedChanges(open && !!course, 'Enrolment in a course (not saved yet)');
  const m = useApiMutation<object>('POST', `/api/students/${studentId}/enrolments`, [['student', studentId], ['students']], () => {
    setCourse(null);
    setReason('');
    onClose();
  });
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>Enrol in a course</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Autocomplete
            options={courses ?? []}
            value={course}
            onChange={(_, v) => setCourse(v)}
            getOptionLabel={(c) => `${c.name}${c.currentPrice !== null ? ` - ${mk(c.currentPrice)}` : ''}`}
            isOptionEqualToValue={(a, b) => a.id === b.id}
            renderInput={(p) => <TextField {...p} label="Course" autoFocus />}
          />
          <MoneyField label="Course fee" value={fee} onChange={setFee} />
          {changed && (
            <TextField label="Reason for a different fee" required={!isAdmin()} value={reason} onChange={(e) => setReason(e.target.value)} />
          )}
          <DateField label="Enrolment date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose}>Cancel</Button>
        <Button
          variant="contained"
          disabled={!course || fee === '' || m.isPending}
          onClick={() => m.mutate({ courseTypeId: course!.id, agreedFee: fee, feeReason: changed ? reason : undefined, enrolDate: date })}
        >
          Enrol
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function EditEnrolmentDialog({ e, studentId, open, onClose }: { e: EnrolmentDTO; studentId: number; open: boolean; onClose: () => void }) {
  const [status, setStatus] = useState(e.status);
  const [fee, setFee] = useState<number | ''>(e.agreedFee);
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState(e.notes ?? '');
  useEffect(() => {
    if (open) {
      setStatus(e.status);
      setFee(e.agreedFee);
      setNotes(e.notes ?? '');
      setReason('');
    }
  }, [open, e]);
  const feeChanged = fee !== e.agreedFee;
  const [statusReason, setStatusReason] = useState('');
  useEffect(() => {
    if (open) setStatusReason('');
  }, [open]);
  const cancelling = status === 'CANCELLED' && e.status !== 'CANCELLED';
  const reinstating = e.status === 'CANCELLED' && status !== 'CANCELLED';
  const m = useApiMutation<object>('PATCH', `/api/enrolments/${e.id}`, [['student', studentId], ['students'], ['statement']], onClose);
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>Edit {e.courseName}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <TextField select label="Status" value={status} onChange={(ev) => setStatus(ev.target.value)}>
            <MenuItem value="ACTIVE">Active</MenuItem>
            <MenuItem value="COMPLETED">Completed</MenuItem>
            <MenuItem value="CANCELLED">Cancelled (balance no longer counted)</MenuItem>
          </TextField>
          <MoneyField
            label="Course fee"
            disabled={!isAdmin()}
            helperText={!isAdmin() ? 'Only an administrator can change the fee' : undefined}
            value={fee}
            onChange={setFee}
          />
          {cancelling && (
            <Alert severity="warning">
              Cancelling writes off what is still owed ({mk(Math.max(0, e.balance))}). The statement shows the cancellation, and reinstating the course
              later charges it again.
            </Alert>
          )}
          {(cancelling || reinstating) && (
            <TextField
              label={cancelling ? 'Reason for cancelling' : 'Reason for reinstating'}
              required={cancelling}
              value={statusReason}
              onChange={(ev) => setStatusReason(ev.target.value)}
            />
          )}
          {feeChanged && <TextField label="Reason for changing the fee" required value={reason} onChange={(ev) => setReason(ev.target.value)} />}
          <TextField label="Notes" multiline minRows={2} value={notes} onChange={(ev) => setNotes(ev.target.value)} />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose}>Cancel</Button>
        <Button
          variant="contained"
          disabled={m.isPending || fee === '' || (cancelling && statusReason.trim().length < 3)}
          onClick={() =>
            m.mutate({
              status,
              notes,
              ...(cancelling || reinstating ? { statusReason } : {}),
              ...(feeChanged ? { agreedFee: fee, feeReason: reason, adjustment: 'CORRECTION' } : {}),
            })
          }
        >
          Save
        </Button>
      </DialogActions>
    </Dialog>
  );
}

interface Line {
  key: number;
  enrolmentId: number;
  kind: string;
  amount: number | '';
  note: string;
}

export function PaymentDialog({
  student,
  initialEnrolment,
  onClose,
  onIssued,
}: {
  student: StudentDetailDTO;
  initialEnrolment: number;
  onClose: () => void;
  onIssued: (r: ReceiptDTO) => void;
}) {
  const enrols = student.enrolments.filter((e) => e.status !== 'CANCELLED');
  const [lines, setLines] = useState<Line[]>([{ key: 1, enrolmentId: initialEnrolment, kind: 'PAYMENT', amount: '', note: '' }]);
  useUnsavedChanges(lines.some((l) => l.amount !== '' || !!l.note), `Payment for ${student.fullName} (not saved yet)`);
  const [method, setMethod] = useState('CASH');
  const [date, setDate] = useState(today());
  const m = useApiMutation<object, ReceiptDTO>('POST', '/api/receipts', [['student', student.id], ['students'], ['reports']], onIssued);

  const kinds = [
    { value: 'PAYMENT', label: 'Course payment' },
    { value: 'RTD_FEE', label: 'RTD fee (Road Traffic)' },
    { value: 'DISCOUNT', label: 'Discount' },
    ...(isAdmin() ? [{ value: 'REFUND', label: 'Refund' }] : []),
  ];
  const set = (k: number, patch: Partial<Line>) => setLines(lines.map((l) => (l.key === k ? { ...l, ...patch } : l)));
  const valid = lines.every((l) => l.enrolmentId && l.amount !== '' && l.amount > 0);
  const cash = useMemo(
    () => lines.reduce((a, l) => a + (l.kind === 'DISCOUNT' ? 0 : l.kind === 'REFUND' ? -Number(l.amount || 0) : Number(l.amount || 0)), 0),
    [lines],
  );

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="lg">
      <DialogTitle>Record payment - {student.fullName}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {lines.map((l, i) => {
            const e = enrols.find((x) => x.id === l.enrolmentId);
            return (
              <Box key={l.key}>
                <Stack sx={{ alignItems: 'flex-start' }} direction="row" spacing={1.5}>
                  <TextField select label="Course" sx={{ width: 300, flexShrink: 0 }} value={l.enrolmentId} onChange={(ev) => set(l.key, { enrolmentId: Number(ev.target.value) })}>
                    {enrols.map((x) => (
                      <MenuItem key={x.id} value={x.id}>
                        {x.courseName} (owes {mk(x.balance)})
                      </MenuItem>
                    ))}
                  </TextField>
                  <TextField select label="Type" sx={{ width: 220, flexShrink: 0 }} value={l.kind} onChange={(ev) => set(l.key, { kind: ev.target.value })}>
                    {kinds.map((k) => (
                      <MenuItem key={k.value} value={k.value}>
                        {k.label}
                      </MenuItem>
                    ))}
                  </TextField>
                  <MoneyField label="Amount" sx={{ width: 180, flexShrink: 0 }} autoFocus={i === 0} value={l.amount} onChange={(v) => set(l.key, { amount: v })} />
                  <TextField label="Note" value={l.note} onChange={(ev) => set(l.key, { note: ev.target.value })} />
                  {lines.length > 1 && (
                    <IconButton color="error" onClick={() => setLines(lines.filter((x) => x.key !== l.key))}>
                      <DeleteOutlineIcon />
                    </IconButton>
                  )}
                </Stack>
                {l.kind === 'PAYMENT' && e && l.amount !== '' && l.amount > e.balance && (
                  <Typography variant="caption" color="warning.main">
                    This is more than the {mk(e.balance)} still owed for {e.courseName}; the student will be in credit.
                  </Typography>
                )}
              </Box>
            );
          })}
          <Button
            startIcon={<AddIcon />}
            sx={{ alignSelf: 'flex-start' }}
            onClick={() => setLines([...lines, { key: Date.now(), enrolmentId: lines[0]!.enrolmentId, kind: 'RTD_FEE', amount: '', note: '' }])}
          >
            Add another line (e.g. RTD fee on the same receipt)
          </Button>
          <Stack direction="row" spacing={2}>
            <TextField select label="Paid by" value={method} onChange={(ev) => setMethod(ev.target.value)}>
              <MenuItem value="CASH">Cash</MenuItem>
              <MenuItem value="MOBILE">Mobile money (Airtel Money / Mpamba)</MenuItem>
              <MenuItem value="BANK">Bank</MenuItem>
            </TextField>
            <DateField label="Date" value={date} onChange={(ev) => setDate(ev.target.value)} />
          </Stack>
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2, justifyContent: 'space-between' }}>
        <Typography variant="subtitle1" sx={{ fontWeight: 500 }}>
          Money received: {mk(cash)}
        </Typography>
        <Stack direction="row" spacing={1}>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="contained"
            disabled={!valid || m.isPending}
            onClick={() =>
              m.mutate({
                method,
                date,
                items: lines.map((l) => ({ enrolmentId: l.enrolmentId, kind: l.kind, amount: l.amount, note: l.note || undefined })),
              })
            }
          >
            Save and print receipt
          </Button>
        </Stack>
      </DialogActions>
    </Dialog>
  );
}
