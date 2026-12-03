import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import FileDownloadIcon from '@mui/icons-material/FileDownload';
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf';
import PrintIcon from '@mui/icons-material/Print';
import {
  Chip,
  Link,
  Alert,
  Box,
  Button,
  IconButton,
  LinearProgress,
  Paper,
  Stack,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tabs,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { WeeklyReport } from '../../server/services/weekly.ts';
import { bridge, download, withBusy } from '../api.ts';
import { DateField, PageBanner, PrintArea, SectionCard, StatTile } from '../components/ui.tsx';
import { BarChart, ColumnChart, compactMK } from '../components/charts.tsx';
import { DataTable } from '../components/DataTable.tsx';
import { usePrintSettings } from '../components/PrintSupport.tsx';
import { WeeklyReportDoc } from '../components/WeeklyReportDoc.tsx';
import { openDemandNotices } from '../components/DemandNotice.tsx';
import type { DemandNoticeDTO, DemandRegisterRow } from '../../server/services/demand.ts';
import { api } from '../api.ts';
import { firstOfMonth, fmtDate, mk, notifyError, notifyOk, today, useApi } from '../util.tsx';

function Range({ from, to, setFrom, setTo }: { from: string; to: string; setFrom: (s: string) => void; setTo: (s: string) => void }) {
  return (
    <Stack direction="row" spacing={2} sx={{ width: 360 }}>
      <DateField label="From" value={from} onChange={(e) => setFrom(e.target.value)} />
      <DateField label="To" value={to} onChange={(e) => setTo(e.target.value)} />
    </Stack>
  );
}

function ExportButton({ path, label = 'Export to Excel', variant = 'outlined' }: { path: string; label?: string; variant?: 'outlined' | 'contained' }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant={variant}
      startIcon={<FileDownloadIcon />}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await download(path);
        } catch (e) {
          notifyError(e);
        } finally {
          setBusy(false);
        }
      }}
    >
      {label}
    </Button>
  );
}

// -------------------------------------------------------------- weekly report

