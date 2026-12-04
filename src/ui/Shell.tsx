/**
 * Application frame (after the reference dashboard look, in Material Design 2):
 *  white sidebar (logo + Server/Workstation badge, search, navigation, role card, user)
 *  top row (breadcrumbs, quick actions, notifications) and the white status bar at the bottom (connection, server, office figures).
 */
import AddCardOutlinedIcon from '@mui/icons-material/AddCardOutlined';
import BarChartOutlinedIcon from '@mui/icons-material/BarChartOutlined';
import ChatBubbleOutlineOutlinedIcon from '@mui/icons-material/ChatBubbleOutlineOutlined';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import DashboardOutlinedIcon from '@mui/icons-material/DashboardOutlined';
import HelpOutlineOutlinedIcon from '@mui/icons-material/HelpOutlineOutlined';
import HomeOutlinedIcon from '@mui/icons-material/HomeOutlined';
import LogoutOutlinedIcon from '@mui/icons-material/LogoutOutlined';
import PeopleAltOutlinedIcon from '@mui/icons-material/PeopleAltOutlined';
import PersonAddAltOutlinedIcon from '@mui/icons-material/PersonAddAltOutlined';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import ScheduleOutlinedIcon from '@mui/icons-material/ScheduleOutlined';
import SearchOutlinedIcon from '@mui/icons-material/SearchOutlined';
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined';
import {
  Alert,
  Autocomplete,
  Box,
  Drawer,
  IconButton,
  InputAdornment,
  Link,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import { useDeferredValue, useEffect, useRef, useState, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import type { StudentSummaryDTO } from '../shared/api.ts';
import { currentUser, queryClient, withBusy } from './api.ts';
import { ApuleMark } from './components/Logo.tsx';
import { NotificationBell, openNotifications } from './components/NotificationCenter.tsx';
import { STATUS_BAR_HEIGHT, StatusBar } from './components/StatusBar.tsx';
import { DemandNoticeHost } from './components/DemandNotice.tsx';
import { InitialsAvatar, useCrumbs } from './components/ui.tsx';
import { MENU_BAR_HEIGHT, MenuBar } from './components/MenuBar.tsx';
import { SettingsPage } from './pages/Admin.tsx';
import { DashboardPage } from './pages/Dashboard.tsx';
import { ReceiptsPage } from './pages/Receipts.tsx';
import { ReportsPage } from './pages/Reports.tsx';
import { StudentDetailPage } from './pages/StudentDetail.tsx';
import { StudentsPage } from './pages/Students.tsx';
import { ROLE } from './role.tsx';
import { ProfilePage } from './pages/Profile.tsx';
import { HelpPage } from './pages/Help.tsx';
import { requestExit, SessionGuards } from './session.tsx';
import { INK } from './theme.ts';
import { mk, useApi } from './util.tsx';

const DRAWER = 272;
/** Role strip (3px) + menu bar sit above everything else. */
const TOP_OFFSET = 3 + MENU_BAR_HEIGHT;

export function Shell({ versionWarning }: { versionWarning?: string }) {
  const user = currentUser()!;
  const admin = user.role === 'ADMIN';
  return (
    <Box sx={{ display: 'flex', minHeight: '100vh', bgcolor: 'background.default' }}>
      {/* Thin strip in the role colour across the top of the window: navy = Server, blue = Workstation */}
      <Box className="no-print" sx={{ position: 'fixed', top: 0, left: 0, right: 0, height: 3, bgcolor: ROLE.colour, zIndex: (t) => t.zIndex.drawer + 2 }} />
      <MenuBar />
      <Sidebar admin={admin} />
      <Box component="main" sx={{ flex: 1, minWidth: 0, px: 4, pt: `${TOP_OFFSET + 20}px`, pb: `${STATUS_BAR_HEIGHT + 24}px` }}>
        <TopRow />
        {versionWarning && (
          <Alert severity="warning" sx={{ mb: 2 }}>
            {versionWarning}
          </Alert>
        )}
        <Routes>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/help" element={<HelpPage />} />
          <Route path="/students" element={<StudentsPage />} />
          <Route path="/students/:id" element={<StudentDetailPage />} />
          <Route path="/receipts" element={<ReceiptsPage />} />
          <Route path="/reports" element={<ReportsPage />} />
          {/* The activity log now lives in Settings (admin section) */}
          <Route path="/audit" element={<Navigate to="/settings?tab=audit" replace />} />
          {admin && <Route path="/settings" element={<SettingsPage />} />}
          {/* Prices and users now live in Settings */}
          <Route path="/prices" element={<Navigate to="/settings?tab=prices" replace />} />
          <Route path="/users" element={<Navigate to="/settings?tab=users" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Box>
      <StatusBar />
      <DemandNoticeHost />
      <SessionGuards />
    </Box>
  );
}

// ------------------------------------------------------------ sidebar

/** Small group label with a hairline, separating sections of the sidebar. */
function NavGroup({ label }: { label: string }) {
  return (
    <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mt: 2, mb: 0.75, px: 1 }}>
      <Typography variant="overline" sx={{ color: 'rgba(255,255,255,0.62)', fontSize: 10.5, lineHeight: 1.6 }}>
        {label}
      </Typography>
      <Box sx={{ flex: 1, height: '1px', bgcolor: 'rgba(255,255,255,0.16)' }} />
    </Stack>
  );
}

function NavItem({ to, label, icon, exact }: { to: string; label: string; icon: ReactNode; exact?: boolean }) {
  const nav = useNavigate();
  const { pathname } = useLocation();
  const selected = exact ? pathname === to : pathname === to || pathname.startsWith(to + '/');
  return (
    <ListItemButton
      selected={selected}
      onClick={() => nav(to)}
      sx={{
        mb: 0.5,
        py: 1,
        color: 'rgba(255,255,255,0.88)',
        position: 'relative',
        '& .MuiListItemIcon-root': { color: selected ? '#fff' : 'rgba(255,255,255,0.7)', minWidth: 38 },
        '&:hover': { bgcolor: 'rgba(255,255,255,0.08)' },
        // selected: a light panel with a white marker on the left
        '&.Mui-selected': { bgcolor: 'rgba(255,255,255,0.16)', color: '#fff' },
        // straight white marker inside the selected item (not along its rounded edge)
        '&.Mui-selected::before': { content: '""', position: 'absolute', left: 6, top: 10, bottom: 10, width: 3, borderRadius: '2px', bgcolor: '#fff' },
        '&.Mui-selected:hover': { bgcolor: 'rgba(255,255,255,0.22)' },
      }}
    >
      <ListItemIcon>{icon}</ListItemIcon>
      <ListItemText primary={label} slotProps={{ primary: { sx: { fontWeight: 500, fontSize: 15 } } }} />
    </ListItemButton>
  );
}

function Sidebar({ admin }: { admin: boolean }) {
  const user = currentUser()!;
  const nav = useNavigate();
  return (
    <Drawer
      variant="permanent"
      className="no-print"
      sx={{
        width: DRAWER,
        flexShrink: 0,
        '& .MuiDrawer-paper': {
          width: DRAWER,
          boxSizing: 'border-box',
          borderRight: 'none',
          top: TOP_OFFSET,
          height: `calc(100% - ${TOP_OFFSET + STATUS_BAR_HEIGHT}px)`,
          px: 2,
          pt: 2.5,
          // the sidebar carries the app's colour: navy on the Server, APULE blue on Workstations
          background: ROLE.gradient,
          color: '#fff',
          boxShadow: '2px 0 8px rgba(16,24,40,0.12)',
        },
      }}
    >
      {/* Logo + role */}
      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', px: 0.5, mb: 2.5 }}>
        <ApuleMark size={42} variant="tile" bg="rgba(255,255,255,0.16)" />
        <Box sx={{ minWidth: 0 }}>
          <Stack direction="row" spacing={0.75} sx={{ alignItems: 'baseline' }}>
            <Typography sx={{ fontWeight: 800, fontSize: 21, letterSpacing: '0.02em', lineHeight: 1.1, color: '#fff' }}>APULE</Typography>
            <Typography variant="caption" sx={{ color: 'rgba(255,255,255,0.75)' }} noWrap>
              Driving School
            </Typography>
          </Stack>
          <Box
            component="span"
            sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, mt: 0.5, px: 0.75, py: 0.1, borderRadius: 1, bgcolor: '#fff', color: ROLE.colour, fontSize: 10.5, fontWeight: 700, letterSpacing: '0.06em', '& svg': { fontSize: 12 } }}
          >
            {ROLE.icon}
            {ROLE.label.toUpperCase()}
          </Box>
        </Box>
      </Stack>

      <GlobalSearch />

      <NavGroup label="Workspace" />
      <List sx={{ pt: 0 }}>
        <NavItem to="/" exact label="Dashboard" icon={<DashboardOutlinedIcon />} />
        <NavItem to="/students" label="Students" icon={<PeopleAltOutlinedIcon />} />
        <NavItem to="/receipts" label="Receipts" icon={<ReceiptLongOutlinedIcon />} />
      </List>

      <Box sx={{ flex: 1 }} />

      <NavGroup label={admin ? 'Insights & admin' : 'Insights'} />
      <List sx={{ pt: 0 }}>
        {/* Reports sit just above Settings */}
        <NavItem to="/reports" label="Reports" icon={<BarChartOutlinedIcon />} />
        {admin && <NavItem to="/settings" label="Settings" icon={<SettingsOutlinedIcon />} />}
      </List>

      <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center', py: 2, mt: 1.5, borderTop: '1px solid rgba(255,255,255,0.16)' }}>
        <Tooltip title="My profile">
          <Box onClick={() => nav('/profile')} sx={{ display: 'flex', alignItems: 'center', gap: 1.25, minWidth: 0, flex: 1, cursor: 'pointer', borderRadius: 2, '&:hover': { bgcolor: 'rgba(255,255,255,0.08)' }, p: 0.5, m: -0.5 }}>
        <InitialsAvatar name={user.fullName} size={40} />
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography variant="body2" sx={{ fontWeight: 500, color: '#fff' }} noWrap>
            {user.fullName}
          </Typography>
          <Typography variant="caption" sx={{ color: 'rgba(255,255,255,0.7)' }} noWrap component="div">
            {user.role === 'ADMIN' ? 'Administrator' : 'Clerk'} · {user.username}
          </Typography>
        </Box>
          </Box>
        </Tooltip>
        <Tooltip title="Log out">
          <IconButton size="small" onClick={() => requestExit('logout')} aria-label="Log out" sx={{ color: 'rgba(255,255,255,0.8)', '&:hover': { bgcolor: 'rgba(255,255,255,0.1)' } }}>
            <LogoutOutlinedIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      </Stack>
    </Drawer>
  );
}

