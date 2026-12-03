/** My profile: my name, my password, and information about this session and computer. */
import LockResetOutlinedIcon from '@mui/icons-material/LockResetOutlined';
import LogoutOutlinedIcon from '@mui/icons-material/LogoutOutlined';
import PowerSettingsNewOutlinedIcon from '@mui/icons-material/PowerSettingsNewOutlined';
import { Alert, Box, Button, Stack, TextField, Typography } from '@mui/material';
import { useEffect, useState } from 'react';
import { SERVER_HOSTNAME, type UserDTO } from '../../shared/api.ts';
import { api, bridge, currentUser, getBaseUrl, getToken, isPrimary, setAuth } from '../api.ts';
import { InitialsAvatar, PageBanner, SectionCard, StatusPill } from '../components/ui.tsx';
import { requestExit, useUnsavedChanges } from '../session.tsx';
import { notifyError, notifyOk, useApi } from '../util.tsx';

export function ProfilePage() {
  const user = currentUser()!;
  const [name, setName] = useState(user.fullName);
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' });
  const [info, setInfo] = useState<{ hostname: string; version: string } | null>(null);
  const { data: settings } = useApi<Record<string, string>>(['settings'], '/api/settings');
  useEffect(() => {
    bridge?.info().then(setInfo).catch(() => setInfo(null));
  }, []);
  useUnsavedChanges(name.trim() !== user.fullName, 'My profile - name');
  useUnsavedChanges(!!(pw.current || pw.next || pw.confirm), 'My profile - new password');

  const saveName = async () => {
    try {
      const r = await api<{ user: UserDTO }>('/api/auth/me', { method: 'PATCH', body: { fullName: name.trim() } });
      setAuth(getToken(), r.user);
      notifyOk('Your name was saved');
    } catch (e) {
      notifyError(e);
    }
  };
  const savePassword = async () => {
    if (pw.next !== pw.confirm) return notifyError(new Error('The new passwords do not match'));
    try {
      await api('/api/auth/me', { method: 'PATCH', body: { currentPassword: pw.current, newPassword: pw.next } });
      setPw({ current: '', next: '', confirm: '' });
      notifyOk('Your password was changed. Use it next time you log in.');
    } catch (e) {
      notifyError(e);
    }
  };
  const idle = settings?.idle_logout_minutes === undefined || settings.idle_logout_minutes === '' ? 30 : Number(settings.idle_logout_minutes);

  return (
    <>
      <PageBanner
        title={user.fullName}
        crumbs={[{ label: 'My profile' }]}
        avatar={<InitialsAvatar name={user.fullName} size={64} />}
        status={<StatusPill tone="info" dot={false}>{user.role === 'ADMIN' ? 'Administrator' : 'Clerk'}</StatusPill>}
        subtitle={`Username: ${user.username}`}
        actions={
          <>
            <Button variant="outlined" startIcon={<LogoutOutlinedIcon />} onClick={() => requestExit('logout')}>
              Log out
            </Button>
            {bridge && (
              <Button variant="outlined" color={isPrimary ? 'error' : 'inherit'} startIcon={<PowerSettingsNewOutlinedIcon />} onClick={() => requestExit('exit')}>
                {isPrimary ? 'Stop server and exit' : 'Exit APULE'}
              </Button>
            )}
          </>
        }
      />
      <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 3, alignItems: 'start' }}>
        <Box>
          <SectionCard
            title="My details"
            subtitle="The name shown on receipts you issue and in the activity log"
            actions={
              <Button variant="contained" disabled={!name.trim() || name.trim() === user.fullName} onClick={saveName}>
                Save
              </Button>
            }
          >
            <Stack spacing={2}>
              <TextField label="Full name" value={name} onChange={(e) => setName(e.target.value)} />
              <TextField label="Username" value={user.username} disabled helperText="Ask an administrator to change your username or role" />
            </Stack>
          </SectionCard>
          <SectionCard
            title="Change my password"
            subtitle="At least 6 characters. Never share your password: everything you do is recorded under your name."
            actions={
              <Button variant="contained" startIcon={<LockResetOutlinedIcon />} disabled={!pw.current || pw.next.length < 6 || pw.next !== pw.confirm} onClick={savePassword}>
                Change password
              </Button>
            }
          >
            <Stack spacing={2}>
              <TextField label="Current password" type="password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} />
              <TextField label="New password" type="password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} />
              <TextField
                label="Confirm new password"
                type="password"
                value={pw.confirm}
                error={!!pw.confirm && pw.confirm !== pw.next}
                helperText={pw.confirm && pw.confirm !== pw.next ? 'Does not match the new password' : ' '}
                onChange={(e) => setPw({ ...pw, confirm: e.target.value })}
              />
            </Stack>
          </SectionCard>
        </Box>
        <Box>
          <SectionCard title="This session">
            <Stack spacing={1}>
              <Row k="Computer" v={info?.hostname ?? '-'} />
              <Row k="This app" v={`${isPrimary ? 'APULE Server' : 'APULE Workstation'} · version ${info?.version ?? '-'}`} />
              <Row k="Server" v={isPrimary ? `This computer (${SERVER_HOSTNAME})` : getBaseUrl().replace(/^https?:\/\//, '')} />
              <Row k="Automatic log-out" v={idle ? `after ${idle} minutes without activity` : 'off'} />
            </Stack>
          </SectionCard>
          <SectionCard title="When you leave the computer">
            <Alert severity="info" icon={false} sx={{ bgcolor: '#F9FAFB', border: '1px solid', borderColor: 'divider', color: 'text.primary' }}>
              <Typography variant="body2" component="div">
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                  <li>Use <b>Log out</b> (File menu or here) when someone else will use this computer.</li>
                  <li>
                    Use <b>{isPrimary ? 'Stop server and exit' : 'Exit'}</b> at the end of the day. APULE asks first, warns about unsaved work and logs you out.
                  </li>
                  {isPrimary && <li>Closing the server window does not stop the server; it keeps running in the system tray for the workstations.</li>}
                  {idle > 0 && <li>If you forget, APULE logs you out by itself after {idle} minutes without activity.</li>}
                </ul>
              </Typography>
            </Alert>
          </SectionCard>
        </Box>
      </Box>
    </>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <Stack direction="row" spacing={2}>
      <Typography variant="body2" color="text.secondary" sx={{ width: 150, flexShrink: 0 }}>
        {k}
      </Typography>
      <Typography variant="body2">{v}</Typography>
    </Stack>
  );
}