const iso = (d: Date) => d.toISOString().slice(0, 10);
function mondayOf(dateIso: string) {
  const d = new Date(dateIso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return iso(d);
}
function shift(dateIso: string, days: number) {
  const d = new Date(dateIso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return iso(d);
}

function Weekly() {
  const { draft } = usePrintSettings();
  const [week, setWeek] = useState(() => mondayOf(today()));
  const { data, isFetching, error } = useApi<WeeklyReport>(['reports', 'weekly', week], `/api/reports/weekly?from=${week}`);
  const isCurrent = week === mondayOf(today());
  const savePdf = async () => {
    if (!data) return;
    try {
      const path = await withBusy('Creating the PDF…', () => bridge!.savePdf(`APULE weekly report ${data.period.from} to ${data.period.to}.pdf`));
      if (path) notifyOk(`Saved ${path}`);
    } catch (e) {
      notifyError(e);
    }
  };
  return (
    <>
      <Paper sx={{ p: 2, mb: 2 }}>
        <Stack sx={{ alignItems: 'center' }} direction="row" spacing={2}>
          <IconButton onClick={() => setWeek(shift(week, -7))} aria-label="Previous week">
            <ChevronLeftIcon />
          </IconButton>
          <Box sx={{ minWidth: 260, textAlign: 'center' }}>
            <Typography variant="overline" color="primary">
              {isCurrent ? 'This week (so far)' : 'Week'}
            </Typography>
            <Typography variant="h6">
              {fmtDate(week)} - {fmtDate(shift(week, 6))}
            </Typography>
          </Box>
          <IconButton onClick={() => setWeek(shift(week, 7))} disabled={isCurrent} aria-label="Next week">
            <ChevronRightIcon />
          </IconButton>
          <Box sx={{ width: 170 }}>
            <DateField label="Any day in the week" value={week} onChange={(e) => e.target.value && setWeek(mondayOf(e.target.value))} />
          </Box>
          <Box sx={{ flex: 1 }} />
          {bridge && (
            <Button variant="contained" startIcon={<PictureAsPdfIcon />} disabled={!data || isFetching} onClick={savePdf}>
              Save as PDF
            </Button>
          )}
          <Button variant="outlined" startIcon={<PrintIcon />} disabled={!data} onClick={() => window.print()}>
            Print
          </Button>
        </Stack>
      </Paper>
      {error && <Alert severity="error">{(error as Error).message}</Alert>}
      <Box sx={{ height: 4 }}>{isFetching && <LinearProgress />}</Box>
      {data && (
        <>
          <Paper elevation={3} className={draft ? 'paper-sheet dot-matrix' : 'paper-sheet'} sx={{ p: 4, maxWidth: 900, mx: 'auto', mb: 4 }}>
            <div className={draft ? 'draft' : undefined}>
              <WeeklyReportDoc w={data} />
            </div>
          </Paper>
          <PrintArea>
            <WeeklyReportDoc w={data} />
          </PrintArea>
        </>
      )}
    </>
  );
}

// -------------------------------------------------------------- other tabs

function Takings() {
  const [from, setFrom] = useState(firstOfMonth());
  const [to, setTo] = useState(today());
  const [groupBy, setGroupBy] = useState<'day' | 'month'>('day');
  const qs = new URLSearchParams({ from, to, groupBy }).toString();
  const { data } = useApi<any>(['reports', 'takings', qs], `/api/reports/takings?${qs}`);
  const t = data?.totals;
  return (
    <>
      <Paper sx={{ p: 2, mb: 2 }}>
        <Stack sx={{ alignItems: 'center', justifyContent: 'space-between' }} direction="row" spacing={2}>
          <Stack sx={{ alignItems: 'center' }} direction="row" spacing={2}>
            <Range from={from} to={to} setFrom={setFrom} setTo={setTo} />
            <ToggleButtonGroup size="small" color="primary" exclusive value={groupBy} onChange={(_, v) => v && setGroupBy(v)}>
              <ToggleButton value="day">By day</ToggleButton>
              <ToggleButton value="month">By month</ToggleButton>
            </ToggleButtonGroup>
          </Stack>
          <ExportButton path={`/api/export/takings?${qs}`} />
        </Stack>
      </Paper>
      {t && (
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 2, mb: 2 }}>
          <StatTile label="Money received" value={mk(t.cashIn)} color="#2E7D32" />
          <StatTile label="Course payments" value={mk(t.payments)} />
          <StatTile label="RTD fees" value={mk(t.rtdFees)} />
          <StatTile label="Discounts given" value={mk(t.discounts)} color="#EF6C00" />
        </Box>
      )}
      {data?.rows.length > 0 && (
        <SectionCard title={`Money received ${groupBy === 'day' ? 'per day' : 'per month'}`}>
          <ColumnChart
            series={['Course payments', 'RTD fees']}
            data={data.rows.map((r: any) => ({
              label: groupBy === 'day' ? fmtDate(r.period) : monthLabel(r.period),
              tick: groupBy === 'day' ? r.period.slice(8) + '/' + r.period.slice(5, 7) : monthLabel(r.period, true),
              values: [r.payments - r.refunds, r.rtdFees],
            }))}
          />
        </SectionCard>
      )}
      <SectionCard noPadding title={groupBy === 'day' ? 'By day' : 'By month'} subtitle={data && !data.rows.length ? 'Nothing recorded in this period. Most entries imported from the old ledger have no date and are not included.' : undefined}>
        <DataTable<any>
          id="takings"
          rows={data?.rows ?? []}
          rowKey={(r) => r.period}
          columns={[
            { key: 'period', label: groupBy === 'day' ? 'Day' : 'Month', filter: 'date', nowrap: true },
            { key: 'payments', label: 'Payments', filter: 'number', align: 'right', render: (r) => mk(r.payments) },
            { key: 'rtdFees', label: 'RTD fees', filter: 'number', align: 'right', render: (r) => mk(r.rtdFees) },
            { key: 'refunds', label: 'Refunds', filter: 'number', align: 'right', render: (r) => mk(r.refunds) },
            { key: 'cashIn', label: 'Received', filter: 'number', align: 'right', render: (r) => <b>{mk(r.cashIn)}</b> },
            { key: 'discounts', label: 'Discounts', filter: 'number', align: 'right', render: (r) => mk(r.discounts) },
          ]}
        />
      </SectionCard>
      {data?.byUser.length > 0 && (
        <SectionCard noPadding title="By staff member">
          <DataTable<any>
            id="takings-by-user"
            rows={data.byUser}
            rowKey={(u) => u.userName}
            columns={[
              { key: 'userName', label: 'Staff member', filter: 'text' },
              { key: 'count', label: 'Entries', filter: 'number', align: 'right' },
              { key: 'cashIn', label: 'Received', filter: 'number', align: 'right', render: (u) => <b>{mk(u.cashIn)}</b> },
            ]}
          />
        </SectionCard>
      )}
    </>
  );
}

