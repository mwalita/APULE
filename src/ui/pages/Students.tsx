import PersonAddIcon from '@mui/icons-material/PersonAdd';
import SearchIcon from '@mui/icons-material/Search';
import {
  Alert,
  Autocomplete,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControlLabel,
  InputAdornment,
  Paper,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import { useDeferredValue, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { CourseDTO, StudentDetailDTO, StudentSummaryDTO } from '../../shared/api.ts';
import { api, queryClient } from '../api.ts';
import { DataTable } from '../components/DataTable.tsx';
import { BalanceChip, DateField, InitialsAvatar, MoneyField, PageBanner } from '../components/ui.tsx';
import { useUnsavedChanges } from '../session.tsx';
import { isAdmin, mk, notifyError, notifyOk, today, useApi } from '../util.tsx';

export function StudentsPage() {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(() => params.get('q') ?? '');
  const [owing, setOwing] = useState(() => params.get('owing') === '1');
  const [creating, setCreating] = useState(() => params.get('new') === '1');
  const [count, setCount] = useState<number | null>(null);
  // Links from the dashboard, menus and the sidebar search (?q=, ?owing=1, ?new=1) only set the starting state.
  useEffect(() => {
    if (params.toString()) setParams({}, { replace: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const nq = params.get('q');
    if (nq !== null) setQ(nq);
    if (params.get('new') === '1') setCreating(true);
    if (params.get('owing') === '1') setOwing(true);
  }, [params]);
  const query = useDeferredValue(q.trim());
  const nav = useNavigate();

  return (
    <>
      <PageBanner
        title="Students"
        subtitle={count === null ? ' ' : `${count.toLocaleString()} ${owing ? 'owing money' : 'students'}${query ? ' matching your search' : ''}`}
        actions={
          <Button variant="contained" startIcon={<PersonAddIcon />} onClick={() => setCreating(true)}>
            New student
          </Button>
        }
      />
      <Paper variant="outlined" sx={{ mb: 2, p: 2 }}>
        <Stack sx={{ alignItems: 'center' }} direction="row" spacing={2}>
          <TextField
            placeholder="Search by name, phone, TRN or receipt number"
            value={q}
            autoFocus
            onChange={(e) => setQ(e.target.value)}
            slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon color="primary" /></InputAdornment> } }}
          />
          <FormControlLabel sx={{ whiteSpace: 'nowrap' }} control={<Switch checked={owing} onChange={(e) => setOwing(e.target.checked)} />} label="Only students who owe money" />
        </Stack>
      </Paper>
      <Paper variant="outlined">
        <DataTable<StudentSummaryDTO>
          id="students"
          source={{ queryKey: ['students', 'table'], path: '/api/students', params: { q: query, withBalance: owing ? 'true' : undefined } }}
          onData={(d) => setCount(d.total)}
          rowKey={(s) => s.id}
          onRowClick={(s) => nav(`/students/${s.id}`)}
          emptyText="No students found."
          columns={[
            {
              key: 'fullName',
              label: 'Name',
              filter: 'text',
              render: (s) => (
                <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center' }}>
                  <InitialsAvatar name={s.fullName} size={32} />
                  <Typography variant="body2" sx={{ fontWeight: 500 }}>
                    {s.fullName}
                  </Typography>
                </Stack>
              ),
            },
            { key: 'phone', label: 'Phone', filter: 'text', nowrap: true },
            { key: 'trn', label: 'TRN', filter: 'text', nowrap: true },
            { key: 'courses', label: 'Course(s)', filter: 'text' },
            { key: 'totalFee', label: 'Fees', filter: 'number', align: 'right', nowrap: true, render: (s) => mk(s.totalFee) },
            {
              key: 'balance',
              label: 'Balance',
              align: 'right',
              filter: { options: [{ value: 'positive', label: 'Owes money' }, { value: 'zero', label: 'Paid' }, { value: 'negative', label: 'In credit' }] },
              render: (s) => <BalanceChip balance={s.balance} />,
            },
          ]}
        />
      </Paper>
      <NewStudentDialog open={creating} onClose={() => setCreating(false)} />
    </>
  );
}

export interface StudentFormValues {
  fullName: string;
  phone: string;
  trn: string;
  notes: string;
}

/** Edit an existing student's details. */
export function StudentFormDialog({
  open,
  title,
  initial,
  submitLabel,
  busy,
  onClose,
  onSubmit,
}: {
  open: boolean;
  title: string;
  initial: StudentFormValues;
  submitLabel: string;
  busy: boolean;
  onClose: () => void;
  onSubmit: (v: StudentFormValues) => void;
}) {
  const [f, setF] = useState(initial);
  useUnsavedChanges(open && JSON.stringify(f) !== JSON.stringify(initial), `${title} (not saved yet)`);
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm" slotProps={{ transition: { onEnter: () => setF(initial) } }}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(f);
        }}
      >
        <DialogTitle>{title}</DialogTitle>
        <DialogContent>
          <StudentFields f={f} setF={setF} />
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="contained" disabled={busy || !f.fullName.trim()}>
            {submitLabel}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

