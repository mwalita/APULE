import { Alert, Box, Button, CircularProgress, Stack } from '@mui/material';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { HashRouter } from 'react-router-dom';
import { API_VERSION } from '../shared/api.ts';
import { api, bridge, currentUser, getBaseUrl, isPrimary, loadComputerName, onAuthChange, setBaseUrl, startLiveUpdates } from './api.ts';
import { ConnectPage, LoginPage, SetupPage } from './pages/Start.tsx';
import { Shell } from './Shell.tsx';

type Phase = { kind: 'loading' } | { kind: 'connect'; error?: string } | { kind: 'setup' } | { kind: 'ready'; versionWarning?: string };

let authVersion = 0;
const subscribeAuth = (cb: () => void) =>
  onAuthChange(() => {
    authVersion++;
    cb();
  });

export function App() {
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  useSyncExternalStore(subscribeAuth, () => authVersion);
  const user = currentUser();

  const check = async () => {
    setPhase({ kind: 'loading' });
    if (!isPrimary) {
      const saved = await bridge?.getServer();
      if (!saved) return setPhase({ kind: 'connect' });
      setBaseUrl(saved);
    }
    try {
      const h = await api<{ app: string; apiVersion: number; version: string; needsSetup: boolean }>('/api/health');
      if (h.needsSetup)
        return setPhase(isPrimary ? { kind: 'setup' } : { kind: 'connect', error: 'The server has not been set up yet. Finish setup on the server computer first.' });
      const info = await bridge?.info();
      const versionWarning =
        h.apiVersion !== API_VERSION
          ? 'This program and the APULE Server are different versions. Please install the same version on all computers.'
          : info && info.version !== h.version && h.version !== 'dev'
            ? `The server is version ${h.version}, this computer has ${info.version}.`
            : undefined;
      await loadComputerName();
      setPhase({ kind: 'ready', versionWarning });
      startLiveUpdates();
    } catch (e) {
      if (isPrimary) setPhase({ kind: 'connect', error: (e as Error).message });
      else setPhase({ kind: 'connect', error: `Could not reach the APULE Server at ${getBaseUrl().replace(/^https?:\/\//, '')}. ${(e as Error).message}` });
    }
  };

  useEffect(() => {
    void check();
  }, []);

  if (phase.kind === 'loading')
    return (
      <Box sx={{ height: '100vh', display: 'grid', placeItems: 'center' }}>
        <CircularProgress />
      </Box>
    );
  if (phase.kind === 'connect') {
    if (isPrimary)
      return (
        <Box sx={{ height: '100vh', display: 'grid', placeItems: 'center' }}>
          <Stack spacing={2} sx={{ maxWidth: 480 }}>
            <Alert severity="error" variant="filled">
              The server is not responding. {phase.error}
            </Alert>
            <Button variant="contained" onClick={check}>
              Try again
            </Button>
          </Stack>
        </Box>
      );
    return <ConnectPage error={phase.error} onConnected={() => void check()} />;
  }
  if (phase.kind === 'setup') return <SetupPage onDone={() => void check()} />;
  if (!user)
    return (
      <LoginPage
        onChangeServer={
          isPrimary
            ? undefined
            : async () => {
                await bridge?.setServer(null);
                setPhase({ kind: 'connect' });
              }
        }
      />
    );
  return (
    <HashRouter>
      <Shell versionWarning={phase.versionWarning} />
    </HashRouter>
  );
}
