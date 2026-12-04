import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/Delete';
import BackupIcon from '@mui/icons-material/Backup';
import DnsIcon from '@mui/icons-material/Dns';
import FolderOpenIcon from '@mui/icons-material/FolderOpen';
import PersonAddIcon from '@mui/icons-material/PersonAdd';
import RestoreIcon from '@mui/icons-material/Restore';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import {
  Alert,
  AlertTitle,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  IconButton,
  MenuItem,
  Radio,
  RadioGroup,
  Stack,
  Tab,
  Tabs,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import { useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { CourseDTO, UserDTO } from '../../shared/api.ts';
import { LICENCE_CLASSES } from '../../shared/courses.ts';
import { DEFAULT_RECEIPT_PAPER, RECEIPT_PAPERS } from '../../shared/paper.ts';
import { LEGAL_DEFAULTS, LEGAL_SETTING_KEY, type LegalDoc } from '../../shared/legal.ts';
import { api, bridge, currentUser, getToken, isPrimary, queryClient, withBusy } from '../api.ts';
import { DataTable } from '../components/DataTable.tsx';
import { ApuleLogo, logoFileToDataUrl, useBranding } from '../components/Logo.tsx';
import { ConfirmDialog, DateField, InitialsAvatar, MoneyField, PageBanner, SectionCard, StatusPill } from '../components/ui.tsx';
import { fmtDateTime, isAdmin, mk, notifyError, notifyOk, today, useApi, useApiMutation } from '../util.tsx';
import { useUnsavedChanges } from '../session.tsx';

// ------------------------------------------------------------------ price list

function PricesSection() {
  const admin = isAdmin();
  const { data } = useApi<CourseDTO[]>(['courses', 'all'], '/api/courses?all=1');
  const [pricing, setPricing] = useState<CourseDTO | null>(null);
  const [creating, setCreating] = useState(false);
  const [removing, setRemoving] = useState<CourseDTO | null>(null);
  const del = useApiMutation<{ id: number }>('DELETE', (b) => `/api/courses/${b.id}`, [['courses']], () => {
    notifyOk(`${removing?.name} deleted`);
    setRemoving(null);
  });
  const toggle = useApiMutation<{ id: number; active: boolean }>('PATCH', (b) => `/api/courses/${b.id}`, [['courses']]);
  // Prices brought over from the old ledger import are flagged until someone sets a confirmed price.
  const { data: history } = useApi<Record<number, string | null>>(['courses', 'labels', (data ?? []).length], data ? '__labels' : null, {
    queryFn: async () => {
      const out: Record<number, string | null> = {};
      await Promise.all((data ?? []).map(async (c) => {
        const h = await api<{ label: string | null; effectiveFrom: string }[]>(`/api/courses/${c.id}/prices`);
        const cur = h.find((p) => p.effectiveFrom <= today());
        out[c.id] = cur?.label ?? null;
      }));
      return out;
    },
  });
  const review = new Set(Object.entries(history ?? {}).filter(([, l]) => l && l.includes('please review')).map(([id]) => Number(id)));
  return (
    <>
      <SectionCard
        title="Courses and prices"
        subtitle="A new price only applies to new enrolments. Students already enrolled keep the fee they agreed to."
        actions={
          admin && (
            <Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreating(true)}>
              New course
            </Button>
          )
        }
      >
        <DataTable<CourseDTO>
          id="courses"
          rows={data ?? []}
          rowKey={(c) => c.id}
          columns={[
            { key: 'name', label: 'Course', filter: 'text', render: (c) => <b style={{ fontWeight: 500 }}>{c.name}</b> },
            { key: 'currentPrice', label: 'Current price', filter: 'number', align: 'right', nowrap: true, render: (c) => mk(c.currentPrice) },
            {
              key: 'status',
              label: 'Status',
              filter: { options: [{ value: 'offered', label: 'Offered' }, { value: 'stopped', label: 'Not offered' }, { value: 'check', label: 'Price to check' }] },
              value: (c) => (review.has(c.id) ? 'check' : c.active ? 'offered' : 'stopped'),
              render: (c) => (
                <Stack direction="row" spacing={1}>
                  {c.active ? <StatusPill tone="success">Offered</StatusPill> : <StatusPill tone="neutral">Not offered</StatusPill>}
                  {review.has(c.id) && <StatusPill tone="warning">Check price</StatusPill>}
                </Stack>
              ),
            },
            {
              key: 'actions',
              label: '',
              align: 'right',
              render: (c) => (
                <Stack sx={{ justifyContent: 'flex-end' }} direction="row" spacing={1}>
                  <Button size="small" onClick={() => setPricing(c)}>
                    {admin ? 'Prices' : 'Price history'}
                  </Button>
                  {admin && (
                    <Button size="small" color="inherit" onClick={() => toggle.mutate({ id: c.id, active: !c.active })}>
                      {c.active ? 'Stop offering' : 'Offer again'}
                    </Button>
                  )}
                  {admin && (
                    <Tooltip title="Delete course">
                      <IconButton size="small" color="error" aria-label={`Delete ${c.name}`} onClick={() => setRemoving(c)}>
                        <DeleteOutlineIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  )}
                </Stack>
              ),
            },
          ]}
        />
      </SectionCard>
      {pricing && <PriceDialog course={pricing} onClose={() => setPricing(null)} />}
      <ConfirmDialog
        open={!!removing}
        title={`Delete ${removing?.name ?? 'course'}?`}
        busy={del.isPending}
        onConfirm={() => del.mutate({ id: removing!.id })}
        onClose={() => setRemoving(null)}
      >
        The course and its price history are removed. This is only possible if no student has ever been enrolled on it; otherwise use
        "Stop offering", which hides it from new enrolments but keeps the students' records.
      </ConfirmDialog>
      <NewCourseDialog open={creating} onClose={() => setCreating(false)} />
    </>
  );
}

function PriceDialog({ course, onClose }: { course: CourseDTO; onClose: () => void }) {
  const { data } = useApi<any[]>(['courses', 'prices', course.id], `/api/courses/${course.id}/prices`);
  const [amount, setAmount] = useState<number | ''>('');
  const [from, setFrom] = useState(today());
  const add = useApiMutation<object>('POST', `/api/courses/${course.id}/prices`, [['courses']], () => {
    setAmount('');
    notifyOk('Price saved');
  });
  const [removing, setRemoving] = useState<any | null>(null);
  const del = useApiMutation<{ id: number }>('DELETE', (b) => `/api/prices/${b.id}`, [['courses']], () => {
    notifyOk('Price deleted');
    setRemoving(null);
  });
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="md">
      <DialogTitle>Prices - {course.name}</DialogTitle>
      <DialogContent>
        {isAdmin() && (
          <Stack direction="row" spacing={2} sx={{ alignItems: 'center', mb: 2 }}>
            <MoneyField label="New price" autoFocus value={amount} onChange={setAmount} />
            <DateField label="Starting from" value={from} onChange={(e) => setFrom(e.target.value)} />
            <Button variant="contained" sx={{ flexShrink: 0 }} disabled={amount === '' || add.isPending} onClick={() => add.mutate({ amount, effectiveFrom: from })}>
              Save price
            </Button>
          </Stack>
        )}
        <DataTable<any>
          id="price-history"
          rows={data ?? []}
          rowKey={(p) => p.id}
          columns={[
            { key: 'effectiveFrom', label: 'From', filter: 'date', nowrap: true },
            { key: 'amount', label: 'Price', filter: 'number', align: 'right', render: (p) => mk(p.amount) },
            { key: 'label', label: 'Note', filter: 'text', render: (p) => p.label ?? '' },
            ...(isAdmin()
              ? [
                  {
                    key: 'del',
                    label: '',
                    align: 'right' as const,
                    render: (p: any) => (
                      <Tooltip title="Delete this price (for example a typing mistake)">
                        <IconButton size="small" color="error" aria-label="Delete price" onClick={() => setRemoving(p)}>
                          <DeleteOutlineIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    ),
                  },
                ]
              : []),
          ]}
        />
        <ConfirmDialog
          open={!!removing}
          title="Delete this price?"
          busy={del.isPending}
          onConfirm={() => del.mutate({ id: removing!.id })}
          onClose={() => setRemoving(null)}
        >
          {removing && `${mk(removing.amount)} from ${removing.effectiveFrom} is removed from the price history. `}
          Students already enrolled keep the fee they agreed to. A course must keep at least one price.
        </ConfirmDialog>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  );
}

function NewCourseDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [f, setF] = useState<{ licenceClass: string; days: string; name: string; price: number | '' }>({ licenceClass: 'B', days: '', name: '', price: '' });
  const m = useApiMutation<object>('POST', '/api/courses', [['courses']], onClose);
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>New course</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <TextField select label="Licence class / type" value={f.licenceClass} onChange={(e) => setF({ ...f, licenceClass: e.target.value })}>
            {LICENCE_CLASSES.map((c) => (
              <MenuItem key={c} value={c}>
                {c.replace('_', ' ')}
              </MenuItem>
            ))}
          </TextField>
          <TextField label="Duration (days)" helperText="Leave empty if not applicable" value={f.days} onChange={(e) => setF({ ...f, days: e.target.value.replace(/\D/g, '') })} />
          <TextField label="Name (optional)" placeholder="e.g. B - 30 days" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <MoneyField label="Price" value={f.price} onChange={(v) => setF({ ...f, price: v })} />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose}>Cancel</Button>
        <Button
          variant="contained"
          disabled={f.price === '' || m.isPending}
          onClick={() => m.mutate({ licenceClass: f.licenceClass, durationDays: f.days === '' ? null : Number(f.days), name: f.name || undefined, price: f.price })}
        >
          Create course
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// ------------------------------------------------------------------ users

