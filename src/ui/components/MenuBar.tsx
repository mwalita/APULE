/**
 * Desktop-style menu bar (File, Students, Receipts, Reports, View, Tools, Help) with icons and keyboard shortcuts.
 * Clicking a menu opens it; while one is open, moving the mouse to another opens that one (like Windows menus).
 */
import AccountBalanceWalletOutlinedIcon from '@mui/icons-material/AccountBalanceWalletOutlined';
import AccountCircleOutlinedIcon from '@mui/icons-material/AccountCircleOutlined';
import AddCardOutlinedIcon from '@mui/icons-material/AddCardOutlined';
import ArrowBackOutlinedIcon from '@mui/icons-material/ArrowBackOutlined';
import ArrowForwardOutlinedIcon from '@mui/icons-material/ArrowForwardOutlined';
import BackupOutlinedIcon from '@mui/icons-material/BackupOutlined';
import BarChartOutlinedIcon from '@mui/icons-material/BarChartOutlined';
import ChatBubbleOutlineOutlinedIcon from '@mui/icons-material/ChatBubbleOutlineOutlined';
import DashboardOutlinedIcon from '@mui/icons-material/DashboardOutlined';
import DateRangeOutlinedIcon from '@mui/icons-material/DateRangeOutlined';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';
import FitScreenOutlinedIcon from '@mui/icons-material/FitScreenOutlined';
import HistoryOutlinedIcon from '@mui/icons-material/HistoryOutlined';
import HelpOutlineOutlinedIcon from '@mui/icons-material/HelpOutlineOutlined';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import MenuBookOutlinedIcon from '@mui/icons-material/MenuBookOutlined';
import KeyboardOutlinedIcon from '@mui/icons-material/KeyboardOutlined';
import LanOutlinedIcon from '@mui/icons-material/LanOutlined';
import LogoutOutlinedIcon from '@mui/icons-material/LogoutOutlined';
import ManageAccountsOutlinedIcon from '@mui/icons-material/ManageAccountsOutlined';
import NotificationsNoneOutlinedIcon from '@mui/icons-material/NotificationsNoneOutlined';
import PaymentsOutlinedIcon from '@mui/icons-material/PaymentsOutlined';
import PeopleAltOutlinedIcon from '@mui/icons-material/PeopleAltOutlined';
import PersonAddAltOutlinedIcon from '@mui/icons-material/PersonAddAltOutlined';
import PictureAsPdfOutlinedIcon from '@mui/icons-material/PictureAsPdfOutlined';
import PowerSettingsNewOutlinedIcon from '@mui/icons-material/PowerSettingsNewOutlined';
import PrintOutlinedIcon from '@mui/icons-material/PrintOutlined';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import ScheduleOutlinedIcon from '@mui/icons-material/ScheduleOutlined';
import SchoolOutlinedIcon from '@mui/icons-material/SchoolOutlined';
import SearchOutlinedIcon from '@mui/icons-material/SearchOutlined';
import SellOutlinedIcon from '@mui/icons-material/SellOutlined';
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined';
import TuneOutlinedIcon from '@mui/icons-material/TuneOutlined';
import ZoomInOutlinedIcon from '@mui/icons-material/ZoomInOutlined';
import ZoomOutOutlinedIcon from '@mui/icons-material/ZoomOutOutlined';
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Link,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableRow,
  Typography,
} from '@mui/material';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { SERVER_HOSTNAME } from '../../shared/api.ts';
import { DEVELOPER, shortcutRows } from '../../shared/help.ts';

export { shortcutRows };
import { openManual } from '../pages/Help.tsx';
import { bridge, currentUser, download, getBaseUrl, isPrimary, queryClient, withBusy } from '../api.ts';
import { requestExit } from '../session.tsx';
import { ROLE } from '../role.tsx';
import { INK } from '../theme.ts';
import { notifyError, notifyOk } from '../util.tsx';
import { ApuleMark } from './Logo.tsx';
import { openNotifications } from './NotificationCenter.tsx';
import { useCrumbs, useHasPrintable } from './ui.tsx';

export const MENU_BAR_HEIGHT = 36;

interface Item {
  label: string;
  icon?: ReactNode;
  shortcut?: string;
  action?: () => void;
  disabled?: boolean;
  hint?: string;
  divider?: boolean;
}
interface MenuDef {
  key: string;
  label: string;
  /** Windows access key: Alt + this letter opens the menu; it is underlined in the label */
  mnemonic: string;
  items: Item[];
}

// APULE runs on Windows: shortcuts follow Windows conventions (Ctrl, Alt+letter menus, F-keys).
const ctrl = 'Ctrl';

