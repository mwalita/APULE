/**
 * Receipting module:
 *  - Receipt book: every receipt, searchable; open to reprint / save as PDF / void (admin)
 *  - New receipt: pick a student, record payment(s), print the receipt
 *  - Statements: a student's statement of account from enrolment until the course is finished
 */
import AddCardIcon from '@mui/icons-material/AddCard';
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf';
import PrintIcon from '@mui/icons-material/Print';
import SearchIcon from '@mui/icons-material/Search';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Chip,
  Dialog,
  DialogContent,
  DialogTitle,
  InputAdornment,
  LinearProgress,
  MenuItem,
  Paper,
  Stack,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  Tabs,
  TextField,
  Typography,
} from '@mui/material';
import { useDeferredValue, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { ReceiptDTO, StudentDetailDTO, StudentSummaryDTO } from '../../shared/api.ts';
import type { ReceiptListRow, Statement } from '../../server/services/receipting.ts';
import { bridge, withBusy } from '../api.ts';
import { ReceiptDialog } from '../components/Receipt.tsx';
import { StatementDoc } from '../components/StatementDoc.tsx';
import { DataTable } from '../components/DataTable.tsx';
import { usePrintSettings } from '../components/PrintSupport.tsx';
import { DateField, PageBanner, PrintArea, SectionCard, StatusPill } from '../components/ui.tsx';
import { fmtDateTime, mk, notifyError, notifyOk, useApi } from '../util.tsx';
import { PaymentDialog } from './StudentDetail.tsx';

const PAGE = 50;

export function ReceiptsPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'statements' ? 'statements' : 'book';
  const [newReceipt, setNewReceipt] = useState(() => params.get('new') === '1');
  useEffect(() => {
    if (params.get('new')) setParams({}, { replace: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <PageBanner
        title="Receipts"
        subtitle="Issue receipts, look up and reprint any receipt, and print student statements"
        actions={
          <Button variant="contained" startIcon={<AddCardIcon />} onClick={() => setNewReceipt(true)}>
            New receipt
          </Button>
        }
      />
      <Paper sx={{ mb: 2 }}>
        <Tabs value={tab} onChange={(_, v) => setParams(v === 'book' ? {} : { tab: v })}>
          <Tab value="book" label="Receipt book" />
          <Tab value="statements" label="Student statements" />
        </Tabs>
      </Paper>
      {tab === 'book' ? <ReceiptBook /> : <Statements />}
      {newReceipt && <NewReceiptFlow onClose={() => setNewReceipt(false)} />}
    </>
  );
}

// ------------------------------------------------------------------ receipt book

function ReceiptBook() {
  const [q, setQ] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  const [summary, setSummary] = useState<{ total: number; sum: number } | null>(null);
  const query = useDeferredValue(q.trim());
  const METHODS = [
    { value: 'CASH', label: 'Cash' },
    { value: 'MOBILE', label: 'Mobile money' },
    { value: 'BANK', label: 'Bank' },
  ];
  return (
    <>
      <Paper variant="outlined" sx={{ p: 2, mb: 2 }}>
        <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
          <TextField
            placeholder="Receipt number or student name"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon color="primary" /></InputAdornment> } }}
          />
          <Box sx={{ width: 170, flexShrink: 0 }}>
            <DateField label="From" value={from} onChange={(e) => setFrom(e.target.value)} />
          </Box>
          <Box sx={{ width: 170, flexShrink: 0 }}>
            <DateField label="To" value={to} onChange={(e) => setTo(e.target.value)} />
          </Box>
        </Stack>
      </Paper>
      <SectionCard
        noPadding
        title={summary ? `${summary.total.toLocaleString()} receipt${summary.total === 1 ? '' : 's'} · ${mk(summary.sum)} received` : 'Receipts'}
        subtitle="Receipts from the old Excel ledger are on each student's page and statement"
      >
        <DataTable<ReceiptListRow>
          id="receipt-book"
          source={{ queryKey: ['receipts', 'book'], path: '/api/receipts', params: { q: query, from: from || undefined, to: to || undefined } }}
          onData={(d) => setSummary({ total: d.total, sum: d.sum })}
          rowKey={(r) => r.receiptNo}
          onRowClick={(r) => setOpen(r.receiptNo)}
          rowSx={(r) => (r.status === 'VOID' ? { '& td': { color: 'text.disabled' } } : undefined)}
          emptyText="No receipts found."
          columns={[
            { key: 'receiptNo', label: 'No.', filter: 'number', nowrap: true, render: (r) => <b>{r.receiptNo}</b> },
            { key: 'issuedDate', label: 'Issued', filter: 'date', nowrap: true, render: (r) => fmtDateTime(r.issuedAt) },
            { key: 'studentName', label: 'Student', filter: 'text' },
            { key: 'items', label: 'For', filter: 'text', width: 280 },
            { key: 'method', label: 'Paid by', filter: { options: METHODS }, nowrap: true, render: (r) => METHODS.find((m) => m.value === r.method)?.label ?? r.method },
            {
              key: 'total',
              label: 'Amount',
              filter: 'number',
              align: 'right',
              nowrap: true,
              render: (r) => <Box component="span" sx={{ fontWeight: 500, textDecoration: r.status === 'VOID' ? 'line-through' : undefined }}>{mk(r.total)}</Box>,
            },
            { key: 'issuedBy', label: 'Served by', filter: 'text', nowrap: true },
            {
              key: 'status',
              label: 'Status',
              filter: { options: [{ value: 'OK', label: 'Valid' }, { value: 'VOID', label: 'Void' }, { value: 'PART_VOID', label: 'Part void' }] },
              render: (r) =>
                r.status === 'VOID' ? <StatusPill tone="neutral">Void</StatusPill> : r.status === 'PART_VOID' ? <StatusPill tone="warning">Part void</StatusPill> : <StatusPill tone="success">Valid</StatusPill>,
            },
          ]}
        />
      </SectionCard>
      <ReceiptDialog receipt={null} receiptNo={open} onClose={() => setOpen(null)} />
    </>
  );
}