function UsersSection() {
  const { data } = useApi<UserDTO[]>(['users'], '/api/users');
  const [editing, setEditing] = useState<UserDTO | 'new' | null>(null);
  const [removing, setRemoving] = useState<UserDTO | null>(null);
  const del = useApiMutation<{ id: number }, { deleted: boolean }>('DELETE', (b) => `/api/users/${b.id}`, [['users']], (r) => {
    notifyOk(r.deleted ? `${removing?.fullName} was deleted` : `${removing?.fullName} was removed. They can no longer log in; their name stays on the receipts and records they made.`);
    setRemoving(null);
  });
  const me = currentUser()?.id;
  return (
    <>
      <SectionCard
        title="Staff accounts"
        subtitle="Administrators can change prices, fees and users, void entries, record refunds and manage backups. Clerks register students and record payments."
        actions={
          <Button variant="contained" startIcon={<PersonAddIcon />} onClick={() => setEditing('new')}>
            Add user
          </Button>
        }
      >
        <DataTable<UserDTO>
          id="users"
          rows={data ?? []}
          rowKey={(u) => u.id}
          columns={[
            {
              key: 'fullName',
              label: 'Name',
              filter: 'text',
              render: (u) => (
                <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center' }}>
                  <InitialsAvatar name={u.fullName} size={32} />
                  <Typography variant="body2" sx={{ fontWeight: 500 }}>
                    {u.fullName}
                  </Typography>
                </Stack>
              ),
            },
            { key: 'username', label: 'Username', filter: 'text' },
            {
              key: 'role',
              label: 'Role',
              filter: { options: [{ value: 'ADMIN', label: 'Administrator' }, { value: 'CLERK', label: 'Clerk' }] },
              render: (u) => (u.role === 'ADMIN' ? <StatusPill tone="info" dot={false}>Administrator</StatusPill> : <StatusPill tone="neutral" dot={false}>Clerk</StatusPill>),
            },
            {
              key: 'active',
              label: 'Status',
              filter: { options: [{ value: 'true', label: 'Active' }, { value: 'false', label: 'Disabled' }] },
              value: (u) => String(u.active),
              render: (u) => (u.active ? <StatusPill tone="success">Active</StatusPill> : <StatusPill tone="neutral">Disabled</StatusPill>),
            },
            {
              key: 'edit',
              label: '',
              align: 'right',
              render: (u) => (
                <Stack direction="row" spacing={0.5} sx={{ justifyContent: 'flex-end', alignItems: 'center' }}>
                  <Button size="small" onClick={() => setEditing(u)}>
                    Edit
                  </Button>
                  <Tooltip title={u.id === me ? "You can't remove your own account" : 'Remove user'}>
                    <span>
                      <IconButton size="small" color="error" aria-label={`Remove ${u.fullName}`} disabled={u.id === me} onClick={() => setRemoving(u)}>
                        <DeleteOutlineIcon fontSize="small" />
                      </IconButton>
                    </span>
                  </Tooltip>
                </Stack>
              ),
            },
          ]}
        />
      </SectionCard>
      {editing && <UserDialog user={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={!!removing}
        title={`Remove ${removing?.fullName ?? 'user'}?`}
        confirmLabel="Remove user"
        busy={del.isPending}
        onConfirm={() => del.mutate({ id: removing!.id })}
        onClose={() => setRemoving(null)}
      >
        They will no longer be able to log in, and the account disappears from this list. If they have recorded anything (students,
        payments, receipts), their name stays on those records and in the activity log. Their username can be given to someone new.
      </ConfirmDialog>
    </>
  );
}

function UserDialog({ user, onClose }: { user: UserDTO | null; onClose: () => void }) {
  const [f, setF] = useState({ username: user?.username ?? '', fullName: user?.fullName ?? '', role: user?.role ?? 'CLERK', active: user?.active ?? true, password: '' });
  const create = useApiMutation<object>('POST', '/api/users', [['users']], onClose);
  const update = useApiMutation<object>('PATCH', `/api/users/${user?.id}`, [['users']], onClose);
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>{user ? `Edit ${user.fullName}` : 'Add user'}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <TextField label="Full name" autoFocus value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} />
          <TextField label="Username" disabled={!!user} value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} />
          <TextField select label="Role" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as 'CLERK' | 'ADMIN' })}>
            <MenuItem value="CLERK">Clerk</MenuItem>
            <MenuItem value="ADMIN">Administrator</MenuItem>
          </TextField>
          <TextField
            label={user ? 'New password' : 'Password'}
            type="password"
            helperText={user ? 'Leave empty to keep the current password' : 'At least 6 characters'}
            value={f.password}
            onChange={(e) => setF({ ...f, password: e.target.value })}
          />
          {user && <FormControlLabel control={<Switch checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />} label="Account active" />}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose}>Cancel</Button>
        <Button
          variant="contained"
          disabled={create.isPending || update.isPending}
          onClick={() =>
            user
              ? update.mutate({ fullName: f.fullName, role: f.role, active: f.active, ...(f.password ? { password: f.password } : {}) })
              : create.mutate({ username: f.username, fullName: f.fullName, role: f.role, password: f.password })
          }
        >
          Save
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// ------------------------------------------------------------------ audit log

