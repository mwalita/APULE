import DnsIcon from '@mui/icons-material/Dns';
import { Alert, Box, Button, Card, CardContent, CircularProgress, Link, List, ListItemButton, ListItemIcon, ListItemText, Stack, TextField, Typography } from '@mui/material';
import { useEffect, useState, type ReactNode } from 'react';
import { DEFAULT_PORT, DEFAULT_SERVER_URL, SERVER_HOSTNAME, type UserDTO } from '../../shared/api.ts';
import { api, bridge, setAuth, setBaseUrl } from '../api.ts';
import { ApuleLogo } from '../components/Logo.tsx';
import { ROLE } from '../role.tsx';
import { BLUE } from '../theme.ts';

function StartCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: `linear-gradient(160deg, ${ROLE.colour} 0%, ${ROLE.colour} 45%, #F5F7FA 45.1%)` }}>
      <Card elevation={8} sx={{ width: 460, overflow: 'hidden' }}>
        <Box sx={{ bgcolor: ROLE.colour, color: '#fff', px: 3, pt: 2, pb: 2.5, textAlign: 'center', position: 'relative' }}>
          <Box
            sx={{ position: 'absolute', top: 12, right: 12, display: 'inline-flex', alignItems: 'center', gap: 0.5, px: 1, py: 0.25, borderRadius: 1, bgcolor: 'rgba(255,255,255,0.16)', fontSize: 11, fontWeight: 700, letterSpacing: '0.06em', '& svg': { fontSize: 14 } }}
          >
            {ROLE.icon}
            {ROLE.label.toUpperCase()}
          </Box>
          <ApuleLogo size={150} bg={ROLE.colour} sx={{ mx: 'auto' }} />
          <Typography variant="h6" sx={{ mt: 0.5 }}>
            {title}
          </Typography>
        </Box>
        <CardContent sx={{ p: 3 }}>
          <Stack spacing={2.5}>{children}</Stack>
        </CardContent>
      </Card>
    </Box>
  );
}

/** Client only: connect to the APULE Server by its network name (apule-server.local). */
export function ConnectPage({ onConnected, error }: { onConnected: (url: string) => void; error?: string }) {
  const [found, setFound] = useState<{ name: string; url: string }[] | null>(null);
  const [manual, setManual] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(error ?? '');

  const scan = async () => {
    setFound(null);
    setFound((await bridge?.discover()) ?? []);
  };
  useEffect(() => {
    void scan();
  }, []);

  const tryUrl = async (url: string) => {
    setBusy(true);
    setMsg('');
    try {
      setBaseUrl(url);
      const h = await api<{ app: string }>('/api/health');
      if (h.app !== 'apule') throw new Error('That is not an APULE Server');
      // Remember a non-standard address only if it was typed in; the standard name is the default anyway.
      await bridge?.setServer(url === DEFAULT_SERVER_URL ? null : url);
      onConnected(url);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const manualUrl = () => {
    const s = manual.trim();
    if (/^https?:\/\//.test(s)) return s;
    return s.includes(':') ? `http://${s}` : `http://${s}:${DEFAULT_PORT}`;
  };

  return (
    <StartCard title="Connect to the APULE Server">
      <Typography variant="body2">
        This computer looks for the server by its network name <b>{SERVER_HOSTNAME}</b>. The APULE Server must be running on the main office
        computer, and this computer must be on the same Wi-Fi.
      </Typography>
      {msg && <Alert severity="error">{msg}</Alert>}
      <Button variant="contained" size="large" startIcon={<DnsIcon />} disabled={busy} onClick={() => tryUrl(DEFAULT_SERVER_URL)}>
        {busy ? 'Connecting…' : `Connect to ${SERVER_HOSTNAME}`}
      </Button>
      {found === null ? (
        <Stack sx={{ alignItems: 'center' }} direction="row" spacing={1}>
          <CircularProgress size={18} /> <Typography variant="body2">Searching the network…</Typography>
        </Stack>
      ) : found.length ? (
        <List dense disablePadding>
          {found.map((f) => (
            <ListItemButton key={f.url} onClick={() => tryUrl(f.url)} disabled={busy}>
              <ListItemIcon>
                <DnsIcon color="primary" />
              </ListItemIcon>
              <ListItemText primary={f.name} secondary={f.url.replace(/^http:\/\//, '')} />
            </ListItemButton>
          ))}
        </List>
      ) : (
        <Typography variant="body2" color="text.secondary">
          No server answered on the network. <Link component="button" onClick={scan}>Search again</Link>
        </Typography>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (manual.trim()) void tryUrl(manualUrl());
        }}
      >
        <Stack sx={{ alignItems: 'flex-start' }} direction="row" spacing={1}>
          <TextField label="Other server name or address" helperText="Only if told to use a different one" value={manual} onChange={(e) => setManual(e.target.value)} />
          <Button type="submit" variant="outlined" disabled={busy || !manual.trim()} sx={{ height: 40 }}>
            Connect
          </Button>
        </Stack>
      </form>
    </StartCard>
  );
}

/** Primary only, first run: create the administrator account. */
export function SetupPage({ onDone }: { onDone: () => void }) {
  const [f, setF] = useState({ username: 'admin', fullName: '', password: '', confirm: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (f.password !== f.confirm) return setErr('The passwords do not match');
    setBusy(true);
    try {
      const r = await api<{ token: string; user: UserDTO }>('/api/setup', {
        method: 'POST',
        body: { username: f.username, fullName: f.fullName, password: f.password },
      });
      setAuth(r.token, r.user);
      onDone();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <StartCard title="Welcome - create the administrator">
      <Typography variant="body2">
        This computer is the APULE Server. Create the first administrator account. You can add other staff afterwards under Users.
      </Typography>
      {err && <Alert severity="error">{err}</Alert>}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Stack spacing={2}>
          <TextField label="Your full name" required autoFocus value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} />
          <TextField label="Username" required value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} />
          <TextField label="Password" type="password" required helperText="At least 6 characters" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
          <TextField label="Confirm password" type="password" required value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} />
          <Button type="submit" variant="contained" size="large" disabled={busy}>
            Create administrator
          </Button>
        </Stack>
      </form>
    </StartCard>
  );
}

export function LoginPage({ onChangeServer }: { onChangeServer?: () => void }) {
  const [f, setF] = useState({ username: '', password: '' });
  const [err, setErr] = useState('');
  // e.g. logged out automatically after inactivity
  const [reason] = useState(() => {
    const r = sessionStorage.getItem('apule.logoutReason');
    sessionStorage.removeItem('apule.logoutReason');
    return r;
  });
  const [busy, setBusy] = useState(false);
  return (
    <StartCard title="Log in">
      {reason && !err && <Alert severity="info">{reason}</Alert>}
      {err && <Alert severity="error">{err}</Alert>}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setErr('');
          try {
            const r = await api<{ token: string; user: UserDTO }>('/api/auth/login', { method: 'POST', body: f });
            setAuth(r.token, r.user);
          } catch (e) {
            setErr((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <Stack spacing={2}>
          <TextField label="Username" autoFocus required value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} />
          <TextField label="Password" type="password" required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
          <Button type="submit" variant="contained" size="large" disabled={busy}>
            Log in
          </Button>
        </Stack>
      </form>
      {onChangeServer && (
        <Link component="button" variant="body2" onClick={onChangeServer} sx={{ alignSelf: 'flex-start' }}>
          Connect to a different server
        </Link>
      )}
    </StartCard>
  );
}
