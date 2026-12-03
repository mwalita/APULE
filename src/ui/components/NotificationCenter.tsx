/**
 * Bell in the top bar + side panel with
 *  - Reminders: students who owe money and have not paid for a while (with "contacted - remind me later")
 *  - Messages & alerts: messages typed on any APULE computer, and alerts (voids, refunds, fee/price changes)
 */
import CampaignIcon from '@mui/icons-material/Campaign';
import CloseIcon from '@mui/icons-material/Close';
import DoneAllIcon from '@mui/icons-material/DoneAll';
import MailIcon from '@mui/icons-material/Mail';
import NotificationsIcon from '@mui/icons-material/Notifications';
import PhoneIcon from '@mui/icons-material/Phone';
import ScheduleIcon from '@mui/icons-material/Schedule';
import GavelIcon from '@mui/icons-material/Gavel';
import SendIcon from '@mui/icons-material/Send';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import {
  Avatar,
  Badge,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Drawer,
  IconButton,
  List,
  ListItem,
  ListItemAvatar,
  ListItemButton,
  ListItemText,
  MenuItem,
  Stack,
  Tab,
  Tabs,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router-dom';
import type { LatePayer, NotificationDTO } from '../../server/services/notifications.ts';
import { api, currentUser, onIncomingMessage, queryClient } from '../api.ts';
import { BLUE } from '../theme.ts';
import { fmtDate, fmtDateTime, mk, notify, notifyError, notifyOk, useApi } from '../util.tsx';
import { openDemandNotices } from './DemandNotice.tsx';
import type { DemandNoticeDTO } from '../../server/services/demand.ts';
import { useUnsavedChanges } from '../session.tsx';

// ------------------------------------------------------------ open/close from anywhere (e.g. the status bar)

type PanelTab = 'reminders' | 'messages';
let panel: { open: boolean; tab: PanelTab } = { open: false, tab: 'messages' };
const panelListeners = new Set<() => void>();
export function openNotifications(tab: PanelTab) {
  panel = { open: true, tab };
  panelListeners.forEach((l) => l());
}
function closeNotifications() {
  panel = { ...panel, open: false };
  panelListeners.forEach((l) => l());
}
function usePanel() {
  return useSyncExternalStore(
    (cb) => {
      panelListeners.add(cb);
      return () => {
        panelListeners.delete(cb);
      };
    },
    () => panel,
  );
}

interface LateResponse {
  days: number;
  late: LatePayer[];
  total: number;
  undated: { count: number; total: number };
}

export function useLatePayers() {
  return useApi<LateResponse>(['reminders', 'late'], '/api/reminders/late', { refetchInterval: 5 * 60_000 });
}
export function useNotifications() {
  return useApi<{ items: NotificationDTO[]; unread: number }>(['notifications'], '/api/notifications?limit=100', { refetchInterval: 2 * 60_000 });
}

// ------------------------------------------------------------ bell

export function NotificationBell() {
  const { data: n } = useNotifications();
  const { data: late } = useLatePayers();
  const p = usePanel();

  // Pop up messages typed on other computers.
  useEffect(
    () =>
      onIncomingMessage((m) => {
        notify('info', `${m.from ?? 'Someone'}${m.fromComputer ? ` (${m.fromComputer})` : ''}: ${m.body}`, {
          label: 'Open',
          onClick: () => openNotifications('messages'),
        });
        queryClient.invalidateQueries({ queryKey: ['notifications'] });
      }),
    [],
  );

  const unread = n?.unread ?? 0;
  const lateCount = late?.late.length ?? 0;
  return (
    <>
      <Tooltip title={`${unread} unread message${unread === 1 ? '' : 's'}/alert${unread === 1 ? '' : 's'} · ${lateCount} late payment reminder${lateCount === 1 ? '' : 's'}`}>
        <IconButton color="inherit" onClick={() => openNotifications(unread > 0 || !lateCount ? 'messages' : 'reminders')} aria-label="Notifications">
          <Badge badgeContent={unread + lateCount} color="error" max={99}>
            <NotificationsIcon />
          </Badge>
        </IconButton>
      </Tooltip>
      <NotificationPanel open={p.open} tab={p.tab} />
    </>
  );
}

function NotificationPanel({ open, tab }: { open: boolean; tab: PanelTab }) {
  const { data: n } = useNotifications();
  const { data: late } = useLatePayers();
  const setTab = (t: PanelTab) => openNotifications(t);
  return (
    <Drawer
      anchor="right"
      open={open}
      onClose={closeNotifications}
      sx={{ zIndex: (t) => t.zIndex.modal }} // above the top bar
      slotProps={{ paper: { sx: { width: 460 } } }}
    >
      <Box sx={{ bgcolor: '#fff', color: 'text.primary', px: 2, pt: 2, borderBottom: '1px solid', borderColor: 'divider' }}>
        <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
          <Typography variant="h6">Notifications</Typography>
          <IconButton color="inherit" onClick={closeNotifications} aria-label="Close">
            <CloseIcon />
          </IconButton>
        </Stack>
        <Tabs
          value={tab}
          onChange={(_, v) => setTab(v)}
          textColor="primary"
          indicatorColor="primary"
          variant="fullWidth"
        >
          <Tab value="messages" label={<Badge color="error" badgeContent={n?.unread ?? 0}><Box sx={{ pr: 1.5 }}>Messages & alerts</Box></Badge>} />
          <Tab value="reminders" label={<Badge color="warning" badgeContent={late?.late.length ?? 0} max={99}><Box sx={{ pr: 1.5 }}>Late payments</Box></Badge>} />
        </Tabs>
      </Box>
      {tab === 'messages' ? <MessagesTab /> : <RemindersTab />}
    </Drawer>
  );
}

// ------------------------------------------------------------ messages & alerts

function MessagesTab() {
  const { data } = useNotifications();
  const nav = useNavigate();
  const markRead = async (body: { ids?: number[]; all?: boolean }) => {
    await api('/api/notifications/read', { method: 'POST', body });
    queryClient.invalidateQueries({ queryKey: ['notifications'] });
    queryClient.invalidateQueries({ queryKey: ['status'] });
  };
  const openItem = async (item: NotificationDTO) => {
    if (!item.read) await markRead({ ids: [item.id] });
    if (item.link) {
      closeNotifications();
      nav(item.link);
    }
  };
  return (
    <>
      <Compose />
      <Divider />
      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', px: 2, py: 1 }}>
        <Typography variant="overline" color="primary">
          Recent
        </Typography>
        <Button size="small" startIcon={<DoneAllIcon />} disabled={!data?.unread} onClick={() => markRead({ all: true })}>
          Mark all read
        </Button>
      </Stack>
      <List dense sx={{ flex: 1, overflowY: 'auto', pt: 0 }}>
        {data?.items.map((item) => {
          const isAlert = item.kind === 'ALERT';
          return (
            <ListItemButton
              key={item.id}
              onClick={() => openItem(item)}
              sx={{ alignItems: 'flex-start', bgcolor: item.read ? undefined : BLUE.tint, borderLeft: `4px solid ${item.read ? 'transparent' : isAlert ? '#EF6C00' : BLUE.main}` }}
            >
              <ListItemAvatar sx={{ mt: 0.5 }}>
                <Avatar sx={{ bgcolor: isAlert ? '#FFF3E0' : BLUE.tint, color: isAlert ? '#EF6C00' : BLUE.main, width: 36, height: 36 }}>
                  {isAlert ? <WarningAmberIcon fontSize="small" /> : item.toUserId ? <MailIcon fontSize="small" /> : <CampaignIcon fontSize="small" />}
                </Avatar>
              </ListItemAvatar>
              <ListItemText
                primary={
                  <Stack direction="row" sx={{ justifyContent: 'space-between' }} spacing={1}>
                    <Typography variant="body2" sx={{ fontWeight: item.read ? 400 : 600 }}>
                      {item.mine ? `You → ${item.toName ?? 'everyone'}` : item.title}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" sx={{ whiteSpace: 'nowrap' }}>
                      {fmtDateTime(item.at)}
                    </Typography>
                  </Stack>
                }
                secondary={
                  <>
                    <Typography component="span" variant="body2" color="text.primary" sx={{ display: 'block', whiteSpace: 'pre-wrap' }}>
                      {item.body}
                    </Typography>
                    {item.fromComputer && !isAlert && (
                      <Typography component="span" variant="caption" color="text.secondary">
                        sent from {item.fromComputer}
                      </Typography>
                    )}
                  </>
                }
              />
            </ListItemButton>
          );
        })}
        {data && !data.items.length && (
          <ListItem>
            <ListItemText secondary="No messages yet. Messages you send here appear on every APULE computer straight away." />
          </ListItem>
        )}
      </List>
    </>
  );
}

function Compose() {
  const { data: users } = useApi<{ id: number; fullName: string; role: string }[]>(['users', 'directory'], '/api/users/directory');
  const me = currentUser();
  const [to, setTo] = useState<number | 'all'>('all');
  const [body, setBody] = useState('');
  useUnsavedChanges(!!body.trim(), 'A message you were typing');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      await api('/api/messages', { method: 'POST', body: { body, toUserId: to === 'all' ? null : to } });
      setBody('');
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Box sx={{ p: 2 }}>
      <Stack spacing={1.5}>
        <TextField select label="Send to" value={to} onChange={(e) => setTo(e.target.value === 'all' ? 'all' : Number(e.target.value))}>
          <MenuItem value="all">Everyone (all computers)</MenuItem>
          {users
            ?.filter((u) => u.id !== me?.id)
            .map((u) => (
              <MenuItem key={u.id} value={u.id}>
                {u.fullName} ({u.role === 'ADMIN' ? 'Administrator' : 'Clerk'})
              </MenuItem>
            ))}
        </TextField>
        <TextField
          label="Message"
          multiline
          minRows={2}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && body.trim()) void send();
          }}
          helperText="Ctrl+Enter to send"
        />
        <Button variant="contained" startIcon={<SendIcon />} disabled={busy || !body.trim()} onClick={send} sx={{ alignSelf: 'flex-end' }}>
          Send
        </Button>
      </Stack>
    </Box>
  );
}