/** Activity log (Settings → Activity log): every change made in the system, newest first. */
function AuditSection() {
  const [total, setTotal] = useState<number | null>(null);
  return (
    <SectionCard noPadding title="Activity log" subtitle={total === null ? 'Every change made in the system, newest first' : `${total.toLocaleString()} entries · every change made in the system, newest first`}>
      <DataTable<any>
        id="audit"
        source={{ queryKey: ['audit'], path: '/api/audit' }}
        onData={(d) => setTotal(d.total)}
        rowKey={(a) => a.id}
        columns={[
          { key: 'at', label: 'When', filter: 'date', nowrap: true, render: (a) => fmtDateTime(a.at) },
          { key: 'userName', label: 'Who', filter: 'text', nowrap: true },
          { key: 'what', label: 'Action', filter: 'text', nowrap: true },
          {
            key: 'afterJson',
            label: 'Details',
            filter: 'text',
            render: (a) => <Box component="span" sx={{ fontFamily: 'monospace', fontSize: 12, wordBreak: 'break-all' }}>{a.afterJson ?? ''}</Box>,
          },
        ]}
      />
    </SectionCard>
  );
}

// ------------------------------------------------------------------ settings, backups, import

const SETTINGS_TABS = [
  { value: 'general', label: 'General' },
  { value: 'prices', label: 'Courses & prices' },
  { value: 'users', label: 'Users' },
  { value: 'printouts', label: 'Printouts' },
  { value: 'audit', label: 'Activity log' },
  { value: 'data', label: 'Backups & data' },
  ...(isPrimary ? [{ value: 'network', label: 'Network' }] : []),
];

