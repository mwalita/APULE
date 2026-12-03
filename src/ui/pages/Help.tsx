/** Help for beginners (F1): step-by-step guides, the keyboard shortcuts, and the full PDF user manual. */
import AdminPanelSettingsOutlinedIcon from '@mui/icons-material/AdminPanelSettingsOutlined';
import BarChartOutlinedIcon from '@mui/icons-material/BarChartOutlined';
import BuildOutlinedIcon from '@mui/icons-material/BuildOutlined';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import ExploreOutlinedIcon from '@mui/icons-material/ExploreOutlined';
import KeyboardOutlinedIcon from '@mui/icons-material/KeyboardOutlined';
import LightbulbOutlinedIcon from '@mui/icons-material/LightbulbOutlined';
import LogoutOutlinedIcon from '@mui/icons-material/LogoutOutlined';
import MenuBookOutlinedIcon from '@mui/icons-material/MenuBookOutlined';
import NotificationsNoneOutlinedIcon from '@mui/icons-material/NotificationsNoneOutlined';
import PaymentsOutlinedIcon from '@mui/icons-material/PaymentsOutlined';
import PersonAddAltOutlinedIcon from '@mui/icons-material/PersonAddAltOutlined';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import SearchOutlinedIcon from '@mui/icons-material/SearchOutlined';
import WavingHandOutlinedIcon from '@mui/icons-material/WavingHandOutlined';
import { Box, Button, List, ListItemButton, ListItemIcon, ListItemText, Paper, Stack, Table, TableBody, TableCell, TableRow, Typography } from '@mui/material';
import { useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { DEVELOPER, HELP_GUIDES } from '../../shared/help.ts';
import { bridge, currentUser, isPrimary } from '../api.ts';
import { shortcutRows } from '../components/MenuBar.tsx';
import { PageBanner, SectionCard } from '../components/ui.tsx';
import { BLUE, INK } from '../theme.ts';
import { notifyError } from '../util.tsx';

const ICONS: Record<string, ReactNode> = {
  welcome: <WavingHandOutlinedIcon />,
  screen: <ExploreOutlinedIcon />,
  'new-student': <PersonAddAltOutlinedIcon />,
  payment: <PaymentsOutlinedIcon />,
  find: <SearchOutlinedIcon />,
  statement: <DescriptionOutlinedIcon />,
  'receipt-book': <ReceiptLongOutlinedIcon />,
  late: <NotificationsNoneOutlinedIcon />,
  reports: <BarChartOutlinedIcon />,
  exit: <LogoutOutlinedIcon />,
  admin: <AdminPanelSettingsOutlinedIcon />,
  problems: <BuildOutlinedIcon />,
  shortcuts: <KeyboardOutlinedIcon />,
};

export async function openManual() {
  try {
    const err = await bridge?.openManual();
    if (err) notifyError(new Error(err));
  } catch (e) {
    notifyError(e);
  }
}

export function HelpPage() {
  const admin = currentUser()?.role === 'ADMIN';
  const [params, setParams] = useSearchParams();
  const guides = HELP_GUIDES.filter((g) => g.audience === 'everyone' || admin);
  const current = params.get('topic') ?? 'welcome';
  const guide = guides.find((g) => g.id === current);

  return (
    <>
      <PageBanner
        title="Help"
        crumbs={[{ label: 'Help', to: '/help' }, { label: guide?.title ?? 'Keyboard shortcuts' }]}
        subtitle="Step-by-step guides for new users. The full user manual with pictures of every screen is a PDF."
        actions={
          bridge && (
            <Button variant="contained" startIcon={<MenuBookOutlinedIcon />} onClick={openManual}>
              Open the user manual (PDF)
            </Button>
          )
        }
      />
      <Box sx={{ display: 'grid', gridTemplateColumns: '300px minmax(0, 1fr)', gap: 3, alignItems: 'start' }}>
        <Paper variant="outlined" sx={{ p: 1 }}>
          <Typography variant="overline" sx={{ px: 1.5, color: INK.muted }}>
            Guides
          </Typography>
          <List dense disablePadding>
            {[...guides.map((g) => ({ id: g.id, title: g.title })), { id: 'shortcuts', title: 'Keyboard shortcuts' }].map((g, i) => (
              <ListItemButton
                key={g.id}
                selected={g.id === current}
                onClick={() => setParams({ topic: g.id })}
                sx={{ mb: 0.25, '&.Mui-selected': { bgcolor: BLUE.tint, color: BLUE.main, '& .MuiListItemIcon-root': { color: BLUE.main } } }}
              >
                <ListItemIcon sx={{ minWidth: 36, color: INK.muted }}>{ICONS[g.id]}</ListItemIcon>
                <ListItemText primary={g.id === 'shortcuts' ? g.title : `${i + 1}. ${g.title}`} slotProps={{ primary: { sx: { fontSize: 14 } } }} />
              </ListItemButton>
            ))}
          </List>
        </Paper>

        <Box>
          {guide ? (
            <SectionCard
              title={
                <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center', color: BLUE.main }}>
                  {ICONS[guide.id]}
                  <Typography variant="h6" sx={{ color: INK.primary }}>
                    {guide.title}
                  </Typography>
                </Stack>
              }
              subtitle={guide.audience === 'administrators' ? 'For administrators' : undefined}
            >
              <Typography sx={{ fontSize: 15.5, mb: 2 }}>{guide.summary}</Typography>
              {guide.steps && (
                <Stack spacing={1.25} sx={{ mb: 2 }}>
                  {guide.steps.map((s, i) => (
                    <Stack key={i} direction="row" spacing={1.5} sx={{ alignItems: 'flex-start' }}>
                      <Box sx={{ flexShrink: 0, width: 28, height: 28, borderRadius: '50%', bgcolor: BLUE.main, color: '#fff', display: 'grid', placeItems: 'center', fontSize: 14, fontWeight: 600 }}>
                        {i + 1}
                      </Box>
                      <Typography sx={{ fontSize: 15, pt: 0.4 }}>{s}</Typography>
                    </Stack>
                  ))}
                </Stack>
              )}
              {guide.tips?.map((t, i) => (
                <Stack key={i} direction="row" spacing={1.25} sx={{ alignItems: 'flex-start', p: 1.5, mb: 1, borderRadius: 2, bgcolor: '#FFFAEB', border: '1px solid #FEDF89' }}>
                  <LightbulbOutlinedIcon sx={{ color: '#B54708', fontSize: 20 }} />
                  <Typography variant="body2">{t}</Typography>
                </Stack>
              ))}
              <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
                {guides.findIndex((g) => g.id === guide.id) > 0 && (
                  <Button onClick={() => setParams({ topic: guides[guides.findIndex((g) => g.id === guide.id) - 1]!.id })}>← Previous</Button>
                )}
                <Box sx={{ flex: 1 }} />
                {guides.findIndex((g) => g.id === guide.id) < guides.length - 1 && (
                  <Button variant="outlined" onClick={() => setParams({ topic: guides[guides.findIndex((g) => g.id === guide.id) + 1]!.id })}>
                    Next: {guides[guides.findIndex((g) => g.id === guide.id) + 1]!.title} →
                  </Button>
                )}
              </Stack>
            </SectionCard>
          ) : (
            <SectionCard title="Keyboard shortcuts" subtitle="APULE uses the usual Windows keys">
              <Table size="small">
                <TableBody>
                  {shortcutRows(admin, isPrimary).map(([k, v]) => (
                    <TableRow key={k}>
                      <TableCell sx={{ whiteSpace: 'nowrap', width: 260 }}>
                        <Box component="kbd" sx={{ fontFamily: 'inherit', fontSize: 12, border: `1px solid ${INK.border}`, borderBottomWidth: 2, borderRadius: 1, px: 0.75, py: 0.1, bgcolor: '#F9FAFB' }}>
                          {k}
                        </Box>
                      </TableCell>
                      <TableCell>{v}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </SectionCard>
          )}
          <Typography variant="caption" color="text.secondary">
            APULE was developed by {DEVELOPER.name} · {DEVELOPER.email}
          </Typography>
        </Box>
      </Box>
    </>
  );
}
