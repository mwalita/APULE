/** Home page: figures, charts and lists the user picks (Customise), saved per user on this computer. */
import AddCardOutlinedIcon from '@mui/icons-material/AddCardOutlined';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import BarChartOutlinedIcon from '@mui/icons-material/BarChartOutlined';
import PieChartOutlineOutlinedIcon from '@mui/icons-material/PieChartOutlineOutlined';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import TuneOutlinedIcon from '@mui/icons-material/TuneOutlined';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import AutoAwesomeOutlinedIcon from '@mui/icons-material/AutoAwesomeOutlined';
import PersonAddAltOutlinedIcon from '@mui/icons-material/PersonAddAltOutlined';
import { Box, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, InputAdornment, Link, Stack, TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from '@mui/material';
import SearchOutlinedIcon from '@mui/icons-material/SearchOutlined';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { currentUser, isPrimary } from '../api.ts';
import { BarChart, ColumnChart, PieChart } from '../components/charts.tsx';
import { openNotifications } from '../components/NotificationCenter.tsx';
import { InitialsAvatar, PageBanner, SectionCard, StatTile } from '../components/ui.tsx';
import { INK } from '../theme.ts';
import { fmtDate, KIND_LABEL, mk, useApi } from '../util.tsx';

interface Dash {
  today: { cashIn: number; receipts: number; change: number | null; yesterday: number };
  month: { cashIn: number; receipts: number; change: number | null; lastMonthSamePeriod: number };
  newStudents: { month: number; lastMonth: number };
  owing: { count: number; total: number };
  late: { count: number; total: number; days: number };
  pricesToReview: number;
  monthByKind: { kind: string; amount: number }[];
  owedByClass: { label: string; amount: number; students: number }[];
  enrolByClass: { label: string; count: number }[];
  coursesByStatus: { status: string; count: number }[];
  week: { day: string; payments: number; rtdFees: number }[];
  recentMoney: { id: number; kind: string; amount: number; receiptNo: number | null; at: string; voided: number; studentId: number; studentName: string; courseName: string; byUser: string | null }[];
  recentEnrolments: { id: number; at: string; fee: number; studentId: number; studentName: string; courseName: string; byUser: string | null }[];
}

function ago(sqliteUtc: string) {
  const t = Date.parse(sqliteUtc.replace(' ', 'T') + 'Z');
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

/** Soft coloured "insight" card, like the reference design's report cards. */
function Insight({ tone, children, action, onClick }: { tone: 'warning' | 'success' | 'info'; children: ReactNode; action: string; onClick: () => void }) {
  const c = { warning: { bg: '#FFFAEB', fg: '#93370D', line: '#FEDF89' }, success: { bg: '#ECFDF3', fg: '#05603A', line: '#ABEFC6' }, info: { bg: '#EEF2FF', fg: '#1E3BB3', line: '#C7D7FE' } }[tone];
  return (
    <Box sx={{ bgcolor: c.bg, color: c.fg, border: `1px solid ${c.line}`, borderRadius: 2.5, p: 2, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', minHeight: 112 }}>
      <Typography variant="body2" sx={{ fontSize: 15, lineHeight: 1.45 }}>
        {children}
      </Typography>
      <Link component="button" onClick={onClick} underline="hover" sx={{ color: c.fg, fontWeight: 600, fontSize: 14, mt: 1.5, display: 'inline-flex', alignItems: 'center', gap: 0.5, alignSelf: 'flex-start' }}>
        {action} <ArrowForwardIcon sx={{ fontSize: 16 }} />
      </Link>
    </Box>
  );
}

// ------------------------------------------------------------ layout: which cards show, in what order, and as which chart

type ChartKind = 'pie' | 'bar';
type Zone = 'tiles' | 'main' | 'side';
interface CardDef {
  id: string;
  zone: Zone;
  title: string;
  description: string;
  /** chart choices for this card (first = default) */
  charts?: ChartKind[];
  /** shown when the user has never customised */
  defaultOn: boolean;
}

const CARDS: CardDef[] = [
  { id: 'today', zone: 'tiles', title: 'Today', description: 'Money received today, compared with yesterday', defaultOn: true },
  { id: 'month', zone: 'tiles', title: 'This month', description: 'Money received since the 1st, compared with last month', defaultOn: true },
  { id: 'owed', zone: 'tiles', title: 'Owed', description: 'Total owed by students on running courses', defaultOn: true },
  { id: 'late', zone: 'tiles', title: 'Late payments', description: 'Students owing money with no recent payment', defaultOn: true },
  { id: 'newStudentsTile', zone: 'tiles', title: 'New students', description: 'Students signed up this month', defaultOn: false },
  { id: 'attention', zone: 'main', title: 'Needs attention', description: 'Things someone should look at', defaultOn: true },
  { id: 'activity', zone: 'main', title: 'Recent activity', description: 'Latest payments and enrolments', defaultOn: true },
  { id: 'owedByCourse', zone: 'main', title: 'Owed by course', description: 'Where the outstanding money is', charts: ['bar', 'pie'], defaultOn: false },
  { id: 'week', zone: 'side', title: 'Last 7 days', description: 'Money received per day (column chart)', defaultOn: true },
  { id: 'moneyByType', zone: 'side', title: 'This month by type', description: 'Payments, RTD fees, discounts and refunds', charts: ['pie', 'bar'], defaultOn: true },
  { id: 'enrolByCourse', zone: 'side', title: 'Enrolments this month', description: 'New enrolments per licence class', charts: ['pie', 'bar'], defaultOn: false },
  { id: 'courseStatus', zone: 'side', title: 'Courses by status', description: 'Running, completed and cancelled courses', charts: ['pie', 'bar'], defaultOn: false },
  { id: 'newStudents', zone: 'side', title: 'New students', description: 'Signed up this month', defaultOn: true },
  { id: 'online', zone: 'side', title: 'Online now', description: 'People using APULE at this moment', defaultOn: true },
];
const CARD = Object.fromEntries(CARDS.map((c) => [c.id, c]));

interface LayoutItem {
  id: string;
  on: boolean;
  chart?: ChartKind;
}
type Layout = LayoutItem[];

const defaultLayout = (): Layout => CARDS.map((c) => ({ id: c.id, on: c.defaultOn, chart: c.charts?.[0] }));

/** Saved per user on this computer; cards added in later versions are appended with their defaults. */
function useDashboardLayout(userId: number) {
  const key = `apule.dashboard.${userId}`;
  const [layout, setLayoutState] = useState<Layout>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as Layout | null;
      if (!Array.isArray(saved)) return defaultLayout();
      const known = saved.filter((i) => CARD[i.id]).map((i) => ({ ...i, chart: CARD[i.id]!.charts?.includes(i.chart!) ? i.chart : CARD[i.id]!.charts?.[0] }));
      const missing = defaultLayout().filter((d) => !known.some((k) => k.id === d.id));
      return [...known, ...missing];
    } catch {
      return defaultLayout();
    }
  });
  const setLayout = (l: Layout) => {
    setLayoutState(l);
    localStorage.setItem(key, JSON.stringify(l));
  };
  return [layout, setLayout] as const;
}

/** Small Bars / Pie switch shown in a chart card's header. */
function ChartSwitch({ value, options, onChange }: { value: ChartKind; options: ChartKind[]; onChange: (c: ChartKind) => void }) {
  return (
    <ToggleButtonGroup size="small" exclusive value={value} onChange={(_, v) => v && onChange(v)} aria-label="Chart type">
      {options.map((o) => (
        <ToggleButton key={o} value={o} aria-label={o === 'pie' ? 'Pie chart' : 'Bar chart'} sx={{ px: 0.75, py: 0.25 }}>
          <Tooltip title={o === 'pie' ? 'Pie chart' : 'Bar chart'}>
            {o === 'pie' ? <PieChartOutlineOutlinedIcon sx={{ fontSize: 18 }} /> : <BarChartOutlinedIcon sx={{ fontSize: 18 }} />}
          </Tooltip>
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}

function Breakdown({ chart, data, valueFormat }: { chart: ChartKind; data: { label: string; value: number; note?: string }[]; valueFormat?: (n: number) => string }) {
  if (!data.some((d) => d.value > 0)) return <Typography color="text.secondary">Nothing recorded yet.</Typography>;
  return chart === 'pie' ? <PieChart data={data} valueFormat={valueFormat} /> : <BarChart data={[...data].filter((d) => d.value > 0).sort((a, b) => b.value - a.value)} valueFormat={valueFormat} />;
}

const STATUS_NAME: Record<string, string> = { ACTIVE: 'Running', COMPLETED: 'Completed', CANCELLED: 'Cancelled' };
const count = (n: number) => n.toLocaleString();

export function DashboardPage() {
  const nav = useNavigate();
  const user = currentUser()!;
  const { data: d } = useApi<Dash>(['status', 'dashboard'], '/api/dashboard', { refetchInterval: 60_000 });
  const { data: notes } = useApi<{ unread: number }>(['notifications'], '/api/notifications?limit=100');
  const { data: status } = useApi<any>(['status'], '/api/status');
  const [filter, setFilter] = useState('');
  const [layout, setLayout] = useDashboardLayout(user.id);
  const [customising, setCustomising] = useState(false);

  const setChart = (id: string, chart: ChartKind) => setLayout(layout.map((i) => (i.id === id ? { ...i, chart } : i)));

  const insights = useMemo(() => {
    if (!d) return [];
    const list: { tone: 'warning' | 'success' | 'info'; text: ReactNode; action: string; go: () => void }[] = [];
    if (d.late.count)
      list.push({
        tone: 'warning',
        text: `${d.late.count} student${d.late.count === 1 ? ' owes' : 's owe'} ${mk(d.late.total)} and ha${d.late.count === 1 ? 's' : 've'} not paid for ${d.late.days}+ days.`,
        action: 'See late payments',
        go: () => openNotifications('reminders'),
      });
    if (d.pricesToReview && user.role === 'ADMIN')
      list.push({ tone: 'warning', text: `${d.pricesToReview} course price${d.pricesToReview === 1 ? ' was' : 's were'} taken from the old ledger and still need checking.`, action: 'Review prices', go: () => nav('/settings?tab=prices') });
    if (notes?.unread)
      list.push({ tone: 'info', text: `You have ${notes.unread} unread message${notes.unread === 1 ? '' : 's'} or alert${notes.unread === 1 ? '' : 's'}.`, action: 'Open notifications', go: () => openNotifications('messages') });
    if (status?.backupStale && user.role === 'ADMIN')
      list.push({ tone: 'warning', text: 'The last backup is more than 2 days old.', action: 'Go to backups', go: () => nav('/settings?tab=data') });
    if (d.month.change !== null && d.month.change > 0)
      list.push({ tone: 'success', text: `Money received this month is up ${d.month.change}% on the same days last month.`, action: 'Open reports', go: () => nav('/reports') });
    if (!list.length) list.push({ tone: 'success', text: 'Nothing needs your attention right now.', action: 'Open reports', go: () => nav('/reports') });
    return list.slice(0, 3);
  }, [d, notes, status, user.role, nav]);

  const activity = useMemo(() => {
    if (!d) return [];
    const items = [
      ...d.recentMoney.map((m) => ({
        key: `m${m.id}`,
        at: m.at,
        name: m.studentName,
        studentId: m.studentId,
        text: `${KIND_LABEL[m.kind]} ${mk(m.amount)}${m.receiptNo ? ` · receipt ${m.receiptNo}` : ''}${m.voided ? ' (reversed)' : ''}`,
        by: m.byUser,
      })),
      ...d.recentEnrolments.map((e) => ({ key: `e${e.id}`, at: e.at, name: e.studentName, studentId: e.studentId, text: `Enrolled in ${e.courseName} · ${mk(e.fee)}`, by: e.byUser })),
    ].sort((a, b) => b.at.localeCompare(a.at));
    const f = filter.trim().toLowerCase();
    return (f ? items.filter((i) => i.name.toLowerCase().includes(f) || i.text.toLowerCase().includes(f)) : items).slice(0, 12);
  }, [d, filter]);

  // ---- tiles
  const tile = (id: string): ReactNode => {
    switch (id) {
      case 'today':
        return <StatTile key={id} label="Today" accent="#0E9384" sublabel={d ? `${d.today.receipts} receipt${d.today.receipts === 1 ? '' : 's'} · vs yesterday` : ' '} help="Money received today: course payments + RTD fees - refunds" value={d ? mk(d.today.cashIn) : '-'} change={d?.today.change} onClick={() => nav('/receipts')} />;
      case 'month':
        return <StatTile key={id} label="This month" sublabel="vs same days last month" help="Money received since the 1st of the month" value={d ? mk(d.month.cashIn) : '-'} change={d?.month.change} onClick={() => nav('/reports')} />;
      case 'owed':
        return <StatTile key={id} label="Owed" sublabel={d ? `${d.owing.count.toLocaleString()} students` : ' '} help="Total balance owed by students on active courses" value={d ? 'MK ' + compact(d.owing.total) : '-'} color="#B42318" onClick={() => nav('/students?owing=1')} />;
      case 'late':
        return <StatTile key={id} label="Late payments" accent="#DC6803" sublabel={d ? `no payment for ${d.late.days}+ days` : ' '} help="Owing students with no payment for a while" value={d ? String(d.late.count) : '-'} color={d?.late.count ? '#B54708' : undefined} onClick={() => openNotifications('reminders')} />;
      case 'newStudentsTile':
        return <StatTile key={id} label="New students" accent="#6A4CE2" sublabel={d ? `${d.newStudents.lastMonth} in the same days last month` : ' '} help="Students signed up this month" value={d ? String(d.newStudents.month) : '-'} onClick={() => nav('/students')} />;
    }
    return null;
  };

  // ---- cards
  const card = (item: LayoutItem): ReactNode => {
    const def = CARD[item.id]!;
    const chart = item.chart ?? 'bar';
    const switcher = def.charts && def.charts.length > 1 ? <ChartSwitch value={chart} options={def.charts} onChange={(c) => setChart(def.id, c)} /> : undefined;
    switch (item.id) {
      case 'attention':
        return (
          <SectionCard key={item.id} title={<Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}><AutoAwesomeOutlinedIcon sx={{ fontSize: 20 }} /><Typography variant="h6">Needs attention</Typography></Stack>} help="Things APULE noticed that someone should look at">
            <Box sx={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(3, insights.length || 1)}, 1fr)`, gap: 2 }}>
              {insights.map((i, k) => (
                <Insight key={k} tone={i.tone} action={i.action} onClick={i.go}>
                  {i.text}
                </Insight>
              ))}
            </Box>
          </SectionCard>
        );
      case 'activity':
        return (
          <SectionCard
            key={item.id}
            title="Recent activity"
            subtitle={d ? `Latest payments and enrolments recorded in APULE` : ' '}
            help="Newest first. Click a name to open the student."
            actions={
              <TextField
                placeholder="Search"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                sx={{ width: 260 }}
                slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchOutlinedIcon sx={{ color: INK.muted }} /></InputAdornment> } }}
              />
            }
          >
            <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: 3, rowGap: 2 }}>
              {activity.map((a) => (
                <Stack key={a.key} direction="row" spacing={1.5} sx={{ alignItems: 'center', minWidth: 0, cursor: 'pointer', '&:hover .n': { color: 'primary.main' } }} onClick={() => nav(`/students/${a.studentId}`)}>
                  <InitialsAvatar name={a.name} size={40} />
                  <Box sx={{ minWidth: 0 }}>
                    <Typography className="n" variant="body2" sx={{ fontWeight: 500, fontSize: 15 }} noWrap>
                      {a.name}
                    </Typography>
                    <Typography variant="body2" color="text.secondary" noWrap>
                      {a.text}
                    </Typography>
                    <Typography variant="caption" sx={{ color: INK.muted }} noWrap component="div">
                      {ago(a.at)}
                      {a.by ? ` · ${a.by}` : ''}
                    </Typography>
                  </Box>
                </Stack>
              ))}
            </Box>
            {d && !activity.length && (
              <Typography color="text.secondary">{filter ? 'Nothing matches your search.' : 'Nothing recorded yet. New receipts and enrolments will appear here.'}</Typography>
            )}
          </SectionCard>
        );
      case 'week':
        return (
          <SectionCard key={item.id} title="Last 7 days" subtitle="Money received per day" help="Course payments and RTD fees recorded in APULE">
            {d && (
              <ColumnChart
                height={200}
                series={['Course payments', 'RTD fees']}
                data={d.week.map((w) => ({ label: fmtDate(w.day), tick: new Date(w.day + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short' }), values: [w.payments, w.rtdFees] }))}
              />
            )}
          </SectionCard>
        );
      case 'moneyByType':
        return (
          <SectionCard key={item.id} title="This month by type" subtitle="Money recorded since the 1st" help="Course payments, RTD fees, discounts given and refunds paid out this month" actions={switcher}>
            {d && <Breakdown chart={chart} data={['PAYMENT', 'RTD_FEE', 'DISCOUNT', 'REFUND'].map((k) => ({ label: KIND_LABEL[k]!, value: d.monthByKind.find((m) => m.kind === k)?.amount ?? 0 }))} />}
          </SectionCard>
        );
      case 'owedByCourse':
        return (
          <SectionCard key={item.id} title="Owed by course" subtitle={d ? `${mk(d.owing.total)} owed in total` : ' '} help="Outstanding balances on running courses, by licence class" actions={switcher}>
            {d && <Breakdown chart={chart} data={d.owedByClass.map((o) => ({ label: o.label, value: o.amount, note: `${o.students.toLocaleString()} student${o.students === 1 ? '' : 's'}` }))} />}
          </SectionCard>
        );
      case 'enrolByCourse':
        return (
          <SectionCard key={item.id} title="Enrolments this month" subtitle="New enrolments per licence class" actions={switcher}>
            {d && <Breakdown chart={chart} valueFormat={count} data={d.enrolByClass.map((e) => ({ label: e.label, value: e.count }))} />}
          </SectionCard>
        );
      case 'courseStatus':
        return (
          <SectionCard key={item.id} title="Courses by status" subtitle="All enrolments in APULE" actions={switcher}>
            {d && <Breakdown chart={chart} valueFormat={count} data={['ACTIVE', 'COMPLETED', 'CANCELLED'].map((k) => ({ label: STATUS_NAME[k]!, value: d.coursesByStatus.find((c) => c.status === k)?.count ?? 0 }))} />}
          </SectionCard>
        );
      case 'newStudents':
        return (
          <SectionCard key={item.id} title="New students" subtitle="Signed up this month">
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'baseline' }}>
              <Typography sx={{ fontSize: 32, fontWeight: 500 }}>{d?.newStudents.month ?? '-'}</Typography>
              {d && (
                <Typography variant="body2" color="text.secondary">
                  {d.newStudents.lastMonth} in the same days last month
                </Typography>
              )}
            </Stack>
          </SectionCard>
        );
      case 'online':
        return (
          <SectionCard key={item.id} title="Online now" subtitle="People using APULE at this moment">
            <Stack spacing={1.25}>
              {(status?.online ?? []).map((o: any, i: number) => (
                <Stack key={i} direction="row" spacing={1.25} sx={{ alignItems: 'center' }}>
                  <InitialsAvatar name={o.name} size={32} />
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant="body2" sx={{ fontWeight: 500 }} noWrap>
                      {o.name}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" noWrap component="div">
                      {o.computer ?? o.ip}
                    </Typography>
                  </Box>
                </Stack>
              ))}
              {status && !status.online.length && <Typography variant="body2" color="text.secondary">Nobody else is connected.</Typography>}
            </Stack>
          </SectionCard>
        );
    }
    return null;
  };

  const visible = (zone: Zone) => layout.filter((i) => i.on && CARD[i.id]!.zone === zone);
  const tiles = visible('tiles');
  const main = visible('main');
  const side = visible('side');
  const nothing = !tiles.length && !main.length && !side.length;

  return (
    <>
      <PageBanner
        title={`${greeting()}, ${user.fullName.split(' ')[0]}`}
        crumbs={[{ label: 'Dashboard' }]}
        subtitle={`${new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · ${isPrimary ? 'APULE Server' : 'Workstation'}`}
        actions={
          <>
            <Button variant="outlined" startIcon={<TuneOutlinedIcon />} onClick={() => setCustomising(true)}>
              Customise
            </Button>
            <Button variant="outlined" startIcon={<PersonAddAltOutlinedIcon />} onClick={() => nav('/students?new=1')}>
              New student
            </Button>
            <Button variant="contained" startIcon={<AddCardOutlinedIcon />} onClick={() => nav('/receipts?new=1')}>
              New receipt
            </Button>
          </>
        }
      />

      {tiles.length > 0 && (
        <Box sx={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(tiles.length, 5)}, minmax(0, 1fr))`, gap: 2, mb: 3 }}>
          {tiles.map((t) => tile(t.id))}
        </Box>
      )}

      {main.length > 0 && side.length > 0 ? (
        <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) minmax(320px, 1fr)', gap: 3, alignItems: 'start' }}>
          <Box>{main.map(card)}</Box>
          <Box>{side.map(card)}</Box>
        </Box>
      ) : (
        <Box sx={{ display: 'grid', gridTemplateColumns: main.length ? '1fr' : 'repeat(auto-fill, minmax(340px, 1fr))', columnGap: 3, alignItems: 'start' }}>
          {[...main, ...side].map(card)}
        </Box>
      )}

      {nothing && (
        <SectionCard title="Your dashboard is empty">
          <Typography color="text.secondary" sx={{ mb: 1.5 }}>
            All the cards are switched off.
          </Typography>
          <Button variant="contained" startIcon={<TuneOutlinedIcon />} onClick={() => setCustomising(true)}>
            Choose cards
          </Button>
        </SectionCard>
      )}

      <CustomiseDialog open={customising} layout={layout} onClose={() => setCustomising(false)} onSave={setLayout} />
    </>
  );
}

// ------------------------------------------------------------ customise dialog

const ZONE_LABEL: Record<Zone, string> = {
  tiles: 'Figures across the top',
  main: 'Wide column (left)',
  side: 'Narrow column (right)',
};

function CustomiseDialog({ open, layout, onClose, onSave }: { open: boolean; layout: Layout; onClose: () => void; onSave: (l: Layout) => void }) {
  const [draft, setDraft] = useState<Layout>(layout);
  useEffect(() => {
    if (open) setDraft(layout);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const update = (id: string, patch: Partial<LayoutItem>) => setDraft((l) => l.map((i) => (i.id === id ? { ...i, ...patch } : i)));
  const move = (id: string, dir: -1 | 1) =>
    setDraft((l) => {
      const zone = CARD[id]!.zone;
      const idx = l.findIndex((i) => i.id === id);
      // swap with the next card of the same zone in that direction
      let j = idx + dir;
      while (j >= 0 && j < l.length && CARD[l[j]!.id]!.zone !== zone) j += dir;
      if (j < 0 || j >= l.length) return l;
      const next = [...l];
      [next[idx], next[j]] = [next[j]!, next[idx]!];
      return next;
    });

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>
        Customise the dashboard
        <Typography variant="body2" color="text.secondary">
          Tick the cards you want, put them in order, and pick bars or a pie for the charts. Saved for you on this computer.
        </Typography>
      </DialogTitle>
      <DialogContent dividers sx={{ p: 0 }}>
        {(['tiles', 'main', 'side'] as Zone[]).map((zone) => {
          const items = draft.filter((i) => CARD[i.id]!.zone === zone);
          return (
            <Box key={zone}>
              <Typography variant="overline" sx={{ display: 'block', px: 3, pt: 1.5, color: INK.muted }}>
                {ZONE_LABEL[zone]}
              </Typography>
              {items.map((i, k) => {
                const def = CARD[i.id]!;
                return (
                  <Stack key={i.id} direction="row" spacing={1} sx={{ alignItems: 'center', px: 2, py: 0.5, '&:hover': { bgcolor: '#F8F9FC' } }}>
                    <Checkbox checked={i.on} onChange={(e) => update(i.id, { on: e.target.checked })} slotProps={{ input: { 'aria-label': def.title } }} />
                    <Box sx={{ flex: 1, minWidth: 0, opacity: i.on ? 1 : 0.6 }}>
                      <Typography variant="body2" sx={{ fontWeight: 500 }}>
                        {def.title}
                      </Typography>
                      <Typography variant="caption" color="text.secondary" component="div" noWrap>
                        {def.description}
                      </Typography>
                    </Box>
                    {def.charts && def.charts.length > 1 && (
                      <ChartSwitch value={i.chart ?? def.charts[0]!} options={def.charts} onChange={(c) => update(i.id, { chart: c })} />
                    )}
                    <IconButton size="small" disabled={k === 0} onClick={() => move(i.id, -1)} aria-label={`Move ${def.title} up`}>
                      <ArrowUpwardIcon fontSize="small" />
                    </IconButton>
                    <IconButton size="small" disabled={k === items.length - 1} onClick={() => move(i.id, 1)} aria-label={`Move ${def.title} down`}>
                      <ArrowDownwardIcon fontSize="small" />
                    </IconButton>
                  </Stack>
                );
              })}
            </Box>
          );
        })}
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 2 }}>
        <Button sx={{ mr: 'auto' }} startIcon={<RestartAltIcon />} onClick={() => setDraft(defaultLayout())}>
          Back to the standard layout
        </Button>
        <Button onClick={onClose}>Cancel</Button>
        <Button
          variant="contained"
          onClick={() => {
            onSave(draft);
            onClose();
          }}
        >
          Save
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function compact(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}K`;
  return String(n);
}