export function SettingsPage() {
  const [params, setParams] = useSearchParams();
  const tab = SETTINGS_TABS.some((t) => t.value === params.get('tab')) ? params.get('tab')! : 'general';
  const label = SETTINGS_TABS.find((t) => t.value === tab)!.label;
  return (
    <>
      <PageBanner
        title="Settings"
        crumbs={[{ label: 'Settings', to: '/settings' }, { label }]}
        subtitle={isPrimary ? 'This computer is the APULE Server' : 'Settings are shared by every computer in the office'}
      />
      <Box sx={{ borderBottom: 1, borderColor: 'divider', mb: 3 }}>
        <Tabs value={tab} onChange={(_, v) => setParams(v === 'general' ? {} : { tab: v })}>
          {SETTINGS_TABS.map((t) => (
            <Tab key={t.value} value={t.value} label={t.label} />
          ))}
        </Tabs>
      </Box>
      {tab === 'general' && (
        <>
          <SchoolSettings />
          <LogoSettings />
        </>
      )}
      {tab === 'printouts' && <PrintoutSettings />}
      {tab === 'audit' && <AuditSection />}
      {tab === 'prices' && <PricesSection />}
      {tab === 'users' && <UsersSection />}
      {tab === 'data' &&
        (isPrimary && bridge ? (
          <>
            <Backups />
            <ImportOldLedger />
          </>
        ) : (
          <Alert severity="info">Backups and importing the old Excel ledger are done on the APULE Server computer.</Alert>
        ))}
      {tab === 'network' && isPrimary && bridge && <ServerInfo />}
    </>
  );
}

/** Settings → General: the school's own logo, used in the app, on receipts, statements, reports and demand notices. */
function LogoSettings() {
  const brand = useBranding();
  const [busy, setBusy] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const upload = async (logo: string | null) => {
    setBusy(true);
    try {
      await api('/api/branding/logo', { method: 'PUT', body: { logo } });
      await queryClient.invalidateQueries({ queryKey: ['settings'] });
      notifyOk(logo ? 'Logo uploaded. It now shows on every computer and printout.' : 'Back to the APULE logo');
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <SectionCard title="School logo" subtitle="Shown in the app and printed on receipts, statements, reports and demand notices">
      <Stack direction="row" spacing={3} sx={{ alignItems: 'center' }}>
        <Box sx={{ p: 1.5, border: '1px dashed', borderColor: 'divider', borderRadius: 2, bgcolor: '#F8F9FC' }}>
          <ApuleLogo size={112} variant="blue" />
        </Box>
        <Box>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5, maxWidth: 520 }}>
            {brand?.logo
              ? 'Your uploaded logo is in use.'
              : 'The built-in APULE logo is in use.'}{' '}
            Upload a PNG, JPG, WEBP or SVG picture. A square picture with a transparent or white background works best; large pictures are shrunk to 512 pixels.
          </Typography>
          <Stack direction="row" spacing={1}>
            <Button variant="contained" startIcon={<UploadFileIcon />} disabled={busy} onClick={() => input.current?.click()}>
              {brand?.logo ? 'Change logo' : 'Upload logo'}
            </Button>
            {brand?.logo && (
              <Button color="error" disabled={busy} onClick={() => setConfirmReset(true)}>
                Use the APULE logo
              </Button>
            )}
          </Stack>
          <input
            ref={input}
            type="file"
            hidden
            accept="image/png,image/jpeg,image/webp,image/svg+xml"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              if (file.size > 5_000_000) return notifyError(new Error('That picture is larger than 5 MB. Choose a smaller one.'));
              try {
                await upload(await logoFileToDataUrl(file));
              } catch (err) {
                notifyError(err);
              }
            }}
          />
        </Box>
      </Stack>
      <ConfirmDialog
        open={confirmReset}
        title="Remove the uploaded logo?"
        confirmLabel="Remove logo"
        onClose={() => setConfirmReset(false)}
        onConfirm={() => {
          setConfirmReset(false);
          void upload(null);
        }}
      >
        APULE will go back to its built-in steering-wheel logo on every computer and printout.
      </ConfirmDialog>
    </SectionCard>
  );
}