// ------------------------------------------------------------------ choose a student

function StudentPicker({ value, onChange, autoFocus }: { value: StudentSummaryDTO | null; onChange: (s: StudentSummaryDTO | null) => void; autoFocus?: boolean }) {
  const [input, setInput] = useState('');
  const q = useDeferredValue(input);
  const { data, isFetching } = useApi<{ rows: StudentSummaryDTO[] }>(['students', 'picker', q], q.trim().length >= 2 ? `/api/students?limit=20&q=${encodeURIComponent(q)}` : null);
  return (
    <Autocomplete
      options={data?.rows ?? []}
      value={value}
      onChange={(_, v) => onChange(v)}
      inputValue={input}
      onInputChange={(_, v) => setInput(v)}
      filterOptions={(x) => x}
      loading={isFetching}
      noOptionsText={input.trim().length < 2 ? 'Type at least 2 letters of the name, a phone number, TRN or receipt number' : 'No student found'}
      getOptionLabel={(s) => s.fullName}
      isOptionEqualToValue={(a, b) => a.id === b.id}
      renderOption={(props, s) => (
        <li {...props} key={s.id}>
          <Box sx={{ width: '100%' }}>
            <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
              <span>{s.fullName}</span>
              <Typography variant="body2" color={s.balance > 0 ? 'error' : 'text.secondary'}>
                {s.balance > 0 ? `owes ${mk(s.balance)}` : 'paid up'}
              </Typography>
            </Stack>
            <Typography variant="caption" color="text.secondary">
              {[s.courses, s.phone, s.trn].filter(Boolean).join(' · ')}
            </Typography>
          </Box>
        </li>
      )}
      renderInput={(p) => <TextField {...p} label="Student" placeholder="Search by name, phone, TRN or receipt number" autoFocus={autoFocus} />}
    />
  );
}

// ------------------------------------------------------------------ new receipt