function Outstanding() {
  const nav = useNavigate();
  const [summary, setSummary] = useState<{ count: number; total: number } | null>(null);
  const { data: ov } = useApi<Overview>(['reports', 'overview'], '/api/reports/overview');
  return (
    <>
      {ov && ov.outstandingByCourse.length > 0 && (
        <SectionCard title="Owed, by course">
          <BarChart data={ov.outstandingByCourse.map((c) => ({ label: c.courseName, value: c.balance, note: `${c.students} student${c.students === 1 ? '' : 's'}` }))} />
        </SectionCard>
      )}
      <SectionCard
        noPadding
        title={summary ? `${summary.count.toLocaleString()} students owe a total of ${mk(summary.total)}` : 'Outstanding balances'}
        subtitle="Filters narrow the list and the total"
        actions={<ExportButton path="/api/export/outstanding" />}
      >
        <DataTable<any>
          id="outstanding"
          source={{ queryKey: ['reports', 'outstanding'], path: '/api/reports/outstanding' }}
          onData={(d) => setSummary({ count: d.count, total: d.total })}
          rowKey={(r) => r.studentId}
          onRowClick={(r) => nav(`/students/${r.studentId}`)}
          columns={[
            { key: 'fullName', label: 'Name', filter: 'text' },
            { key: 'phone', label: 'Phone', filter: 'text', nowrap: true },
            { key: 'courses', label: 'Course(s)', filter: 'text' },
            { key: 'totalFee', label: 'Fees', filter: 'number', align: 'right', nowrap: true, render: (r) => mk(r.totalFee) },
            { key: 'balance', label: 'Balance', filter: 'number', align: 'right', nowrap: true, render: (r) => <Box component="span" sx={{ color: 'error.main', fontWeight: 500 }}>{mk(r.balance)}</Box> },
            { key: 'lastPayment', label: 'Last payment', filter: 'date', nowrap: true, render: (r) => r.lastPayment ?? '-' },
          ]}
        />
      </SectionCard>
    </>
  );
}

