/**
 * Session rules (the "exit policy"):
 *  - Exiting or logging out always asks first, and says what will happen.
 *  - Nothing is lost silently: open forms with unsaved changes are listed; while something is still
 *    being saved, exiting waits until it has finished.
 *  - Exiting always logs you out of this computer.
 *  - On the Server: workstations are warned about, and a backup is offered before the server stops.
 *    Closing the server window only hides it to the system tray (the server keeps running).
 *  - Automatic log-out after a period without activity (Settings → General), with a one-minute warning.
 */
import AccountCircleOutlinedIcon from '@mui/icons-material/AccountCircleOutlined';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Link,
  List,
  ListItem,
  ListItemText,
  Typography,
} from '@mui/material';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, bridge, currentBusyLabel, currentUser, isPrimary, setAuth, subscribeBusy } from './api.ts';
import { notify, useApi } from './util.tsx';

// ------------------------------------------------------------ small store helper

function store<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set: (v: T) => {
      value = v;
      listeners.forEach((l) => l());
    },
    subscribe: (cb: () => void) => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
  };
}

// ------------------------------------------------------------ unsaved changes

const unsaved = store<{ id: number; label: string }[]>([]);
let unsavedSeq = 0;

/** Call from a form: while `dirty` is true, exiting or logging out will warn that `label` has unsaved changes. */
export function useUnsavedChanges(dirty: boolean, label: string) {
  useEffect(() => {
    if (!dirty) return;
    const id = ++unsavedSeq;
    unsaved.set([...unsaved.get(), { id, label }]);
    return () => unsaved.set(unsaved.get().filter((u) => u.id !== id));
  }, [dirty, label]);
}

// ------------------------------------------------------------ exit / log-out requests

type ExitMode = 'exit' | 'logout';
const exitRequest = store<ExitMode | null>(null);
export const requestExit = (mode: ExitMode = 'exit') => exitRequest.set(mode);

/** Allow the window to close (otherwise closing a Workstation window shows the exit dialog). */
let closeAllowed = false;
export function allowWindowClose() {
  closeAllowed = true;
}

/** Logs out because of inactivity: the login screen explains why. */
function logoutForInactivity(minutes: number) {
  sessionStorage.setItem('apule.logoutReason', `You were logged out after ${minutes} minutes without activity.`);
  setAuth(null);
}

// ------------------------------------------------------------ components (mounted once in the shell)

