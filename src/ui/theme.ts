import { createTheme } from '@mui/material/styles';
import { BRAND_BLUE, SERVER_NAVY } from '../shared/logo.ts';

/**
 * Material Design 2 (MUI) themed after a clean "SaaS dashboard" look:
 * light grey page, white bordered cards with soft shadows, rounded corners, sentence-case buttons,
 * the APULE brand blue for primary actions, selection and charts.
 */
export const BLUE = {
  dark: '#1E3BB3',
  main: BRAND_BLUE, // #2D4FE0, the logo blue
  light: '#5B76EA',
  tint: '#EEF2FF',
};

export const INK = {
  primary: '#101828',
  secondary: '#475467',
  muted: '#667085',
  border: '#E4E7EC',
  /** Page background: a step darker than the white surfaces so every card, bar and panel has a visible edge. */
  page: '#EDF0F7',
  /** Header/footer strips inside cards and dialogs. */
  strip: '#F9FAFB',
};

export { SERVER_NAVY };

/** Accent colours used for headers, tiles and highlights (kept light so text stays readable). */
export const ACCENT = {
  /** soft band behind page headers */
  banner: 'linear-gradient(120deg, #E8EDFF 0%, #F1EEFF 55%, #E6F8FB 100%)',
  bannerBorder: '#D6DDFB',
  /** card header strip */
  header: '#F6F8FF',
  /** table column headings */
  tableHead: '#EBEFFD',
  tableHeadText: '#3E4784',
};

const softShadow = '0 1px 2px rgba(16,24,40,0.06), 0 1px 3px rgba(16,24,40,0.10)';

export const theme = createTheme({
  palette: {
    mode: 'light',
    primary: { main: BLUE.main, dark: BLUE.dark, light: BLUE.light, contrastText: '#fff' },
    secondary: { main: '#0E7490' },
    error: { main: '#D92D20' },
    warning: { main: '#DC6803' },
    success: { main: '#039855' },
    text: { primary: INK.primary, secondary: INK.secondary },
    divider: INK.border,
    background: { default: INK.page, paper: '#FFFFFF' },
  },
  shape: { borderRadius: 6 },
  typography: {
    fontFamily: 'Roboto, "Segoe UI", Arial, sans-serif',
    h4: { fontWeight: 500, fontSize: '1.9rem', letterSpacing: '-0.01em' },
    h5: { fontWeight: 500 },
    h6: { fontWeight: 500, fontSize: '1.1rem' },
    subtitle1: { fontWeight: 500 },
    button: { textTransform: 'none', fontWeight: 500, letterSpacing: 0 },
    overline: { fontWeight: 500, letterSpacing: '0.08em' },
  },
  components: {
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: { borderRadius: 6, paddingInline: 16 },
        outlined: { borderColor: '#D0D5DD', color: INK.primary, backgroundColor: '#fff', '&:hover': { backgroundColor: '#F9FAFB', borderColor: '#D0D5DD' } },
        sizeLarge: { paddingBlock: 10 },
      },
    },
    MuiTextField: { defaultProps: { size: 'small', fullWidth: true } },
    MuiOutlinedInput: { styleOverrides: { root: { borderRadius: 6, backgroundColor: '#fff' }, notchedOutline: { borderColor: '#D0D5DD' } } },
    MuiPaper: {
      defaultProps: { elevation: 0 },
      styleOverrides: { rounded: { borderRadius: 8 }, outlined: { borderColor: INK.border } },
    },
    MuiCard: { defaultProps: { elevation: 0 }, styleOverrides: { root: { border: `1px solid ${INK.border}`, boxShadow: softShadow } } },
    MuiTableCell: {
      styleOverrides: {
        root: { borderColor: INK.border },
        head: { fontWeight: 600, fontSize: 12, color: '#3E4784', backgroundColor: '#EBEFFD', borderBottom: '1px solid #D6DDFB' },
      },
    },
    MuiDialog: { styleOverrides: { paper: { borderRadius: 10, border: `1px solid ${INK.border}` } } },
    // Dialogs: header and footer are separated from the content by a line, the footer sits on a light strip.
    MuiDialogTitle: {
      styleOverrides: {
        root: { fontSize: '1.15rem', fontWeight: 500, padding: '16px 24px', borderBottom: `1px solid ${INK.border}`, background: 'linear-gradient(90deg, #EEF2FF 0%, #FFFFFF 70%)',
          position: 'relative',
          paddingLeft: 36,
          // straight accent bar before the title
          '&::before': { content: '""', position: 'absolute', left: 22, top: 18, width: 4, height: 18, borderRadius: 2, backgroundColor: BLUE.main },
        },
      },
    },
    MuiDialogContent: { styleOverrides: { root: { '.MuiDialogTitle-root + &': { paddingTop: 20 } } } },
    MuiDialogActions: { styleOverrides: { root: { borderTop: `1px solid ${INK.border}`, backgroundColor: INK.strip, padding: '12px 24px !important' } } },
    MuiMenu: { styleOverrides: { paper: { border: `1px solid ${INK.border}`, boxShadow: '0 12px 24px -4px rgba(16,24,40,0.12), 0 4px 8px -2px rgba(16,24,40,0.06)' } } },
    MuiChip: { styleOverrides: { root: { fontWeight: 500 } } },
    MuiTab: { styleOverrides: { root: { textTransform: 'none', fontWeight: 500, fontSize: 14, minHeight: 48, '&.Mui-selected': { backgroundColor: 'rgba(45,79,224,0.06)' } } } },
    MuiTabs: { styleOverrides: { indicator: { height: 3, borderRadius: '3px 3px 0 0' } } },
    MuiTooltip: { styleOverrides: { tooltip: { backgroundColor: INK.primary, fontSize: 12, borderRadius: 6 } } },
    MuiListItemButton: { styleOverrides: { root: { borderRadius: 6 } } },
  },
});

export const SOFT_SHADOW = softShadow;