/** Every demand notice issued, with what the student owes now: paid, waiting, or past the due date. */
function DemandRegister() {
  const nav = useNavigate();
  const [summary, setSummary] = useState<{ total: number; sum: number } | null>(null);
  const reprint = async (id: number) => {
    try {
      openDemandNotices([await api<DemandNoticeDTO>(`/api/demand-notices/${id}`, { busy: 'Opening the notice…' })]);
    } catch (e) {
      notifyError(e);
    }
  };
  return (
    <SectionCard
      noPadding
      title={summary ? `${summary.total.toLocaleString()} demand notice${summary.total === 1 ? '' : 's'} · ${mk(summary.sum)} demanded` : 'Demand notices'}
      subtitle="Issue notices from the late-payments list (bell icon) or a student's page. Click a row to reprint it."
    >
      <DataTable<DemandRegisterRow>
        id="demand-register"
        source={{ queryKey: ['demand', 'register'], path: '/api/demand-notices' }}
        onData={(d: any) => setSummary({ total: d.total, sum: d.sums?.amount ?? 0 })}
        rowKey={(r) => r.id}
        onRowClick={(r) => reprint(r.id)}
        columns={[
          { key: 'noticeNo', label: 'Notice', filter: 'text', nowrap: true },
          { key: 'issuedDate', label: 'Issued', filter: 'date', nowrap: true, render: (r) => fmtDate(r.issuedDate) },
          {
            key: 'studentName',
            label: 'Student',
            filter: 'text',
            render: (r) => (
              <Link
                component="button"
                onClick={(e) => {
                  e.stopPropagation();
                  nav(`/students/${r.studentId}`);
                }}
              >
                {r.studentName}
              </Link>
            ),
          },
          { key: 'level', label: 'Type', filter: { options: [{ value: '1', label: 'First notice' }, { value: '2', label: 'Second notice' }, { value: '3', label: 'Final demand' }] }, render: (r) => (r.level >= 3 ? 'Final demand' : r.level === 2 ? 'Second notice' : 'First notice') },
          { key: 'amount', label: 'Demanded', filter: 'number', align: 'right', nowrap: true, render: (r) => mk(r.amount) },
          { key: 'dueDate', label: 'Pay by', filter: 'date', nowrap: true, render: (r) => fmtDate(r.dueDate) },
          { key: 'balanceNow', label: 'Owes now', filter: 'number', align: 'right', nowrap: true, render: (r) => mk(r.balanceNow) },
          {
            key: 'status',
            label: 'Status',
            filter: { options: [{ value: 'OPEN', label: 'Waiting' }, { value: 'OVERDUE', label: 'Past due date' }, { value: 'PAID', label: 'Paid' }] },
            render: (r) => (
              <Chip size="small" variant="outlined" color={r.status === 'PAID' ? 'success' : r.status === 'OVERDUE' ? 'error' : 'warning'} label={r.status === 'PAID' ? 'Paid' : r.status === 'OVERDUE' ? 'Past due date' : 'Waiting'} />
            ),
          },
          { key: 'issuedBy', label: 'Issued by', filter: 'text', nowrap: true },
        ]}
      />
    </SectionCard>
  );
}

function Enrolments() {
  const [from, setFrom] = useState(firstOfMonth());
  const [to, setTo] = useState(today());
  const qs = new URLSearchParams({ from, to }).toString();
  const { data } = useApi<any[]>(['reports', 'enrolments', qs], `/api/reports/enrolments?${qs}`);
  return (
    <>
      <Paper sx={{ p: 2, mb: 2 }}>
        <Stack sx={{ justifyContent: 'space-between', alignItems: 'center' }} direction="row">
          <Range from={from} to={to} setFrom={setFrom} setTo={setTo} />
          <ExportButton path={`/api/export/enrolments?${qs}`} />
        </Stack>
      </Paper>
      {data && data.length > 0 && (
        <SectionCard title="Enrolments per course">
          <BarChart data={data.map((r) => ({ label: r.courseName, value: r.enrolments, note: `Fees ${mk(r.fees)}` }))} valueFormat={(n) => String(n)} />
        </SectionCard>
      )}
      <SectionCard noPadding title="Enrolments by course">
        <DataTable<any>
          id="enrolments"
          rows={data ?? []}
          rowKey={(r) => r.courseName}
          columns={[
            { key: 'courseName', label: 'Course', filter: 'text' },
            { key: 'enrolments', label: 'Enrolments', filter: 'number', align: 'right' },
            { key: 'fullyPaid', label: 'Fully paid', filter: 'number', align: 'right' },
            { key: 'fees', label: 'Fees', filter: 'number', align: 'right', render: (r) => mk(r.fees) },
          ]}
        />
      </SectionCard>
    </>
  );
}

