/** Thin bar along the bottom of the window with live information about the office and the system. */
import AccessTimeIcon from '@mui/icons-material/AccessTime';
import BackupOutlinedIcon from '@mui/icons-material/BackupOutlined';
import ComputerOutlinedIcon from '@mui/icons-material/ComputerOutlined';
import DnsOutlinedIcon from '@mui/icons-material/DnsOutlined';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import PaymentsOutlinedIcon from '@mui/icons-material/PaymentsOutlined';
import PeopleOutlineIcon from '@mui/icons-material/PeopleOutlineOutlined';
import ScheduleOutlinedIcon from '@mui/icons-material/ScheduleOutlined';
import { Box, ButtonBase, Tooltip, Typography } from '@mui/material';
import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { SERVER_HOSTNAME } from '../../shared/api.ts';
import { bridge, currentUser, getBaseUrl, isPrimary, onConnectionChange, setAuth, type ConnectionState } from '../api.ts';
import { allowWindowClose } from '../session.tsx';
import { mk, useApi } from '../util.tsx';
import { openNotifications } from './NotificationCenter.tsx';
import { ConfirmDialog } from './ui.tsx';

export const STATUS_BAR_HEIGHT = 30;

interface Status {
  serverTime: string;
  version: string;
  today: { cashIn: number; receipts: number };
  owing: { count: number; total: number };
  late: { count: number; total: number; days: number };
  unread: number;
  lastBackupAt: number | null;
  backupStale: boolean;
  online: { userId: number; name: string; role: string; computer: string | null; ip: string; since: string }[];
}

/** Quiet colours: grey icons and text; colour only for the connection dot and for something that needs attention. */
const MUTED = '#667085';
const WARN = '#B54708';
const BAD = '#B42318';

function Item({ icon, children, tooltip, onClick, color, label }: { icon: ReactNode; children?: ReactNode; tooltip?: ReactNode; onClick?: () => void; color?: string; label?: string }) {
  // Plain box when not clickable: a disabled button ignores the mouse, which would also hide its tooltip.
  const content = (
    <Box
      component={onClick ? ButtonBase : 'div'}
      onClick={onClick}
      aria-label={label}
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        cursor: onClick ? 'pointer' : 'default',
        height: STATUS_BAR_HEIGHT,
        px: 1.25,
        gap: 0.75,
        color: color ?? '#344054',
        borderRight: '1px solid #EAECF0',
        '&:hover': onClick ? { bgcolor: '#F2F4F7' } : undefined,
        '& svg': { fontSize: 16, color: color ?? MUTED },
      }}
    >
      {icon}
      {children !== undefined && (
        <Typography variant="caption" sx={{ whiteSpace: 'nowrap', fontSize: 12, color: 'inherit' }}>
          {children}
        </Typography>
      )}
    </Box>
  );
  return tooltip ? (
    <Tooltip title={tooltip} placement="top" arrow>
      {content}
    </Tooltip>
  ) : (
    content
  );
}

function useClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