/** Student search in the sidebar. Ctrl+K focuses it; Enter opens the full list; picking a name opens the student. */
function GlobalSearch() {
  const nav = useNavigate();
  const [input, setInput] = useState('');
  const q = useDeferredValue(input.trim());
  const ref = useRef<HTMLInputElement>(null);
  const { data } = useApi<{ rows: StudentSummaryDTO[] }>(['students', 'global', q], q.length >= 2 ? `/api/students?limit=8&q=${encodeURIComponent(q)}` : null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'k' || e.key.toLowerCase() === 'f') && !e.shiftKey) {
        e.preventDefault();
        ref.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <Autocomplete
      freeSolo
      value={null}
      blurOnSelect
      options={q.length >= 2 ? (data?.rows ?? []) : []}
      filterOptions={(x) => x}
      inputValue={input}
      onInputChange={(_, v) => setInput(v)}
      getOptionLabel={(o) => (typeof o === 'string' ? o : o.fullName)}
      onChange={(_, v) => {
        if (!v) return;
        if (typeof v === 'string') nav(`/students?q=${encodeURIComponent(v)}`);
        else nav(`/students/${v.id}`);
        setInput('');
        ref.current?.blur();
      }}
      renderOption={(props, s) => (
        <li {...props} key={s.id}>
          <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center', minWidth: 0, width: '100%' }}>
            <InitialsAvatar name={s.fullName} size={28} />
            <Box sx={{ minWidth: 0, flex: 1 }}>
              <Typography variant="body2" noWrap>
                {s.fullName}
              </Typography>
              <Typography variant="caption" color={s.balance > 0 ? 'error' : 'text.secondary'} noWrap component="div">
                {s.balance > 0 ? `Owes ${mk(s.balance)}` : s.courses || 'No course'}
              </Typography>
            </Box>
          </Stack>
        </li>
      )}
      renderInput={(p) => (
        <TextField
          {...p}
          inputRef={ref}
          placeholder="Search students"
          slotProps={{
            ...p.slotProps,
            input: {
              ...p.slotProps.input,
              startAdornment: (
                <InputAdornment position="start">
                  <SearchOutlinedIcon sx={{ color: INK.muted }} />
                </InputAdornment>
              ),
              endAdornment: (
                <Box component="span" sx={{ fontSize: 11, color: INK.muted, border: `1px solid ${INK.border}`, borderRadius: 1, px: 0.6, mr: 0.5 }}>
                  Ctrl F
                </Box>
              ),
            },
          }}
          sx={{ '& .MuiOutlinedInput-root': { py: '3px' } }}
        />
      )}
    />
  );
}