// ------------------------------------------------------------ late payment reminders

function RemindersTab() {
  const { data } = useLatePayers();
  const nav = useNavigate();
  const [snoozing, setSnoozing] = useState<LatePayer | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const issue = async (ids: number[]) => {
    try {
      const r =
        ids.length === 1
          ? { notices: [await api<DemandNoticeDTO>(`/api/students/${ids[0]}/demand-notices`, { method: 'POST', busy: 'Preparing the demand notice…' })], skipped: 0 }
          : await api<{ notices: DemandNoticeDTO[]; skipped: number }>('/api/demand-notices', { method: 'POST', body: { studentIds: ids }, busy: 'Preparing demand notices…' });
      ['reminders', 'student', 'demand'].forEach((k) => queryClient.invalidateQueries({ queryKey: [k] }));
      if (r.skipped) notifyOk(`${r.skipped} student${r.skipped === 1 ? '' : 's'} no longer owe anything and were skipped`);
      closeNotifications();
      openDemandNotices(r.notices);
    } catch (e) {
      notifyError(e);
    }
  };
  return (
    <>
      <Box sx={{ px: 2, py: 1.5, bgcolor: '#FFF8E1' }}>
        <Typography variant="body2">
          {data
            ? data.late.length
              ? `${data.late.length} student${data.late.length === 1 ? '' : 's'} owe ${mk(data.total)} and have not paid anything for ${data.days} days or more.`
              : `Nobody is behind on payments (no payment for ${data.days}+ days).`
            : 'Loading…'}
        </Typography>
        {!!data?.late.length && (
          <Button size="small" variant="outlined" color="warning" startIcon={<GavelIcon />} sx={{ mt: 1, bgcolor: '#fff' }} onClick={() => setConfirmAll(true)}>
            Print demand notices for all {data.late.length}
          </Button>
        )}
      </Box>
      <Dialog open={confirmAll} onClose={() => setConfirmAll(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Issue {data?.late.length} demand notices?</DialogTitle>
        <DialogContent>
          <Typography variant="body2">
            Each student on the late-payments list gets a numbered demand notice for what they owe ({mk(data?.total ?? 0)} in total), giving them a set number of days
            to pay. The notices are kept in Reports → Demand notices, and each reminder is put on hold until the due date.
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setConfirmAll(false)}>Cancel</Button>
          <Button
            variant="contained"
            onClick={() => {
              setConfirmAll(false);
              issue(data!.late.map((p) => p.studentId));
            }}
          >
            Issue and print
          </Button>
        </DialogActions>
      </Dialog>
      <List dense sx={{ flex: 1, overflowY: 'auto' }}>
        {data?.late.map((p) => (
          <ListItem
            key={p.studentId}
            divider
            secondaryAction={
              <Stack direction="row">
                <Tooltip title="Print a demand notice">
                  <IconButton color="warning" aria-label={`Demand notice for ${p.studentName}`} onClick={() => issue([p.studentId])}>
                    <GavelIcon />
                  </IconButton>
                </Tooltip>
                <Tooltip title="Contacted - remind me again later">
                  <IconButton edge="end" color="primary" onClick={() => setSnoozing(p)}>
                    <ScheduleIcon />
                  </IconButton>
                </Tooltip>
              </Stack>
            }
          >
            <ListItemButton
              sx={{ pr: 11, mx: -2 }}
              onClick={() => {
                closeNotifications();
                nav(`/students/${p.studentId}`);
              }}
            >
              <ListItemText
                primary={
                  <Stack direction="row" sx={{ justifyContent: 'space-between' }} spacing={1}>
                    <Typography variant="body2" sx={{ fontWeight: 500 }}>
                      {p.studentName}
                    </Typography>
                    <Typography variant="body2" color="error" sx={{ fontWeight: 500, whiteSpace: 'nowrap' }}>
                      {mk(p.balance)}
                    </Typography>
                  </Stack>
                }
                secondary={
                  <Stack direction="row" spacing={2} component="span">
                    <span>
                      {p.daysSince} days since {p.lastPayment === p.lastActivity ? 'last payment' : 'enrolment'} ({fmtDate(p.lastActivity)})
                    </span>
                    {p.phone && (
                      <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
                        <PhoneIcon sx={{ fontSize: 14 }} />
                        {p.phone}
                      </Box>
                    )}
                  </Stack>
                }
              />
            </ListItemButton>
          </ListItem>
        ))}
      </List>
      {data && data.undated.count > 0 && (
        <Typography variant="caption" color="text.secondary" sx={{ p: 2 }}>
          Not listed: {data.undated.count} students from the old Excel ledger who owe {mk(data.undated.total)}, because their dates were not recorded. See
          Reports → Outstanding balances.
        </Typography>
      )}
      <SnoozeDialog payer={snoozing} onClose={() => setSnoozing(null)} />
    </>
  );
}

function SnoozeDialog({ payer, onClose }: { payer: LatePayer | null; onClose: () => void }) {
  const [days, setDays] = useState(7);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (payer) {
      setDays(7);
      setNote('');
    }
  }, [payer]);
  return (
    <Dialog open={!!payer} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>Contacted {payer?.studentName}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Typography variant="body2">Hide this reminder for a while. It comes back if they still have not paid.</Typography>
          <TextField select label="Remind me again in" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {[3, 7, 14, 30].map((d) => (
              <MenuItem key={d} value={d}>
                {d} days
              </MenuItem>
            ))}
          </TextField>
          <TextField label="Note (optional)" placeholder="e.g. Phoned, will pay on Friday" value={note} onChange={(e) => setNote(e.target.value)} />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose}>Cancel</Button>
        <Button
          variant="contained"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await api(`/api/reminders/${payer!.studentId}/snooze`, { method: 'POST', body: { days, note: note || undefined } });
              queryClient.invalidateQueries({ queryKey: ['reminders'] });
              queryClient.invalidateQueries({ queryKey: ['status'] });
              onClose();
            } catch (e) {
              notifyError(e);
            } finally {
              setBusy(false);
            }
          }}
        >
          Save
        </Button>
      </DialogActions>
    </Dialog>
  );
}
