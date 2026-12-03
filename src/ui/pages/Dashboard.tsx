/** Home page: today's money, what needs attention, recent activity and who is online. */
import AddCardOutlinedIcon from '@mui/icons-material/AddCardOutlined';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import AutoAwesomeOutlinedIcon from '@mui/icons-material/AutoAwesomeOutlined';
import PersonAddAltOutlinedIcon from '@mui/icons-material/PersonAddAltOutlined';
import { Box, Button, InputAdornment, Link, Stack, TextField, Typography } from '@mui/material';
import SearchOutlinedIcon from '@mui/icons-material/SearchOutlined';
import { useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { currentUser, isPrimary } from '../api.ts';
import { ColumnChart } from '../components/charts.tsx';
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

export function DashboardPage() {
  const nav = useNavigate();
  const user = currentUser()!;
  const { data: d } = useApi<Dash>(['status', 'dashboard'], '/api/dashboard', { refetchInterval: 60_000 });
  const { data: notes } = useApi<{ unread: number }>(['notifications'], '/api/notifications?limit=100');
  const { data: status } = useApi<any>(['status'], '/api/status');
  const [filter, setFilter] = useState('');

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
        text: `${KIND_LABEL[m.kind]} ${mk(m.amount)}${m.receiptNo ? ` · receipt ${m.receiptNo}` : ''}${m.voided ? ' (voided)' : ''}`,
        by: m.byUser,
      })),
      ...d.recentEnrolments.map((e) => ({ key: `e${e.id}`, at: e.at, name: e.studentName, studentId: e.studentId, text: `Enrolled in ${e.courseName} · ${mk(e.fee)}`, by: e.byUser })),
    ].sort((a, b) => b.at.localeCompare(a.at));
    const f = filter.trim().toLowerCase();
    return (f ? items.filter((i) => i.name.toLowerCase().includes(f) || i.text.toLowerCase().includes(f)) : items).slice(0, 12);
  }, [d, filter]);

  return (
    <>
      <PageBanner
        title={`${greeting()}, ${user.fullName.split(' ')[0]}`}
        crumbs={[{ label: 'Dashboard' }]}
        subtitle={`${new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · ${isPrimary ? 'APULE Server' : 'Workstation'}`}
        actions={
          <>
            <Button variant="outlined" startIcon={<PersonAddAltOutlinedIcon />} onClick={() => nav('/students?new=1')}>
              New student
            </Button>
            <Button variant="contained" startIcon={<AddCardOutlinedIcon />} onClick={() => nav('/receipts?new=1')}>
              New receipt
            </Button>
          </>
        }
      />

      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 2, mb: 3 }}>
        <StatTile label="Today" accent="#0E9384" sublabel={d ? `${d.today.receipts} receipt${d.today.receipts === 1 ? '' : 's'} · vs yesterday` : ' '} help="Money received today: course payments + RTD fees - refunds" value={d ? mk(d.today.cashIn) : '-'} change={d?.today.change} onClick={() => nav('/receipts')} />
        <StatTile label="This month" sublabel="vs same days last month" help="Money received since the 1st of the month" value={d ? mk(d.month.cashIn) : '-'} change={d?.month.change} onClick={() => nav('/reports')} />
        <StatTile label="Owed" sublabel={d ? `${d.owing.count.toLocaleString()} students` : ' '} help="Total balance owed by students on active courses" value={d ? 'MK ' + compact(d.owing.total) : '-'} color="#B42318" onClick={() => nav('/students?owing=1')} />
        <StatTile label="Late payments" accent="#DC6803" sublabel={d ? `no payment for ${d.late.days}+ days` : ' '} help="Owing students with no payment for a while" value={d ? String(d.late.count) : '-'} color={d?.late.count ? '#B54708' : undefined} onClick={() => openNotifications('reminders')} />
      </Box>

      <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) minmax(320px, 1fr)', gap: 3, alignItems: 'start' }}>
        <Box>
          <SectionCard title={<Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}><AutoAwesomeOutlinedIcon sx={{ fontSize: 20 }} /><Typography variant="h6">Needs attention</Typography></Stack>} help="Things APULE noticed that someone should look at">
            <Box sx={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(3, insights.length || 1)}, 1fr)`, gap: 2 }}>
              {insights.map((i, k) => (
                <Insight key={k} tone={i.tone} action={i.action} onClick={i.go}>
                  {i.text}
                </Insight>
              ))}
            </Box>
          </SectionCard>

          <SectionCard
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
        </Box>

        <Box>
          <SectionCard title="Last 7 days" subtitle="Money received per day" help="Course payments and RTD fees recorded in APULE">
            {d && (
              <ColumnChart
                height={200}
                series={['Course payments', 'RTD fees']}
                data={d.week.map((w) => ({ label: fmtDate(w.day), tick: new Date(w.day + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short' }), values: [w.payments, w.rtdFees] }))}
              />
            )}
          </SectionCard>
          <SectionCard title="New students" subtitle="Signed up this month">
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'baseline' }}>
              <Typography sx={{ fontSize: 32, fontWeight: 500 }}>{d?.newStudents.month ?? '-'}</Typography>
              {d && (
                <Typography variant="body2" color="text.secondary">
                  {d.newStudents.lastMonth} in the same days last month
                </Typography>
              )}
            </Stack>
          </SectionCard>
          <SectionCard title="Online now" subtitle="People using APULE at this moment">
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
        </Box>
      </Box>
    </>
  );
}

function compact(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}K`;
  return String(n);
}
