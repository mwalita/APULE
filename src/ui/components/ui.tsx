/** Small Material Design 2 building blocks used across the app. */
import HelpOutlineIcon from '@mui/icons-material/HelpOutlineOutlined';
import { Alert, Avatar, Box, Button, Card, CardContent, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Snackbar, Stack, TextField, Tooltip, Typography, type SxProps, type TextFieldProps } from '@mui/material';
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { alpha } from '@mui/material/styles';
import { ACCENT, BLUE, INK } from '../theme.ts';
import { dismissToast, mk, useToasts } from '../util.tsx';
import { usePrintSettings } from './PrintSupport.tsx';

// ------------------------------------------------------------ breadcrumbs (shown in the top row of the window)

export interface Crumb {
  label: string;
  to?: string;
}
let crumbs: Crumb[] = [];
const crumbListeners = new Set<() => void>();
export function useCrumbs() {
  return useSyncExternalStore(
    (cb) => {
      crumbListeners.add(cb);
      return () => {
        crumbListeners.delete(cb);
      };
    },
    () => crumbs,
  );
}
function useSetCrumbs(list: Crumb[]) {
  const key = JSON.stringify(list);
  useEffect(() => {
    crumbs = JSON.parse(key);
    crumbListeners.forEach((l) => l());
  }, [key]);
}

// ------------------------------------------------------------ avatars & status pills

const AVATAR_COLOURS = ['#2D4FE0', '#0E7490', '#7A5AF8', '#DD2590', '#039855', '#DC6803', '#155EEF', '#BA24D5'];
export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1]![0] : '')).toUpperCase() || '?';
}
/** Initials in a coloured circle; the colour is stable for a given name. */
export function InitialsAvatar({ name, size = 36, sx }: { name: string; size?: number; sx?: SxProps }) {
  const h = [...name].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  const bg = AVATAR_COLOURS[h % AVATAR_COLOURS.length];
  return <Avatar sx={{ width: size, height: size, fontSize: size * 0.4, fontWeight: 500, bgcolor: `${bg}1A`, color: bg, ...sx }}>{initials(name)}</Avatar>;
}

type Tone = 'success' | 'error' | 'warning' | 'info' | 'neutral';
const TONES: Record<Tone, { bg: string; fg: string; dot: string }> = {
  success: { bg: '#ECFDF3', fg: '#027A48', dot: '#12B76A' },
  error: { bg: '#FEF3F2', fg: '#B42318', dot: '#F04438' },
  warning: { bg: '#FFFAEB', fg: '#B54708', dot: '#F79009' },
  info: { bg: '#EEF2FF', fg: '#2D4FE0', dot: '#2D4FE0' },
  neutral: { bg: '#F2F4F7', fg: '#344054', dot: '#98A2B3' },
};
/** Rounded pill with a coloured dot, e.g. "● Online", "● Owes MK 20,000". */
export function StatusPill({ tone, children, dot = true, size = 'small' }: { tone: Tone; children: ReactNode; dot?: boolean; size?: 'small' | 'medium' }) {
  const t = TONES[tone];
  return (
    <Box
      component="span"
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 0.75,
        px: size === 'small' ? 1 : 1.25,
        py: size === 'small' ? 0.25 : 0.5,
        borderRadius: 999,
        bgcolor: t.bg,
        color: t.fg,
        fontSize: size === 'small' ? 12 : 14,
        fontWeight: 500,
        whiteSpace: 'nowrap',
        lineHeight: 1.5,
      }}
    >
      {dot && <Box component="span" sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: t.dot }} />}
      {children}
    </Box>
  );
}

export function BalanceChip({ balance, cancelled }: { balance: number; cancelled?: boolean }) {
  if (cancelled) return <StatusPill tone="neutral">Cancelled</StatusPill>;
  if (balance > 0) return <StatusPill tone="error">Owes {mk(balance)}</StatusPill>;
  if (balance < 0) return <StatusPill tone="warning">Overpaid {mk(-balance)}</StatusPill>;
  return <StatusPill tone="success">Paid</StatusPill>;
}

function Help({ text }: { text?: string }) {
  if (!text) return null;
  return (
    <Tooltip title={text} arrow>
      <HelpOutlineIcon sx={{ fontSize: 16, color: INK.muted, cursor: 'help' }} />
    </Tooltip>
  );
}

// ------------------------------------------------------------ accent bar

/** Short straight bar in an accent colour, placed before a title (used instead of coloured card edges). */
export function AccentBar({ color, height = 18, sx }: { color?: string; height?: number; sx?: SxProps }) {
  return <Box aria-hidden sx={{ width: 4, height, borderRadius: '2px', bgcolor: color ?? 'primary.main', flexShrink: 0, ...sx }} />;
}