interface Overview {
  from: string;
  monthly: { month: string; payments: number; rtdFees: number; refunds: number; cashIn: number }[];
  byMethod: { method: string; cashIn: number }[];
  outstandingByCourse: { courseName: string; students: number; balance: number }[];
  enrolmentsByCourse: { courseName: string; enrolments: number; fees: number }[];
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function monthLabel(ym: string, short = false) {
  const m = MONTHS[Number(ym.slice(5, 7)) - 1];
  return short ? m! : `${m} ${ym.slice(0, 4)}`;
}
const METHOD: Record<string, string> = { CASH: 'Cash', MOBILE: 'Mobile money', BANK: 'Bank' };

function OverviewTab() {
  const { data: o } = useApi<Overview>(['reports', 'overview'], '/api/reports/overview');
  const { data: status } = useApi<any>(['status'], '/api/status');
  if (!o) return <LinearProgress />;
  const last = o.monthly[o.monthly.length - 1]!;
  const year = o.monthly.reduce((a, m) => a + m.cashIn, 0);
  return (
    <>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 2, mb: 3 }}>
        <StatTile label="Received this month" value={mk(last.cashIn)} color="#2E7D32" />
        <StatTile label="Received in the last 12 months" value={mk(year)} />
        <StatTile label="Owed by students" value={status ? mk(status.owing.total) : '-'} color="#C62828" />
        <StatTile label="Students owing" value={status ? status.owing.count.toLocaleString() : '-'} />
      </Box>
      <SectionCard title="Money received per month - last 12 months">
        <ColumnChart
          height={260}
          series={['Course payments', 'RTD fees']}
          data={o.monthly.map((m) => ({ label: monthLabel(m.month), tick: monthLabel(m.month, true), values: [m.payments - m.refunds, m.rtdFees] }))}
        />
        <Typography variant="caption" color="text.secondary">
          Entries imported from the old Excel ledger have no dates, so only money recorded in APULE is shown.
        </Typography>
      </SectionCard>
      <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 3 }}>
        <SectionCard title="How students paid - last 12 months">
          {o.byMethod.length ? (
            <BarChart data={o.byMethod.map((m) => ({ label: METHOD[m.method] ?? m.method, value: m.cashIn }))} valueFormat={(n) => 'MK ' + compactMK(n)} />
          ) : (
            <Typography color="text.secondary">No payments yet.</Typography>
          )}
        </SectionCard>
        <SectionCard title="New enrolments per course - last 12 months">
          {o.enrolmentsByCourse.length ? (
            <BarChart data={o.enrolmentsByCourse.slice(0, 10).map((c) => ({ label: c.courseName, value: c.enrolments, note: `Fees ${mk(c.fees)}` }))} valueFormat={(n) => String(n)} />
          ) : (
            <Typography color="text.secondary">No enrolments yet.</Typography>
          )}
        </SectionCard>
      </Box>
      <SectionCard title="Owed, by course">
        <BarChart data={o.outstandingByCourse.map((c) => ({ label: c.courseName, value: c.balance, note: `${c.students} student${c.students === 1 ? '' : 's'}` }))} valueFormat={(n) => 'MK ' + compactMK(n)} />
      </SectionCard>
    </>
  );
}

export function ReportsPage() {
  // ?tab= lets the menu bar open a specific report
  const [params, setParams] = useSearchParams();
  const tab = ['overview', 'weekly', 'takings', 'outstanding', 'demand', 'enrolments'].includes(params.get('tab') ?? '') ? params.get('tab')! : 'overview';
  const setTab = (v: string) => setParams(v === 'overview' ? {} : { tab: v });
  return (
    <>
      <PageBanner
        title="Reports"
        subtitle="Weekly PDF report, money received, outstanding balances and enrolments"
        actions={
          <>
            <ExportButton path="/api/export/students" label="All students" />
            <ExportButton path="/api/export/transactions" label="All transactions" />
          </>
        }
      />
      <Paper sx={{ mb: 2 }}>
        <Tabs value={tab} onChange={(_, v) => setTab(v)} indicatorColor="primary" textColor="primary">
          <Tab value="overview" label="Overview" />
          <Tab value="weekly" label="Weekly report (PDF)" />
          <Tab value="takings" label="Money received" />
          <Tab value="outstanding" label="Outstanding balances" />
          <Tab value="demand" label="Demand notices" />
          <Tab value="enrolments" label="Enrolments" />
        </Tabs>
      </Paper>
      {tab === 'overview' && <OverviewTab />}
      {tab === 'weekly' && <Weekly />}
      {tab === 'takings' && <Takings />}
      {tab === 'outstanding' && <Outstanding />}
      {tab === 'demand' && <DemandRegister />}
      {tab === 'enrolments' && <Enrolments />}
    </>
  );
}