function SchoolSettings() {
  const { data } = useApi<Record<string, string>>(['settings'], '/api/settings');
  const [f, setF] = useState<Record<string, string> | null>(null);
  const v = f ?? data ?? {};
  useUnsavedChanges(f !== null, 'Settings changes (not saved yet)');
  const save = useApiMutation<object>('PUT', '/api/settings', [['settings']], () => {
    setF(null);
    notifyOk('Saved');
  });
  return (
    <SectionCard title="School details and reminders" actions={<Button variant="contained" disabled={!f || save.isPending} onClick={() => save.mutate(v)}>Save</Button>}>
      <Stack spacing={2}>
        {[
          ['school_name', 'School name (printed on receipts and reports)'],
          ['school_address', 'Address'],
          ['school_phone', 'Phone'],
        ].map(([k, label]) => (
          <TextField key={k} label={label} value={v[k!] ?? ''} onChange={(e) => setF({ ...v, [k!]: e.target.value })} />
        ))}
        <TextField
          label="Late-payment reminder after (days)"
          helperText="A student who owes money and has paid nothing for this many days appears under Notifications → Late payments"
          sx={{ maxWidth: 420 }}
          placeholder="30"
          value={v.late_after_days ?? ''}
          onChange={(e) => setF({ ...v, late_after_days: e.target.value.replace(/\D/g, '').slice(0, 3) })}
        />
        <TextField
          label="Demand notice: days given to pay"
          helperText="A demand notice asks the student to pay within this many days (1 to 90). The late-payment reminder is put on hold until then."
          sx={{ maxWidth: 420 }}
          placeholder="7"
          value={v.demand_days ?? ''}
          onChange={(e) => setF({ ...v, demand_days: e.target.value.replace(/\D/g, '').slice(0, 2) })}
        />
        <TextField
          label="Log out automatically after (minutes without activity)"
          helperText="Protects student and money records on shared office computers. 0 = never. Applies to every computer."
          sx={{ maxWidth: 420 }}
          placeholder="30"
          value={v.idle_logout_minutes ?? ''}
          onChange={(e) => setF({ ...v, idle_logout_minutes: e.target.value.replace(/\D/g, '').slice(0, 3) })}
        />
      </Stack>
    </SectionCard>
  );
}