// ------------------------------------------------------------ page header

/**
 * Page header: big title with optional avatar and status pill, subtitle, actions on the right,
 * and a divider below (breadcrumbs appear in the window's top row).
 */
export function PageBanner({
  title,
  subtitle,
  actions,
  crumbs: crumbList,
  avatar,
  status,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  /** kept for older call sites; breadcrumbs now replace "back" links */
  back?: ReactNode;
  crumbs?: Crumb[];
  avatar?: ReactNode;
  status?: ReactNode;
}) {
  useSetCrumbs(crumbList ?? (typeof title === 'string' ? [{ label: title }] : []));
  return (
    <Box
      className="no-print"
      sx={{
        mb: 3,
        px: 3,
        py: 2.5,
        borderRadius: '8px',
        border: `1px solid ${ACCENT.bannerBorder}`,
        background: ACCENT.banner,
      }}
    >
      {/* the buttons move under the title when there is not enough room, so long names are not cut off */}
      <Stack direction="row" spacing={2} useFlexGap sx={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <Stack direction="row" spacing={2} sx={{ alignItems: 'center', minWidth: 0, flex: '1 1 340px' }}>
          {avatar}
          <Box sx={{ minWidth: 0 }}>
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
              {!avatar && <AccentBar height={28} />}
              <Typography variant="h4" component="h1" noWrap>
                {title}
              </Typography>
              {status}
            </Stack>
            {subtitle && (
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }} component="div">
                {subtitle}
              </Typography>
            )}
          </Box>
        </Stack>
        {actions && (
          <Stack direction="row" spacing={1.25} sx={{ flexShrink: 0, alignItems: 'center' }}>
            {actions}
          </Stack>
        )}
      </Stack>
    </Box>
  );
}

/** White bordered card with a title (and optional subtitle, help, actions). */
export function SectionCard({
  title,
  subtitle,
  help,
  actions,
  children,
  sx,
  noPadding,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  help?: string;
  actions?: ReactNode;
  children: ReactNode;
  accent?: boolean;
  sx?: SxProps;
  noPadding?: boolean;
}) {
  return (
    <Card sx={{ mb: 3, ...sx }}>
      {(title || actions) && (
        <Stack direction="row" spacing={2} sx={{ alignItems: 'center', justifyContent: 'space-between', px: 2.5, py: 1.75, borderBottom: `1px solid ${INK.border}`, bgcolor: ACCENT.header }}>
          <Box sx={{ minWidth: 0 }}>
            <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
              {/* accent bar before the card title */}
              <AccentBar sx={{ mr: 0.5 }} />
              {typeof title === 'string' ? <Typography variant="h6">{title}</Typography> : title}
              <Help text={help} />
            </Stack>
            {subtitle && (
              <Typography variant="body2" color="text.secondary" component="div">
                {subtitle}
              </Typography>
            )}
          </Box>
          {actions && (
            <Stack direction="row" spacing={1} sx={{ flexShrink: 0 }}>
              {actions}
            </Stack>
          )}
        </Stack>
      )}
      <CardContent sx={{ px: noPadding ? 0 : 2.5, pt: 2.25, '&:last-child': { pb: noPadding ? 1 : 2.5 } }}>{children}</CardContent>
    </Card>
  );
}

/** KPI card: label (+help) and sub-label on the left, big value and an optional change pill on the right. */
export function StatTile({
  label,
  value,
  color,
  sublabel,
  help,
  change,
  goodWhenUp = true,
  onClick,
  accent,
}: {
  label: string;
  value: ReactNode;
  color?: string;
  sublabel?: string;
  help?: string;
  /** percent change, e.g. 12.6 or -4; null hides the pill */
  change?: number | null;
  goodWhenUp?: boolean;
  onClick?: () => void;
  /** colour of the top edge (defaults to the value colour, else brand blue) */
  accent?: string;
}) {
  const edge = accent ?? color ?? BLUE.main;
  const good = change !== null && change !== undefined && (change >= 0) === goodWhenUp;
  return (
    <Card
      onClick={onClick}
      sx={{
        px: 2.25,
        py: 1.75,
        cursor: onClick ? 'pointer' : undefined,
        transition: 'box-shadow .15s',
        // a faint wash in the tile's colour (the coloured bar sits before the label)
        background: `linear-gradient(180deg, ${alpha(edge, 0.07)} 0%, #FFFFFF 65%)`,
        '&:hover': onClick ? { boxShadow: '0 4px 12px rgba(16,24,40,0.08)' } : undefined,
      }}
    >
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
        <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', minWidth: 0 }}>
          <AccentBar color={edge} height={16} />
          <Typography variant="subtitle1" sx={{ fontSize: 15 }} noWrap>
            {label}
          </Typography>
          <Help text={help} />
        </Stack>
        {change !== null && change !== undefined && (
          <Box
            component="span"
            title="Change"
            sx={{ px: 1, py: 0.25, borderRadius: 1.5, fontSize: 12, fontWeight: 500, whiteSpace: 'nowrap', bgcolor: good ? '#12B76A' : '#F04438', color: '#fff' }}
          >
            {change >= 0 ? '+' : '−'} {Math.abs(change)}%
          </Box>
        )}
      </Stack>
      <Typography sx={{ fontSize: 26, fontWeight: 500, color: color ?? INK.primary, whiteSpace: 'nowrap', mt: 0.5, lineHeight: 1.3 }}>{value}</Typography>
      {sublabel && (
        <Typography variant="body2" color="text.secondary" noWrap>
          {sublabel}
        </Typography>
      )}
    </Card>
  );
}