/** Menu label with its access key underlined, as in Windows programs. */
function MnemonicLabel({ label, mnemonic }: { label: string; mnemonic: string }) {
  const i = label.toLowerCase().indexOf(mnemonic.toLowerCase());
  if (i < 0) return <>{label}</>;
  return (
    <>
      {label.slice(0, i)}
      <Box component="span" sx={{ textDecoration: 'underline', textUnderlineOffset: '2px' }}>
        {label[i]}
      </Box>
      {label.slice(i + 1)}
    </>
  );
}

/** Ctrl+Tab / Ctrl+Shift+Tab: next / previous tab on the current page. */
function switchTab(dir: 1 | -1) {
  const list = document.querySelector('main [role="tablist"]');
  if (!list) return;
  const tabs = [...list.querySelectorAll<HTMLElement>('[role="tab"]')];
  const cur = tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true');
  tabs[(cur + dir + tabs.length) % tabs.length]?.click();
}

/** Focus the student search box in the sidebar (same as Ctrl+K). */
function focusSearch() {
  (document.querySelector('input[placeholder="Search students"]') as HTMLInputElement | null)?.focus();
}

export function MenuBar() {
  const nav = useNavigate();
  const user = currentUser()!;
  const admin = user.role === 'ADMIN';
  const printable = useHasPrintable();
  const crumbs = useCrumbs();
  const [open, setOpen] = useState<{ key: string; el: HTMLElement } | null>(null);
  const [dialog, setDialog] = useState<'shortcuts' | 'about' | null>(null);

  const savePdf = useCallback(async () => {
    const name = `APULE - ${crumbs[crumbs.length - 1]?.label ?? 'document'} - ${new Date().toISOString().slice(0, 10)}.pdf`;
    try {
      const path = await withBusy('Creating the PDF…', () => bridge!.savePdf(name));
      if (path) notifyOk(`Saved ${path}`);
    } catch (e) {
      notifyError(e);
    }
  }, [crumbs]);

  const exportXlsx = (path: string) => () => {
    download(path).catch(notifyError);
  };
  const zoom = (dir: 'in' | 'out' | 'reset') => () => {
    bridge?.zoom(dir).then((pct) => notifyOk(`Zoom ${pct}%`)).catch(notifyError);
  };
  const refresh = () => {
    void withBusy('Refreshing…', () => queryClient.invalidateQueries());
  };

  const menus: MenuDef[] = useMemo(
    () => [
      {
        key: 'file',
        label: 'File',
        mnemonic: 'F',
        items: [
          { label: 'New student', icon: <PersonAddAltOutlinedIcon />, shortcut: `${ctrl}+N`, action: () => nav('/students?new=1') },
          { label: 'New receipt', icon: <AddCardOutlinedIcon />, shortcut: `${ctrl}+Shift+N`, action: () => nav('/receipts?new=1') },
          { divider: true, label: '' },
          { label: 'Print…', icon: <PrintOutlinedIcon />, shortcut: `${ctrl}+P`, action: () => window.print(), disabled: !printable, hint: printable ? undefined : 'Open a receipt, statement or report first' },
          { label: 'Save as PDF…', icon: <PictureAsPdfOutlinedIcon />, shortcut: 'F12', action: savePdf, disabled: !printable || !bridge, hint: printable ? undefined : 'Open a receipt, statement or report first' },
          { divider: true, label: '' },
          { label: 'Export students to Excel', icon: <FileDownloadOutlinedIcon />, action: exportXlsx('/api/export/students') },
          { label: 'Export transactions to Excel', icon: <FileDownloadOutlinedIcon />, action: exportXlsx('/api/export/transactions') },
          { label: 'Export outstanding balances', icon: <FileDownloadOutlinedIcon />, action: exportXlsx('/api/export/outstanding') },
          { divider: true, label: '' },
          { label: 'My profile…', icon: <AccountCircleOutlinedIcon />, action: () => nav('/profile') },
          { label: 'Log out…', icon: <LogoutOutlinedIcon />, action: () => requestExit('logout') },
          { label: isPrimary ? 'Stop server and exit…' : 'Exit', icon: <PowerSettingsNewOutlinedIcon />, shortcut: isPrimary ? undefined : 'Alt+F4', action: () => requestExit('exit'), disabled: !bridge },
        ],
      },
      {
        key: 'students',
        label: 'Students',
        mnemonic: 'S',
        items: [
          { label: 'Find a student…', icon: <SearchOutlinedIcon />, shortcut: `${ctrl}+F`, action: focusSearch },
          { label: 'All students', icon: <PeopleAltOutlinedIcon />, action: () => nav('/students') },
          { label: 'Students who owe money', icon: <AccountBalanceWalletOutlinedIcon />, action: () => nav('/students?owing=1') },
          { label: 'Late payments', icon: <ScheduleOutlinedIcon />, shortcut: `${ctrl}+Shift+L`, action: () => openNotifications('reminders') },
          { divider: true, label: '' },
          { label: 'New student', icon: <PersonAddAltOutlinedIcon />, shortcut: `${ctrl}+N`, action: () => nav('/students?new=1') },
        ],
      },
      {
        key: 'receipts',
        label: 'Receipts',
        mnemonic: 'R',
        items: [
          { label: 'New receipt', icon: <AddCardOutlinedIcon />, shortcut: `${ctrl}+Shift+N`, action: () => nav('/receipts?new=1') },
          { label: 'Receipt book', icon: <ReceiptLongOutlinedIcon />, action: () => nav('/receipts') },
          { label: 'Student statements', icon: <DescriptionOutlinedIcon />, action: () => nav('/receipts?tab=statements') },
        ],
      },
      {
        key: 'reports',
        label: 'Reports',
        mnemonic: 'p',
        items: [
          { label: 'Overview', icon: <BarChartOutlinedIcon />, action: () => nav('/reports') },
          { label: 'Weekly report (PDF)', icon: <DateRangeOutlinedIcon />, action: () => nav('/reports?tab=weekly') },
          { label: 'Money received', icon: <PaymentsOutlinedIcon />, action: () => nav('/reports?tab=takings') },
          { label: 'Outstanding balances', icon: <AccountBalanceWalletOutlinedIcon />, action: () => nav('/reports?tab=outstanding') },
          { label: 'Enrolments', icon: <SchoolOutlinedIcon />, action: () => nav('/reports?tab=enrolments') },
        ],
      },
      {
        key: 'view',
        label: 'View',
        mnemonic: 'V',
        items: [
          { label: 'Dashboard', icon: <DashboardOutlinedIcon />, shortcut: 'Alt+Home', action: () => nav('/') },
          { label: 'Back', icon: <ArrowBackOutlinedIcon />, shortcut: 'Alt+←', action: () => history.back() },
          { label: 'Forward', icon: <ArrowForwardOutlinedIcon />, shortcut: 'Alt+→', action: () => history.forward() },
          { divider: true, label: '' },
          { label: 'Notifications', icon: <NotificationsNoneOutlinedIcon />, action: () => openNotifications('messages') },
          { label: 'Send a message', icon: <ChatBubbleOutlineOutlinedIcon />, shortcut: `${ctrl}+Shift+M`, action: () => openNotifications('messages') },
          { divider: true, label: '' },
          { label: 'Refresh', icon: <RefreshOutlinedIcon />, shortcut: 'F5', action: refresh },
          { label: 'Zoom in', icon: <ZoomInOutlinedIcon />, shortcut: `${ctrl}+=`, action: zoom('in'), disabled: !bridge },
          { label: 'Zoom out', icon: <ZoomOutOutlinedIcon />, shortcut: `${ctrl}+-`, action: zoom('out'), disabled: !bridge },
          { label: 'Actual size', icon: <FitScreenOutlinedIcon />, shortcut: `${ctrl}+0`, action: zoom('reset'), disabled: !bridge },
        ],
      },
      ...(admin
        ? [
            {
              key: 'tools',
              label: 'Tools',
              mnemonic: 'T',
              items: [
                { label: 'Settings', icon: <SettingsOutlinedIcon />, action: () => nav('/settings') },
                { label: 'Printouts & legal notices', icon: <PrintOutlinedIcon />, action: () => nav('/settings?tab=printouts') },
                { label: 'Courses & prices', icon: <SellOutlinedIcon />, action: () => nav('/settings?tab=prices') },
                { label: 'Users', icon: <ManageAccountsOutlinedIcon />, action: () => nav('/settings?tab=users') },
                { label: 'Backups & data', icon: <BackupOutlinedIcon />, action: () => nav('/settings?tab=data') },
                ...(isPrimary ? [{ label: 'Network', icon: <LanOutlinedIcon />, action: () => nav('/settings?tab=network') }] : []),
                { divider: true, label: '' },
                { label: 'Activity log', icon: <HistoryOutlinedIcon />, action: () => nav('/settings?tab=audit') },
                { label: 'School details & reminders', icon: <TuneOutlinedIcon />, action: () => nav('/settings') },
              ],
            },
          ]
        : []),
      {
        key: 'help',
        label: 'Help',
        mnemonic: 'H',
        items: [
          { label: 'Help for beginners', icon: <HelpOutlineOutlinedIcon />, shortcut: 'F1', action: () => nav('/help') },
          { label: 'User manual (PDF)', icon: <MenuBookOutlinedIcon />, action: () => void openManual(), disabled: !bridge },
          { label: 'Keyboard shortcuts', icon: <KeyboardOutlinedIcon />, action: () => setDialog('shortcuts') },
          { divider: true, label: '' },
          { label: 'About APULE', icon: <InfoOutlinedIcon />, action: () => setDialog('about') },
        ],
      },
    ],
    [nav, printable, savePdf, admin],
  );

  // Keyboard shortcuts (Windows conventions)
  const openMenu = useCallback(
    (key: string) => {
      const el = document.querySelector<HTMLElement>(`nav[aria-label="Menu bar"] [data-menu="${key}"]`);
      if (el) setOpen({ key, el });
    },
    [],
  );
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      const run = (fn: () => void) => {
        e.preventDefault();
        setOpen(null);
        fn();
      };
      // Alt+letter opens a menu; F10 activates the menu bar (File)
      if (e.altKey && !e.ctrlKey && !e.shiftKey) {
        const m = menus.find((x) => x.mnemonic.toLowerCase() === k);
        if (m) {
          e.preventDefault();
          return openMenu(m.key);
        }
        if (e.key === 'Home') return run(() => nav('/'));
        if (e.key === 'ArrowLeft') return run(() => history.back());
        if (e.key === 'ArrowRight') return run(() => history.forward());
      }
      if (e.key === 'F10' && !e.shiftKey) {
        e.preventDefault();
        return openMenu('file');
      }
      if (e.key === 'F1') return run(() => nav('/help'));
      if (e.key === 'F5') return run(refresh);
      if (e.key === 'F12' && printable && bridge) return run(() => void savePdf());
      if (!e.ctrlKey) return;
      if (e.key === 'Tab') return run(() => switchTab(e.shiftKey ? -1 : 1));
      if (k === 'f' && !e.shiftKey) return run(focusSearch);
      if (k === 'n') return run(() => nav(e.shiftKey ? '/receipts?new=1' : '/students?new=1'));
      if (k === 'r' && !e.shiftKey) return run(refresh);
      if (k === 'l' && e.shiftKey) return run(() => openNotifications('reminders'));
      if (k === 'm' && e.shiftKey) return run(() => openNotifications('messages'));
      if (k === 'p' && printable) return run(() => window.print());
      if (k === 's' && e.shiftKey && printable && bridge) return run(() => void savePdf());
      if ((k === '=' || k === '+') && bridge) return run(zoom('in'));
      if (k === '-' && bridge) return run(zoom('out'));
      if (k === '0' && bridge) return run(zoom('reset'));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [nav, printable, savePdf, menus, openMenu]);

  const current = menus.find((m) => m.key === open?.key);

  return (
    <>
      <Box
        className="no-print"
        component="nav"
        aria-label="Menu bar"
        sx={{
          position: 'fixed',
          top: 3, // below the role strip
          left: 0,
          right: 0,
          height: MENU_BAR_HEIGHT,
          zIndex: (t) => t.zIndex.drawer + 2,
          bgcolor: '#fff',
          borderBottom: `1px solid ${INK.border}`,
          display: 'flex',
          alignItems: 'center',
          px: 1,
          gap: 0.25,
        }}
      >
        <ApuleMark size={20} variant="tile" bg={ROLE.colour} sx={{ mx: 1 }} />
        {menus.map((m) => (
          <Button
            key={m.key}
            data-menu={m.key}
            size="small"
            onClick={(e) => setOpen(open?.key === m.key ? null : { key: m.key, el: e.currentTarget })}
            onMouseEnter={(e) => open && open.key !== m.key && setOpen({ key: m.key, el: e.currentTarget })}
            sx={{
              minWidth: 0,
              px: 1.25,
              py: 0.25,
              borderRadius: 1.5,
              color: INK.primary,
              fontWeight: 400,
              fontSize: 13.5,
              bgcolor: open?.key === m.key ? '#EEF2FF' : undefined,
              '&:hover': { bgcolor: open?.key === m.key ? '#EEF2FF' : '#F2F4F7' },
            }}
          >
            <MnemonicLabel label={m.label} mnemonic={m.mnemonic} />
          </Button>
        ))}
        <Box sx={{ flex: 1 }} />
        <Typography variant="caption" sx={{ color: INK.muted, pr: 1.5 }} noWrap>
          {isPrimary ? `APULE Server · ${SERVER_HOSTNAME}` : `APULE Workstation · ${getBaseUrl().replace(/^https?:\/\//, '').replace(/:\d+$/, '')}`}
        </Typography>
      </Box>

      <Menu
        open={!!current}
        anchorEl={open?.el}
        onClose={() => setOpen(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        transformOrigin={{ vertical: 'top', horizontal: 'left' }}
        transitionDuration={80}
        slotProps={{ paper: { sx: { minWidth: 280, mt: 0.5 } }, list: { dense: true } }}
        // let the mouse move straight to the neighbouring menu button
        sx={{ pointerEvents: 'none', '& .MuiPaper-root': { pointerEvents: 'auto' } }}
        hideBackdrop
        disableScrollLock
        onKeyDown={(e) => {
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
          e.preventDefault();
          const i = menus.findIndex((m) => m.key === open?.key);
          const next = menus[(i + (e.key === 'ArrowRight' ? 1 : -1) + menus.length) % menus.length]!;
          openMenu(next.key);
        }}
      >
        {current?.items.map((it, i) =>
          it.divider ? (
            <Divider key={`d${i}`} />
          ) : (
            <MenuItem
              key={it.label}
              disabled={it.disabled}
              title={it.hint}
              onClick={() => {
                setOpen(null);
                it.action?.();
              }}
              sx={{ py: 0.75 }}
            >
              <ListItemIcon sx={{ color: INK.secondary, '& svg': { fontSize: 19 } }}>{it.icon}</ListItemIcon>
              <ListItemText slotProps={{ primary: { sx: { fontSize: 14 } } }}>{it.label}</ListItemText>
              {it.shortcut && (
                <Typography variant="caption" sx={{ color: INK.muted, ml: 3 }}>
                  {it.shortcut}
                </Typography>
              )}
            </MenuItem>
          ),
        )}
      </Menu>
      {/* close the open menu when clicking anywhere else (the menu has no backdrop) */}
      {open && <Box onClick={() => setOpen(null)} sx={{ position: 'fixed', inset: 0, zIndex: (t) => t.zIndex.drawer + 1 }} />}

      <ShortcutsDialog open={dialog === 'shortcuts'} onClose={() => setDialog(null)} admin={admin} />
      <AboutDialog open={dialog === 'about'} onClose={() => setDialog(null)} />
    </>
  );
}

function ShortcutsDialog({ open, onClose, admin }: { open: boolean; onClose: () => void; admin: boolean }) {
  const rows = shortcutRows(admin, isPrimary);
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>Keyboard shortcuts</DialogTitle>
      <DialogContent>
        <Table size="small">
          <TableBody>
            {rows.map(([k, v]) => (
              <TableRow key={k}>
                <TableCell sx={{ whiteSpace: 'nowrap' }}>
                  <Box component="kbd" sx={{ fontFamily: 'inherit', fontSize: 12, border: `1px solid ${INK.border}`, borderBottomWidth: 2, borderRadius: 1, px: 0.75, py: 0.1, bgcolor: '#F9FAFB' }}>
                    {k}
                  </Box>
                </TableCell>
                <TableCell>{v}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  );
}

function AboutDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [info, setInfo] = useState<{ version: string; hostname: string } | null>(null);
  useEffect(() => {
    if (open) bridge?.info().then(setInfo).catch(() => setInfo(null));
  }, [open]);
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>About APULE</DialogTitle>
      <DialogContent>
        <Stack direction="row" spacing={2} sx={{ alignItems: 'center', mb: 2 }}>
          <ApuleMark size={56} variant="tile" bg={ROLE.colour} />
          <Box>
            <Typography variant="h6">APULE Driving School</Typography>
            <Typography variant="body2" color="text.secondary">
              {isPrimary ? 'Server' : 'Workstation'} · version {info?.version ?? '-'}
            </Typography>
          </Box>
        </Stack>
        <Typography variant="body2">This computer: {info?.hostname ?? '-'}</Typography>
        <Typography variant="body2">Server: {isPrimary ? `this computer (${SERVER_HOSTNAME})` : getBaseUrl().replace(/^https?:\/\//, '')}</Typography>
        <Box sx={{ mt: 2, pt: 2, borderTop: `1px solid ${INK.border}` }}>
          <Typography variant="body2" sx={{ fontWeight: 500 }}>
            System developed by {DEVELOPER.name}
          </Typography>
          <Link href={`mailto:${DEVELOPER.email}`} variant="body2">
            {DEVELOPER.email}
          </Link>
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  );
}