export function SessionGuards() {
  const mode = useSyncExternalStore(exitRequest.subscribe, exitRequest.get);

  // Workstation: closing the window (X or Alt+F4) goes through the exit dialog.
  useEffect(() => {
    if (!bridge || isPrimary) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (closeAllowed) return;
      e.preventDefault();
      e.returnValue = '';
      requestExit('exit');
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  return (
    <>
      <IdleLogout />
      {mode && <ExitDialog mode={mode} onClose={() => exitRequest.set(null)} />}
    </>
  );
}

function IdleLogout() {
  const { data } = useApi<Record<string, string>>(['settings'], '/api/settings');
  const raw = data?.idle_logout_minutes;
  const minutes = raw === undefined || raw === '' ? 30 : Number(raw);
  const last = useRef(Date.now());
  const warned = useRef(false);
  useEffect(() => {
    if (!minutes) return;
    const bump = () => {
      last.current = Date.now();
      warned.current = false;
    };
    const events = ['mousemove', 'mousedown', 'keydown', 'wheel', 'touchstart'] as const;
    events.forEach((ev) => window.addEventListener(ev, bump, { passive: true }));
    const t = setInterval(() => {
      if (currentBusyLabel()) return bump(); // never log out in the middle of saving
      const idle = Date.now() - last.current;
      const limit = minutes * 60_000;
      if (idle >= limit) logoutForInactivity(minutes);
      else if (idle >= limit - 60_000 && !warned.current) {
        warned.current = true;
        notify('info', 'You will be logged out in 1 minute because there has been no activity.', { label: 'Stay logged in', onClick: bump });
      }
    }, 5_000);
    return () => {
      clearInterval(t);
      events.forEach((ev) => window.removeEventListener(ev, bump));
    };
  }, [minutes]);
  return null;
}

function ExitDialog({ mode, onClose }: { mode: ExitMode; onClose: () => void }) {
  const nav = useNavigate();
  const user = currentUser();
  const admin = user?.role === 'ADMIN';
  const pending = useSyncExternalStore(unsaved.subscribe, unsaved.get);
  const busyLabel = useSyncExternalStore(subscribeBusy, currentBusyLabel);
  const { data: status } = useApi<any>(['status'], '/api/status');
  const others: number = status ? new Set(status.online.map((o: any) => o.computer ?? o.ip)).size : 0;
  const [backupFirst, setBackupFirst] = useState(true);
  const [working, setWorking] = useState(false);
  const exiting = mode === 'exit';
  const stopsServer = exiting && isPrimary;

  const finish = async () => {
    setWorking(true);
    try {
      if (stopsServer && admin && backupFirst) await api('/api/backups', { method: 'POST' });
    } catch (e) {
      notify('error', `Backup failed: ${(e as Error).message}. The server was not stopped.`);
      setWorking(false);
      return;
    }
    if (exiting) {
      allowWindowClose();
      setAuth(null);
      await bridge?.quit();
    } else {
      setAuth(null);
      onClose();
    }
  };

  const title = stopsServer ? 'Stop APULE Server and exit?' : exiting ? 'Exit APULE?' : 'Log out?';
  return (
    <Dialog open onClose={working ? undefined : onClose} fullWidth maxWidth="sm">
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        {busyLabel && (
          <Alert severity="warning" sx={{ mb: 2 }}>
            APULE is still working ({busyLabel.replace(/…$/, '')}). Please wait until it has finished.
          </Alert>
        )}
        {pending.length > 0 && (
          <Alert severity="error" sx={{ mb: 2 }}>
            <b>Unsaved changes will be lost:</b>
            <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
              {pending.map((p) => (
                <li key={p.id}>{p.label}</li>
              ))}
            </Box>
            Cancel to go back and save them.
          </Alert>
        )}
        <Typography variant="body2" sx={{ fontWeight: 500, mb: 0.5 }}>
          What happens when you {exiting ? 'exit' : 'log out'}:
        </Typography>
        <List dense disablePadding sx={{ listStyle: 'disc', pl: 2.5, '& li': { display: 'list-item', py: 0.25, px: 0 } }}>
          <ListItem>
            <ListItemText primary={`${user?.fullName ?? 'You'} will be logged out of APULE on this computer. The next person must log in with their own account.`} />
          </ListItem>
          {exiting && !isPrimary && (
            <ListItem>
              <ListItemText primary="Nothing is stored on this workstation: all records stay safely on the APULE Server." />
            </ListItem>
          )}
          {stopsServer && (
            <>
              <ListItem>
                <ListItemText primary={`Every workstation (${others} computer${others === 1 ? '' : 's'} connected now) will lose its connection until APULE Server is started again.`} />
              </ListItem>
              <ListItem>
                <ListItemText primary="To keep the server running for others, cancel and just close the window: it stays in the system tray." />
              </ListItem>
            </>
          )}
          {!exiting && (
            <ListItem>
              <ListItemText primary="APULE stays open for the next person to log in." />
            </ListItem>
          )}
        </List>
        {stopsServer && admin && (
          <FormControlLabel sx={{ mt: 1 }} control={<Checkbox checked={backupFirst} onChange={(e) => setBackupFirst(e.target.checked)} />} label="Make a backup before stopping (recommended)" />
        )}
        <Box sx={{ mt: 2, display: 'flex', alignItems: 'center', gap: 1 }}>
          <AccountCircleOutlinedIcon fontSize="small" color="action" />
          <Link
            component="button"
            variant="body2"
            onClick={() => {
              onClose();
              nav('/profile');
            }}
          >
            Profile settings
          </Link>
          <Typography variant="body2" color="text.secondary">
            · change your name or password before you go
          </Typography>
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={working} autoFocus>
          Cancel
        </Button>
        {exiting && (
          <Button onClick={() => requestExit('logout')} disabled={working}>
            Log out only
          </Button>
        )}
        <Button variant="contained" color={stopsServer ? 'error' : 'primary'} disabled={!!busyLabel || working} onClick={finish}>
          {pending.length ? (exiting ? 'Discard changes and exit' : 'Discard changes and log out') : stopsServer ? 'Stop server and exit' : exiting ? 'Exit' : 'Log out'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