/** Amount in kwacha with thousands separators while typing. Value is a number or '' when empty. */
export function MoneyField({ value, onChange, ...rest }: Omit<TextFieldProps, 'value' | 'onChange'> & { value: number | ''; onChange: (v: number | '') => void }) {
  return (
    <TextField
      {...rest}
      value={value === '' ? '' : value.toLocaleString('en-US')}
      onChange={(e) => {
        const digits = e.target.value.replace(/[^\d]/g, '');
        onChange(digits === '' ? '' : Math.min(Number(digits), 1_000_000_000));
      }}
      slotProps={{ htmlInput: { inputMode: 'numeric' }, input: { startAdornment: <Box component="span" sx={{ mr: 0.5, color: 'text.secondary' }}>MK</Box> } }}
    />
  );
}

export function DateField(props: Omit<TextFieldProps, 'type'>) {
  return <TextField type="date" {...props} slotProps={{ inputLabel: { shrink: true } }} />;
}

/**
 * Renders its children into a container that only appears when printing (or saving a PDF).
 * Everything else on the page is hidden by the print stylesheet.
 */
export function PrintArea({ children }: { children: ReactNode }) {
  const { draft } = usePrintSettings();
  const [el] = useState(() => {
    const d = document.createElement('div');
    d.className = 'print-root';
    return d;
  });
  // Dot-matrix / ink-saving style unless switched off in Settings → Printouts
  el.className = draft ? 'print-root draft' : 'print-root';
  useEffect(() => {
    document.body.appendChild(el);
    printables++;
    printListeners.forEach((l) => l());
    return () => {
      el.remove();
      printables--;
      printListeners.forEach((l) => l());
    };
  }, [el]);
  return createPortal(children, el);
}

// How many printable documents are on screen (the File menu enables Print / Save as PDF only when there is one).
let printables = 0;
const printListeners = new Set<() => void>();
export function useHasPrintable() {
  return useSyncExternalStore(
    (cb) => {
      printListeners.add(cb);
      return () => {
        printListeners.delete(cb);
      };
    },
    () => printables > 0,
  );
}

/** Global snackbar stack (MD2 snackbars, bottom-left). */
export function Notifier() {
  const toasts = useToasts();
  const t = toasts[0];
  return (
    <Snackbar
      key={t?.id}
      open={!!t}
      // Messages from colleagues stay longer than "Saved" confirmations.
      autoHideDuration={t?.severity === 'error' ? 8000 : t?.severity === 'info' ? 10000 : 3500}
      onClose={(_, reason) => reason !== 'clickaway' && t && dismissToast(t.id)}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      sx={{ bottom: { xs: 44 } }} // above the status bar
    >
      {t ? (
        <Alert
          variant="filled"
          severity={t.severity}
          onClose={() => dismissToast(t.id)}
          sx={{ minWidth: 320, maxWidth: 560, boxShadow: 6 }}
          action={
            t.action ? (
              <Stack direction="row" sx={{ alignItems: 'center' }}>
                <Button
                  color="inherit"
                  size="small"
                  onClick={() => {
                    t.action!.onClick();
                    dismissToast(t.id);
                  }}
                >
                  {t.action.label}
                </Button>
              </Stack>
            ) : undefined
          }
        >
          {t.message}
        </Alert>
      ) : undefined}
    </Snackbar>
  );
}

// ------------------------------------------------------------ confirm a destructive action

/** "Are you sure?" box for deleting or removing something. The red button runs onConfirm. */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel = 'Delete',
  busy,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        <Typography variant="body2" component="div">
          {children}
        </Typography>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} autoFocus>
          Cancel
        </Button>
        <Button color="error" variant="contained" disabled={busy} onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