function NewReceiptFlow({ onClose }: { onClose: () => void }) {
  const [picked, setPicked] = useState<StudentSummaryDTO | null>(null);
  const { data: student } = useApi<StudentDetailDTO>(['student', picked?.id], picked ? `/api/students/${picked.id}` : null);
  const [receipt, setReceipt] = useState<ReceiptDTO | null>(null);

  if (receipt) return <ReceiptDialog receipt={receipt} receiptNo={null} onClose={onClose} />;
  if (student) {
    const active = student.enrolments.filter((e) => e.status !== 'CANCELLED');
    if (active.length)
      return (
        <PaymentDialog
          student={student}
          initialEnrolment={[...active].sort((a, b) => b.balance - a.balance)[0]!.id}
          onClose={onClose}
          onIssued={setReceipt}
        />
      );
  }
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>New receipt - choose the student</DialogTitle>
      <DialogContent>
        <Box sx={{ pt: 1 }}>
          <StudentPicker value={picked} onChange={setPicked} autoFocus />
          {student && !student.enrolments.some((e) => e.status !== 'CANCELLED') && (
            <Alert severity="info" sx={{ mt: 2 }}>
              {student.fullName} is not enrolled in a course. Enrol them on their student page first.
            </Alert>
          )}
        </Box>
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------ statements

function Statements() {
  const { draft } = usePrintSettings();
  const [params, setParams] = useSearchParams();
  const [picked, setPicked] = useState<StudentSummaryDTO | null>(null);
  const studentId = picked?.id ?? (Number(params.get('student')) || null);
  const [course, setCourse] = useState<string>('all');
  useEffect(() => setCourse('all'), [studentId]);
  const path = studentId ? `/api/students/${studentId}/statement${course !== 'all' ? `?enrolmentId=${course}` : ''}` : null;
  const { data: st, isFetching, error } = useApi<Statement>(['statement', studentId, course], path);
  const { data: full } = useApi<Statement>(['statement', studentId, 'all'], studentId ? `/api/students/${studentId}/statement` : null);

  const savePdf = async () => {
    if (!st) return;
    try {
      const path = await withBusy('Creating the PDF…', () => bridge!.savePdf(`Statement - ${st.student.fullName} - ${st.generatedAt.slice(0, 10)}.pdf`));
      if (path) notifyOk(`Saved ${path}`);
    } catch (e) {
      notifyError(e);
    }
  };

  return (
    <>
      <Paper sx={{ p: 2, mb: 2 }}>
        <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
          <Box sx={{ flex: 1 }}>
            <StudentPicker
              value={picked ?? (full ? ({ id: full.student.id, fullName: full.student.fullName, phone: full.student.phone, trn: full.student.trn, courses: "", totalFee: 0, balance: full.balance } as StudentSummaryDTO) : null)}
              onChange={(s) => {
                setPicked(s);
                setParams(s ? { tab: 'statements', student: String(s.id) } : { tab: 'statements' });
              }}
            />
          </Box>
          {full && full.accounts.length > 1 && (
            <TextField select label="Course" value={course} onChange={(e) => setCourse(e.target.value)} sx={{ width: 260 }}>
              <MenuItem value="all">All courses</MenuItem>
              {full.accounts.map((a) => (
                <MenuItem key={a.enrolmentId} value={String(a.enrolmentId)}>
                  {a.courseName}
                </MenuItem>
              ))}
            </TextField>
          )}
          {bridge && (
            <Button variant="contained" startIcon={<PictureAsPdfIcon />} disabled={!st || isFetching} onClick={savePdf}>
              Save as PDF
            </Button>
          )}
          <Button variant="outlined" startIcon={<PrintIcon />} disabled={!st} onClick={() => window.print()}>
            Print
          </Button>
        </Stack>
      </Paper>
      {error && <Alert severity="error">{(error as Error).message}</Alert>}
      {!studentId && (
        <Alert severity="info">
          Choose a student to see their statement of account: the course fee, every payment and discount with a running balance, up to today or until
          the course was completed.
        </Alert>
      )}
      <Box sx={{ height: 4 }}>{isFetching && <LinearProgress />}</Box>
      {st && (
        <>
          <Paper elevation={3} className={draft ? 'paper-sheet dot-matrix' : 'paper-sheet'} sx={{ p: 4, maxWidth: 900, mx: 'auto', mb: 4 }}>
            <div className={draft ? 'draft' : undefined}>
              <StatementDoc s={st} />
            </div>
          </Paper>
          <PrintArea>
            <StatementDoc s={st} />
          </PrintArea>
        </>
      )}
    </>
  );
}