/** Settings → Printouts: dot-matrix (ink-saving) or standard style, and the legal notice printed on each document. */
function PrintoutSettings() {
  const { data } = useApi<Record<string, string>>(['settings'], '/api/settings');
  const [f, setF] = useState<Record<string, string> | null>(null);
  const v = f ?? data ?? {};
  useUnsavedChanges(f !== null, 'Settings changes (not saved yet)');
  const save = useApiMutation<object>('PUT', '/api/settings', [['settings']], () => {
    setF(null);
    notifyOk('Saved');
  });
  const docs: { doc: LegalDoc; title: string; help: string }[] = [
    { doc: 'receipt', title: 'Receipts', help: 'Printed under every receipt' },
    { doc: 'statement', title: 'Student statements', help: 'Printed under every statement of account' },
    { doc: 'report', title: 'Weekly report', help: 'Printed under the weekly management report' },
    { doc: 'demand', title: 'Demand notices', help: 'Printed under every demand notice for late payment' },
  ];
  return (
    <>
      <SectionCard
        title="Print style and receipt paper"
        subtitle="Applies to receipts, statements and reports, on paper and when saved as PDF"
        actions={
          <Button variant="contained" disabled={!f || save.isPending} onClick={() => save.mutate(v)}>
            Save
          </Button>
        }
      >
        <RadioGroup value={v.print_style || 'draft'} onChange={(e) => setF({ ...v, print_style: e.target.value })}>
          <FormControlLabel
            value="draft"
            control={<Radio />}
            label={
              <Box>
                <Typography variant="body2" sx={{ fontWeight: 500 }}>
                  Dot-matrix / ink saving (recommended)
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  Plain black typewriter-style text with thin lines. No logos, coloured blocks or charts. Uses the least ink or ribbon.
                </Typography>
              </Box>
            }
          />
          <FormControlLabel
            value="standard"
            control={<Radio />}
            sx={{ mt: 1 }}
            label={
              <Box>
                <Typography variant="body2" sx={{ fontWeight: 500 }}>
                  Standard colour
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  As shown on screen, with the logo, blue headings and charts. For laser or inkjet printers.
                </Typography>
              </Box>
            }
          />
        </RadioGroup>
        <TextField
          select
          label="Receipt paper size"
          value={v.receipt_paper || DEFAULT_RECEIPT_PAPER}
          onChange={(e) => setF({ ...v, receipt_paper: e.target.value })}
          helperText="Receipts are laid out for this paper. Staff can still pick another size when printing a receipt."
          sx={{ mt: 2.5, width: 360 }}
        >
          {RECEIPT_PAPERS.map((p) => (
            <MenuItem key={p.value} value={p.value}>
              {p.label}
              {p.value === DEFAULT_RECEIPT_PAPER ? ' (recommended)' : ''}
            </MenuItem>
          ))}
        </TextField>
      </SectionCard>
      <SectionCard
        title="Legal notices on printouts"
        subtitle="Each document carries its own notice at the bottom for liability purposes. Have your legal adviser check the wording."
        actions={
          <Button variant="contained" disabled={!f || save.isPending} onClick={() => save.mutate(v)}>
            Save
          </Button>
        }
      >
        <Stack spacing={3}>
          {docs.map((d) => {
            const key = LEGAL_SETTING_KEY[d.doc];
            const value = v[key] || LEGAL_DEFAULTS[d.doc];
            return (
              <Box key={d.doc}>
                <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
                  <Box>
                    <Typography variant="subtitle1">{d.title}</Typography>
                    <Typography variant="caption" color="text.secondary">
                      {d.help}
                      {!v[key] && ' · using the default wording'}
                    </Typography>
                  </Box>
                  <Button size="small" disabled={!v[key]} onClick={() => setF({ ...v, [key]: '' })}>
                    Reset to default
                  </Button>
                </Stack>
                <TextField multiline minRows={3} value={value} onChange={(e) => setF({ ...v, [key]: e.target.value.slice(0, 3000) })} helperText={`${value.length} / 3000`} />
              </Box>
            );
          })}
        </Stack>
      </SectionCard>
    </>
  );
}

function ServerInfo() {
  const { data } = useApi<any>(['server-info'], null, { queryFn: () => bridge!.serverInfo(), enabled: true });
  if (!data) return null;
  return (
    <SectionCard title="Network">
      <Stack sx={{ alignItems: 'center' }} direction="row" spacing={2}>
        <DnsIcon color="primary" sx={{ fontSize: 48 }} />
        <Box>
          <Typography variant="body2" color="text.secondary">
            Other computers connect to this server by its name:
          </Typography>
          <Typography variant="h5" color="primary" sx={{ fontFamily: 'monospace' }}>
            {data.hostname}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            Current address {data.lan.map((a: any) => `${a.address} (${a.name})`).join(', ') || 'none'} · port {data.port}. The name keeps working even if
            the router gives this computer a new address.
          </Typography>
        </Box>
      </Stack>
      <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 1.5 }}>
        Data is stored in <code>{data.dataDir}</code>.
      </Typography>
    </SectionCard>
  );
}

