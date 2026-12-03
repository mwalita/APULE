/**
 * Centred "work in progress" indicator. It appears when the user is waiting for something:
 *  - any change being saved (every non-GET request, see api.ts)
 *  - long tasks started with withBusy() (PDFs, exports, imports, restores)
 *  - a page loading its data for the first time
 * Background refreshes (polling, live updates, search-as-you-type) never show it.
 * It waits a moment before appearing so quick actions don't flicker, and it blocks clicks while shown.
 */
import { Box, CircularProgress, Fade, Paper, Typography } from '@mui/material';
import { useIsFetching, useIsMutating } from '@tanstack/react-query';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { currentBusyLabel, subscribeBusy } from '../api.ts';
import { ROLE } from '../role.tsx';
import { INK } from '../theme.ts';
import { ApuleMark } from './Logo.tsx';

const SHOW_AFTER_MS = 250;
const MIN_VISIBLE_MS = 400;

export function BusyOverlay() {
  const label = useSyncExternalStore(subscribeBusy, currentBusyLabel);
  const mutating = useIsMutating();
  const firstLoads = useIsFetching({
    predicate: (q) => q.state.data === undefined && q.state.fetchStatus === 'fetching' && !q.meta?.silent,
  });
  const active = !!label || mutating > 0 || firstLoads > 0;
  const text = label || (mutating ? 'Saving…' : 'Loading…');

  const [visible, setVisible] = useState(false);
  const shownAt = useRef(0);
  useEffect(() => {
    if (active) {
      const t = setTimeout(() => {
        shownAt.current = Date.now();
        setVisible(true);
      }, SHOW_AFTER_MS);
      return () => clearTimeout(t);
    }
    if (!visible) return;
    const t = setTimeout(() => setVisible(false), Math.max(0, MIN_VISIBLE_MS - (Date.now() - shownAt.current)));
    return () => clearTimeout(t);
  }, [active, visible]);

  return (
    <Fade in={visible} timeout={{ enter: 150, exit: 200 }} unmountOnExit>
      <Box
        role="status"
        aria-live="polite"
        className="no-print"
        sx={{
          position: 'fixed',
          inset: 0,
          zIndex: 2000, // above dialogs and menus
          display: 'grid',
          placeItems: 'center',
          bgcolor: 'rgba(242,244,247,0.55)',
          backdropFilter: 'blur(1.5px)',
          cursor: 'progress',
        }}
      >
        <Paper
          elevation={0}
          sx={{ px: 4, py: 3, minWidth: 240, textAlign: 'center', borderRadius: 3, border: `1px solid ${INK.border}`, boxShadow: '0 12px 32px rgba(16,24,40,0.16)' }}
        >
          <Box sx={{ position: 'relative', width: 72, height: 72, mx: 'auto' }}>
            <CircularProgress size={72} thickness={2.6} sx={{ color: ROLE.colour, position: 'absolute', inset: 0 }} />
            <ApuleMark size={44} variant="tile" bg={ROLE.colour} sx={{ position: 'absolute', top: 14, left: 14 }} />
          </Box>
          <Typography sx={{ mt: 2, fontWeight: 500, color: INK.primary }}>{active ? text : 'Done'}</Typography>
          <Typography variant="caption" sx={{ color: INK.muted }}>
            Please wait
          </Typography>
        </Paper>
      </Box>
    </Fade>
  );
}
