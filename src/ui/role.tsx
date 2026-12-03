/** How this copy of APULE presents itself: the Server app (navy) or a Workstation app (brand blue). */
import ComputerOutlinedIcon from '@mui/icons-material/ComputerOutlined';
import DnsOutlinedIcon from '@mui/icons-material/DnsOutlined';
import { isPrimary } from './api.ts';
import { BLUE, SERVER_NAVY } from './theme.ts';

export const ROLE = isPrimary
  ? { key: 'server', label: 'Server', colour: SERVER_NAVY, tint: '#EEF1FB', gradient: 'linear-gradient(180deg, #0B1F66 0%, #142C85 55%, #0B1F66 100%)', icon: <DnsOutlinedIcon fontSize="small" /> }
  : { key: 'workstation', label: 'Workstation', colour: BLUE.main, tint: BLUE.tint, gradient: 'linear-gradient(180deg, #2D4FE0 0%, #2442C4 55%, #1B34A3 100%)', icon: <ComputerOutlinedIcon fontSize="small" /> };