function Backups() {
  const { data } = useApi<any>(['backups'], '/api/backups');
  const run = useApiMutation<void>('POST', '/api/backups', [['backups']], () => notifyOk('Backup made'));
  const token = getToken()!;
  return (
    <SectionCard
      title="Backups"
      actions={
        <>
          <Button startIcon={<FolderOpenIcon />} onClick={() => data?.dir && bridge!.openPath(token, data.dir)}>
            Open folder
          </Button>
          <Button
            onClick={async () => {
              try {
                if (await bridge!.chooseBackupDir(token)) queryClient.invalidateQueries({ queryKey: ['backups'] });
              } catch (e) {
                notifyError(e);
              }
            }}
          >
            Change folder
          </Button>
          <Button variant="contained" startIcon={<BackupIcon />} disabled={run.isPending} onClick={() => run.mutate()}>
            Back up now
          </Button>
        </>
      }
    >
      <Typography variant="body2" color="text.secondary">
        A backup is made automatically once a day while the server is running; the last 30 are kept in <code>{data?.dir}</code>. For extra safety,
        choose a folder on a USB drive or a cloud-synced folder (e.g. OneDrive).
      </Typography>
      <Table size="small" sx={{ mt: 1 }}>
        <TableBody>
          {data?.backups.slice(0, 10).map((b: any) => (
            <TableRow key={b.file} hover>
              <TableCell>{new Date(b.createdAt).toLocaleString()}</TableCell>
              <TableCell>{(b.size / 1024 / 1024).toFixed(1)} MB</TableCell>
              <TableCell align="right">
                <Button
                  size="small"
                  color="error"
                  startIcon={<RestoreIcon />}
                  onClick={async () => {
                    try {
                      if (await withBusy('Restoring the backup…', () => bridge!.restoreBackup(token, b.file))) {
                        notifyOk('Backup restored');
                        queryClient.invalidateQueries();
                      }
                    } catch (e) {
                      notifyError(e);
                    }
                  }}
                >
                  Restore…
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </SectionCard>
  );
}

function ImportOldLedger() {
  const { data: students } = useApi<{ total: number }>(['students', 'count'], '/api/students?limit=1');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Awaited<ReturnType<NonNullable<typeof bridge>['importWorkbook']>>>(null);
  if (!students || (students.total > 0 && !result)) return null;
  return (
    <SectionCard title="Import the old Excel ledger">
      {result ? (
        <Stack spacing={2}>
          <Alert severity="success">
            <AlertTitle>Import finished</AlertTitle>
            {result.summary.studentsImported.toLocaleString()} students and {result.summary.transactions.toLocaleString()} payments imported. Outstanding
            balances total {mk(result.summary.totals.computedBalance)}. New receipts will start at number {result.summary.nextReceiptNo}.
          </Alert>
          <Typography variant="body2">
            {result.issues} rows need a human look (unclear amounts, overpayments, balances typed by hand, receipt-number typos) and {result.duplicates}{' '}
            people may appear more than once. They are listed in the report.
          </Typography>
          <Button variant="contained" sx={{ alignSelf: 'flex-start' }} onClick={() => bridge!.openPath(getToken()!, result.reportPath)}>
            Open import report
          </Button>
        </Stack>
      ) : (
        <Stack spacing={2}>
          <Typography variant="body2">
            Bring in all students, fees and payments from <b>RECEIPT BOOK-BALANCES CHECK.xlsx</b>. This can only be done once, while the ledger is empty. A
            backup is made first.
          </Typography>
          <Stack sx={{ alignItems: 'center' }} direction="row" spacing={2}>
            <TextField label="Workbook password" type="password" sx={{ maxWidth: 260 }} value={password} onChange={(e) => setPassword(e.target.value)} />
            <Button
              variant="contained"
              startIcon={<UploadFileIcon />}
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const r = await withBusy('Importing the old ledger… this can take a minute', () => bridge!.importWorkbook(getToken()!, password));
                  if (r) {
                    setResult(r);
                    queryClient.invalidateQueries();
                  }
                } catch (e) {
                  notifyError(new Error(String((e as Error).message).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')));
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? 'Importing…' : 'Choose workbook and import…'}
            </Button>
          </Stack>
        </Stack>
      )}
    </SectionCard>
  );
}