function StudentFields({ f, setF }: { f: StudentFormValues; setF: (v: StudentFormValues) => void }) {
  return (
    <Stack spacing={2}>
      <TextField label="Full name" required autoFocus value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} />
      <Stack direction="row" spacing={2}>
        <TextField label="Phone" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        <TextField label="TRN" helperText="Traffic Register Number" value={f.trn} onChange={(e) => setF({ ...f, trn: e.target.value })} />
      </Stack>
      <TextField label="Notes" multiline minRows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
    </Stack>
  );
}

/**
 * New student: details plus the course they are joining (and its fee). After saving, the student's
 * account statement opens so the account can be checked, printed, or the first payment taken.
 */
function NewStudentDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const nav = useNavigate();
  const empty = { fullName: '', phone: '', trn: '', notes: '' };
  const [f, setF] = useState<StudentFormValues>(empty);
  const { data: courses } = useApi<CourseDTO[]>(['courses'], '/api/courses');
  const [course, setCourse] = useState<CourseDTO | null>(null);
  const [fee, setFee] = useState<number | ''>('');
  const [reason, setReason] = useState('');
  const [date, setDate] = useState(today());
  const [openStatement, setOpenStatement] = useState(true);
  const [busy, setBusy] = useState(false);
  useEffect(() => setFee(course?.currentPrice ?? ''), [course]);
  const changedFee = !!course && fee !== '' && fee !== course.currentPrice;
  useUnsavedChanges(open && (!!f.fullName.trim() || !!course), 'New student (not saved yet)');

  const reset = () => {
    setF(empty);
    setCourse(null);
    setFee('');
    setReason('');
    setDate(today());
  };

  const save = async () => {
    setBusy(true);
    try {
      const s = await api<StudentDetailDTO>('/api/students', { method: 'POST', body: f, busy: 'Saving the new student…' });
      if (course) {
        await api(`/api/students/${s.id}/enrolments`, {
          method: 'POST',
          body: { courseTypeId: course.id, agreedFee: fee === '' ? undefined : fee, feeReason: changedFee ? reason : undefined, enrolDate: date },
          busy: 'Opening the student account…',
        });
      }
      queryClient.invalidateQueries({ queryKey: ['students'] });
      notifyOk(course ? `${s.fullName} registered for ${course.name}` : `${s.fullName} registered`);
      reset();
      onClose();
      if (course && openStatement) nav(`/receipts?tab=statements&student=${s.id}`);
      else nav(`/students/${s.id}${course ? '' : '?enrol=1'}`);
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <DialogTitle>New student</DialogTitle>
        <DialogContent>
          <Stack spacing={2}>
            <StudentFields f={f} setF={setF} />
            <Divider textAlign="left">
              <Typography variant="overline" color="text.secondary">
                Course
              </Typography>
            </Divider>
            <Autocomplete
              options={courses ?? []}
              value={course}
              onChange={(_, v) => setCourse(v)}
              getOptionLabel={(c) => `${c.name}${c.currentPrice !== null ? ` - ${mk(c.currentPrice)}` : ''}`}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              renderInput={(p) => <TextField {...p} label="Course the student is joining" helperText="Opens the student's account with this course fee" />}
            />
            {course && (
              <>
                <Stack direction="row" spacing={2}>
                  <MoneyField label="Course fee" value={fee} onChange={setFee} />
                  <DateField label="Start date" value={date} onChange={(e) => setDate(e.target.value)} />
                </Stack>
                {changedFee && (
                  <TextField label="Reason for a different fee" required={!isAdmin()} value={reason} onChange={(e) => setReason(e.target.value)} />
                )}
                <FormControlLabel
                  control={<Checkbox checked={openStatement} onChange={(e) => setOpenStatement(e.target.checked)} />}
                  label="Open the student's account statement after saving"
                />
              </>
            )}
            {!course && (
              <Alert severity="info" icon={false} sx={{ py: 0 }}>
                <Typography variant="body2">Choose a course to open the student's account now. You can also enrol them later from their page.</Typography>
              </Alert>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => {
              reset();
              onClose();
            }}
          >
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={busy || !f.fullName.trim() || (changedFee && !isAdmin() && !reason.trim())}>
            {course ? (openStatement ? 'Save and open statement' : 'Save') : 'Save student'}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
