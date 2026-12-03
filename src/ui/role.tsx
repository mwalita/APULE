/** How this copy of APULE presents itself: the Server app (navy) or a Workstation app (brand blue). */
import ComputerOutlinedIcon from '@mui/icons-material/ComputerOutlined';
import DnsOutlinedIcon from '@mui/icons-material/DnsOutlined';
import { isPrimary } from './api.ts';
import { BLUE, SERVER_NAVY } from './theme.ts';

export const ROLE = isPrimary
  ? { key: 'server', label: 'Server', colour: SERVER_NAVY, tint: '#EEF1FB', icon: <DnsOutlinedIcon fontSize="small" /> }
  : { key: 'workstation', label: 'Workstation', colour: BLUE.main, tint: BLUE.tint, icon: <ComputerOutlinedIcon fontSize="small" /> };