export function StatusBar() {
  const nav = useNavigate();
  const now = useClock();
  const user = currentUser();
  const [conn, setConn] = useState<ConnectionState>('connecting');
  const [changeServer, setChangeServer] = useState(false);
  useEffect(() => onConnectionChange(setConn), []);
  const { data: s } = useApi<Status>(['status'], '/api/status', { refetchInterval: 60_000 });

  const serverName = getBaseUrl().replace(/^https?:\/\//, '').replace(/:\d+$/, '') || SERVER_HOSTNAME;
  const computers = s ? new Set(s.online.map((o) => o.computer ?? o.ip)).size : 0;
  const conn_ = {
    connected: { dot: '#12B76A', text: 'Online', tip: isPrimary ? 'The APULE Server is running on this computer' : `Connected to the APULE Server (${serverName})` },
    connecting: { dot: '#F79009', text: 'Connecting…', tip: 'Connecting to the APULE Server' },
    offline: { dot: '#F04438', text: 'Offline - reconnecting', tip: 'The APULE Server cannot be reached. APULE keeps trying; check that the server computer is on.' },
  }[conn === 'connected' || conn === 'connecting' ? conn : 'offline'];

  return (
    <Box
      component="footer"
      className="no-print"
      sx={{
        position: 'fixed',
        left: 0,
        right: 0,
        bottom: 0,
        height: STATUS_BAR_HEIGHT,
        zIndex: (t) => t.zIndex.drawer + 2,
        bgcolor: '#FFFFFF',
        color: '#344054',
        borderTop: '1px solid #EAECF0',
        display: 'flex',
        alignItems: 'center',
        overflow: 'hidden',
      }}
    >
      <Item icon={<Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: conn_.dot, flexShrink: 0 }} />} tooltip={conn_.tip} color={conn === 'connected' ? undefined : conn === 'connecting' ? WARN : BAD}>
        {conn_.text}
      </Item>
      {isPrimary ? (
        <Item
          icon={<DnsOutlinedIcon />}
          label="This computer is the server"
          tooltip={
            <Box>
              <b>This computer is the APULE Server</b>
              <div>Workstations connect to {SERVER_HOSTNAME}. Keep this computer on while the office is open.</div>
              {s && (
                <div>
                  {computers} computer{computers === 1 ? '' : 's'} connected
                </div>
              )}
            </Box>
          }
        />
      ) : (
        <Item
          icon={<ComputerOutlinedIcon />}
          label="Workstation"
          onClick={() => setChangeServer(true)}
          tooltip={
            <Box>
              <b>Workstation</b>
              <div>Connected to {serverName}. Click to change server.</div>
            </Box>
          }
        />
      )}
      {s && (
        <>
          <Item icon={<PaymentsOutlinedIcon />} onClick={() => nav('/reports')} tooltip="Money received today (course payments + RTD fees - refunds). Click for reports.">
            Today: <b>{mk(s.today.cashIn)}</b> · {s.today.receipts} receipt{s.today.receipts === 1 ? '' : 's'}
          </Item>
          <Item icon={<PeopleOutlineIcon />} onClick={() => nav('/students?owing=1')} tooltip="Students who currently owe money">
            Owing: {s.owing.count.toLocaleString()} · {mk(s.owing.total)}
          </Item>
          <Item
            icon={<ScheduleOutlinedIcon />}
            color={s.late.count ? WARN : undefined}
            onClick={() => openNotifications('reminders')}
            tooltip={`Owing money with no payment for ${s.late.days}+ days. Click to see the list.`}
          >
            Late: {s.late.count}
          </Item>
          <Item
            icon={<GroupsOutlinedIcon />}
            tooltip={
              s.online.length ? (
                <Box>
                  {s.online.map((o, i) => (
                    <div key={i}>
                      {o.name} - {o.computer ?? o.ip}
                    </div>
                  ))}
                </Box>
              ) : (
                'Nobody connected'
              )
            }
          >
            {s.online.length} user{s.online.length === 1 ? '' : 's'} on {computers} computer{computers === 1 ? '' : 's'}
          </Item>
          <Item
            icon={<BackupOutlinedIcon />}
            color={s.backupStale ? BAD : undefined}
            onClick={user?.role === 'ADMIN' ? () => nav('/settings?tab=data') : undefined}
            tooltip={s.backupStale ? 'The last backup is more than 2 days old (or there is none). Check Settings → Backups.' : 'Automatic daily backup'}
          >
            Backup: {s.lastBackupAt ? new Date(s.lastBackupAt).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' }) : 'none yet'}
          </Item>
        </>
      )}
      <Box sx={{ flex: 1 }} />
      {s && (
        <Item icon={<InfoOutlinedIcon />} tooltip="APULE version">
          v{s.version}
        </Item>
      )}
      <Item icon={<AccessTimeIcon />}>{now.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</Item>
      <ConfirmDialog
        open={changeServer}
        title="Connect to a different server?"
        confirmLabel="Change server"
        onClose={() => setChangeServer(false)}
        onConfirm={async () => {
          await bridge?.setServer(null);
          allowWindowClose();
          setAuth(null);
          location.reload();
        }}
      >
        You will be logged out and APULE will search the network for the APULE Server again. Currently connected to <b>{serverName}</b>.
      </ConfirmDialog>
    </Box>
  );
}
