/** Shared pieces for printed documents: the legal notice footer and the print style (dot-matrix draft or standard). */
import { Typography } from '@mui/material';
import { LEGAL_DEFAULTS, LEGAL_SETTING_KEY, type LegalDoc } from '../../shared/legal.ts';
import { useApi } from '../util.tsx';

export function usePrintSettings() {
  const { data } = useApi<Record<string, string>>(['settings'], '/api/settings');
  return {
    /** Dot-matrix / ink-saving draft style unless an administrator switched to standard. */
    draft: (data?.print_style || 'draft') !== 'standard',
    legal: (doc: LegalDoc) => data?.[LEGAL_SETTING_KEY[doc]]?.trim() || LEGAL_DEFAULTS[doc],
  };
}

/** Legal notice printed at the bottom of a document (specific to that document). */
export function LegalFooter({ doc, compact }: { doc: LegalDoc; compact?: boolean }) {
  const { legal } = usePrintSettings();
  return (
    <div className="legal">
      <div className="legal-title">{doc === 'report' ? 'Confidentiality notice' : 'Terms and legal notice'}</div>
      <div style={{ fontSize: compact ? 9 : 9.5 }}>{legal(doc)}</div>
    </div>
  );
}

/** One-line note under Print / Save as PDF buttons explaining the print style. */
export function PrintStyleNote() {
  const { draft } = usePrintSettings();
  return (
    <Typography variant="caption" color="text.secondary">
      {draft ? 'Prints in ink-saving dot-matrix style (black text only).' : 'Prints in standard colour style.'} Change this in Settings → Printouts.
    </Typography>
  );
}