// ------------------------------------------------------------ top row

/** Quick actions beside the notifications bell. */
function QuickActions() {
  const nav = useNavigate();
  const actions: { label: string; icon: ReactNode; onClick: () => void }[] = [
    { label: 'New student (Ctrl+N)', icon: <PersonAddAltOutlinedIcon />, onClick: () => nav('/students?new=1') },
    { label: 'New receipt (Ctrl+Shift+N)', icon: <AddCardOutlinedIcon />, onClick: () => nav('/receipts?new=1') },
    { label: 'Late payments (Ctrl+Shift+L)', icon: <ScheduleOutlinedIcon />, onClick: () => openNotifications('reminders') },
    { label: 'Send a message to the office', icon: <ChatBubbleOutlineOutlinedIcon />, onClick: () => openNotifications('messages') },
    { label: 'Reports', icon: <BarChartOutlinedIcon />, onClick: () => nav('/reports') },
    { label: 'Refresh (F5)', icon: <RefreshOutlinedIcon />, onClick: () => void withBusy('Refreshing…', () => queryClient.invalidateQueries()) },
    { label: 'Help (F1)', icon: <HelpOutlineOutlinedIcon />, onClick: () => nav('/help') },
  ];
  return (
    <Stack direction="row" spacing={0.25} sx={{ alignItems: 'center', pr: 1, mr: 0.5, borderRight: `1px solid ${INK.border}` }}>
      {actions.map((a) => (
        <Tooltip key={a.label} title={a.label}>
          <IconButton onClick={a.onClick} aria-label={a.label} sx={{ color: INK.secondary, '&:hover': { color: 'primary.main', bgcolor: 'rgba(45,79,224,0.08)' } }}>
            {a.icon}
          </IconButton>
        </Tooltip>
      ))}
    </Stack>
  );
}

function TopRow() {
  const crumbs = useCrumbs();
  const nav = useNavigate();
  return (
    <Stack className="no-print" direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 2.5, minHeight: 40 }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', color: INK.muted, minWidth: 0 }}>
        <IconButton size="small" onClick={() => nav('/')} aria-label="Dashboard" sx={{ color: INK.muted }}>
          <HomeOutlinedIcon fontSize="small" />
        </IconButton>
        {crumbs.map((c, i) => (
          <Stack key={i} direction="row" spacing={1} sx={{ alignItems: 'center', minWidth: 0 }}>
            <ChevronRightIcon sx={{ fontSize: 18, color: '#D0D5DD' }} />
            {c.to && i < crumbs.length - 1 ? (
              <Link component="button" underline="hover" onClick={() => nav(c.to!)} sx={{ color: INK.secondary, fontSize: 14 }}>
                {c.label}
              </Link>
            ) : (
              <Typography variant="body2" sx={{ fontWeight: 500, color: INK.primary }} noWrap>
                {c.label}
              </Typography>
            )}
          </Stack>
        ))}
      </Stack>
      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', color: INK.secondary }}>
        <QuickActions />
        <NotificationBell />
      </Stack>
    </Stack>
  );
}
