/** Thin bar along the bottom of the window with live information about the office and the system. */
import AccessTimeIcon from '@mui/icons-material/AccessTime';
import BackupIcon from '@mui/icons-material/Backup';
import ComputerIcon from '@mui/icons-material/Computer';
import DnsIcon from '@mui/icons-material/Dns';
import PaymentsIcon from '@mui/icons-material/Payments';
import PeopleIcon from '@mui/icons-material/People';
import ScheduleIcon from '@mui/icons-material/Schedule';
import { Box, ButtonBase, Stack, Tooltip, Typography } from '@mui/material';
import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { SERVER_HOSTNAME } from '../../shared/api.ts';
import { currentUser, getBaseUrl, isPrimary, onConnectionChange, type ConnectionState } from '../api.ts';
import { mk, useApi } from '../util.tsx';
import { openNotifications } from './NotificationCenter.tsx';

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

function Item({ icon, children, tooltip, onClick, color }: { icon: ReactNode; children: ReactNode; tooltip?: ReactNode; onClick?: () => void; color?: string }) {
  // Plain box when not clickable: a disabled button ignores the mouse, which would also hide its tooltip.
  const content = (
    <Box
      component={onClick ? ButtonBase : 'div'}
      onClick={onClick}
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        cursor: onClick ? 'pointer' : 'default',
        height: STATUS_BAR_HEIGHT,
        px: 1.25,
        gap: 0.75,
        color: color ?? 'inherit',
        borderRight: '1px solid rgba(0,0,0,0.08)',
        '&:hover': onClick ? { bgcolor: '#E3F2FD' } : undefined,
        '& svg': { fontSize: 16, color: color ?? 'primary.main' },
      }}
    >
      {icon}
      <Typography variant="caption" sx={{ whiteSpace: 'nowrap', fontSize: 12 }}>
        {children}
      </Typography>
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
  useEffect(() => onConnectionChange(setConn), []);
  const { data: s } = useApi<Status>(['status'], '/api/status', { refetchInterval: 60_000 });

  const server = isPrimary ? 'This computer is the server' : getBaseUrl().replace(/^https?:\/\//, '').replace(/:\d+$/, '') || SERVER_HOSTNAME;
  const connColor = conn === 'connected' ? '#2E7D32' : conn === 'connecting' ? '#F9A825' : '#C62828';
  const computers = s ? new Set(s.online.map((o) => o.computer ?? o.ip)).size : 0;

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
        color: 'text.primary',
        borderTop: '1px solid rgba(0,0,0,0.12)',
        display: 'flex',
        alignItems: 'center',
        boxShadow: '0 -1px 3px rgba(0,0,0,0.06)',
        overflow: 'hidden',
      }}
    >
      <Item
        icon={<Box sx={{ width: 9, height: 9, borderRadius: '50%', bgcolor: connColor }} />}
        tooltip={conn === 'connected' ? 'Connected to the APULE Server' : 'Not connected - trying again'}
      >
        <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }} component="span">
          <DnsIcon sx={{ fontSize: 16 }} />
          <span>{server}</span>
        </Stack>
      </Item>
      {s && (
        <>
          <Item
            icon={<PaymentsIcon />}
            onClick={() => nav('/reports')}
            tooltip="Money received today (course payments + RTD fees - refunds). Click for reports."
          >
            Today: <b>{mk(s.today.cashIn)}</b> · {s.today.receipts} receipt{s.today.receipts === 1 ? '' : 's'}
          </Item>
          <Item icon={<PeopleIcon />} onClick={() => nav('/reports')} tooltip="Students who currently owe money">
            Owing: {s.owing.count.toLocaleString()} · {mk(s.owing.total)}
          </Item>
          <Item
            icon={<ScheduleIcon />}
            color={s.late.count ? '#E65100' : undefined}
            onClick={() => openNotifications('reminders')}
            tooltip={`Owing money with no payment for ${s.late.days}+ days. Click to see the list.`}
          >
            Late: {s.late.count}
          </Item>
          <Item
            icon={<ComputerIcon />}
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
            Online: {s.online.length} user{s.online.length === 1 ? '' : 's'} on {computers} computer{computers === 1 ? '' : 's'}
          </Item>
          <Item
            icon={<BackupIcon />}
            color={s.backupStale ? '#C62828' : undefined}
            onClick={user?.role === 'ADMIN' ? () => nav('/settings') : undefined}
            tooltip={s.backupStale ? 'The last backup is more than 2 days old (or there is none). Check Settings → Backups.' : 'Automatic daily backup'}
          >
            Backup: {s.lastBackupAt ? new Date(s.lastBackupAt).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' }) : 'none yet'}
          </Item>
        </>
      )}
      <Box sx={{ flex: 1 }} />
      {s && (
        <Item icon={<span />} tooltip="APULE version">
          v{s.version}
        </Item>
      )}
      <Item icon={<AccessTimeIcon />}>{now.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</Item>
    </Box>
  );
}
