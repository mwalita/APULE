import BlockIcon from '@mui/icons-material/Block';
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf';
import PrintIcon from '@mui/icons-material/Print';
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useEffect, useState } from 'react';
import type { ReceiptDTO } from '../../shared/api.ts';
import { amountInWords } from '../../shared/money.ts';
import { DEFAULT_RECEIPT_PAPER, paperSpec, RECEIPT_PAPERS, type ReceiptPaper } from '../../shared/paper.ts';
import { api, bridge, queryClient, withBusy } from '../api.ts';
import { fmtDateTime, isAdmin, KIND_LABEL, mk, notifyError, notifyOk, useApi } from '../util.tsx';
import { ApuleLogo } from './Logo.tsx';
import { LegalFooter, usePrintSettings } from './PrintSupport.tsx';
import { PrintArea } from './ui.tsx';

/** Default receipt paper from Settings → Printouts (A4 unless changed). */
export function useReceiptPaper(): ReceiptPaper {
  const { data } = useApi<Record<string, string>>(['settings'], '/api/settings');
  return paperSpec(data?.receipt_paper || DEFAULT_RECEIPT_PAPER).value;
}

/**
 * While a receipt is open, printing uses its paper size (CSS @page). Removed again when the receipt closes,
 * so statements and reports keep printing on A4.
 */
function usePageSize(paper: ReceiptPaper, active: boolean) {
  useEffect(() => {
    if (!active) return;
    const spec = paperSpec(paper);
    const style = document.createElement('style');
    style.dataset.apule = 'receipt-page';
    style.textContent = `@media print { @page { size: ${spec.css}; margin: ${spec.margin}; } }`;
    document.head.appendChild(style);
    return () => style.remove();
  }, [paper, active]);
}

const DIALOG_WIDTH: Record<ReceiptPaper, 'xs' | 'sm' | 'md'> = { A4: 'md', Letter: 'md', A5: 'sm', '80mm': 'sm' };

/** Shows a receipt (just issued, or looked up by number) with paper size, Print and Save as PDF. */
export function ReceiptDialog({ receipt, receiptNo, onClose }: { receipt: ReceiptDTO | null; receiptNo: number | null; onClose: () => void }) {
  const { data: fetched } = useApi<ReceiptDTO>(['receipt', receiptNo], receiptNo ? `/api/receipts/${receiptNo}` : null);
  const [voided, setVoided] = useState<ReceiptDTO | null>(null);
  const r = voided ?? receipt ?? (receiptNo ? fetched : null);
  const open = !!(receipt || receiptNo);
  const [voiding, setVoiding] = useState(false);
  const [reason, setReason] = useState('');
  const canVoid = isAdmin() && r && r.lines.some((l) => !l.voided);
  const { draft } = usePrintSettings();
  const defaultPaper = useReceiptPaper();
  const [paper, setPaper] = useState<ReceiptPaper | null>(null);
  const size = paper ?? defaultPaper;
  usePageSize(size, open && !!r);

  const close = () => {
    setVoided(null);
    setVoiding(false);
    setReason('');
    setPaper(null);
    onClose();
  };
  return (
    <Dialog open={open} onClose={close} fullWidth maxWidth={DIALOG_WIDTH[size]}>
      <DialogTitle>Receipt</DialogTitle>
      <DialogContent sx={{ bgcolor: '#F2F4F7' }}>
        {r && (
          // a sheet of the chosen paper, as it will print
          <Box
            className={draft ? 'paper-sheet dot-matrix' : 'paper-sheet'}
            sx={{ mx: 'auto', bgcolor: '#fff', border: '1px solid', borderColor: 'divider', boxShadow: '0 2px 8px rgba(16,24,40,0.08)', p: size === '80mm' ? 1.5 : 4, width: 'fit-content', maxWidth: '100%' }}
          >
            <div className={draft ? 'draft' : undefined}>
              <ReceiptView r={r} paper={size} />
            </div>
          </Box>
        )}
        {voiding && (
          <Stack spacing={1.5} sx={{ mt: 2, p: 1.5, border: '1px solid', borderColor: 'error.light', borderRadius: 1, bgcolor: '#fff' }}>
            <Typography variant="body2">Void the whole receipt? Every entry on it stops counting; the receipt stays in the book marked VOID.</Typography>
            <TextField label="Reason" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} />
            <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
              <Button onClick={() => setVoiding(false)}>Cancel</Button>
              <Button
                color="error"
                variant="contained"
                disabled={reason.trim().length < 3}
                onClick={async () => {
                  try {
                    setVoided(await api<ReceiptDTO>(`/api/receipts/${r!.receiptNo}/void`, { method: 'POST', body: { reason } }));
                    setVoiding(false);
                    ['receipts', 'students', 'student', 'reports', 'statement'].forEach((k) => queryClient.invalidateQueries({ queryKey: [k] }));
                    notifyOk(`Receipt ${r!.receiptNo} voided`);
                  } catch (e) {
                    notifyError(e);
                  }
                }}
              >
                Void receipt
              </Button>
            </Stack>
          </Stack>
        )}
      </DialogContent>
      {r && open && (
        <PrintArea>
          <ReceiptView r={r} paper={size} />
        </PrintArea>
      )}
      <DialogActions>
        {canVoid && !voiding && (
          <Button color="error" startIcon={<BlockIcon />} onClick={() => setVoiding(true)}>
            Void
          </Button>
        )}
        <TextField select label="Paper" value={size} onChange={(e) => setPaper(e.target.value as ReceiptPaper)} slotProps={{ select: { renderValue: (v) => (v === '80mm' ? '80 mm roll' : String(v)) } }}
          sx={{ width: 150, mr: 'auto', ml: canVoid && !voiding ? 1 : 0 }}
        >
          {RECEIPT_PAPERS.map((p) => (
            <MenuItem key={p.value} value={p.value}>
              {p.label}
              {p.value === defaultPaper ? ' - default' : ''}
            </MenuItem>
          ))}
        </TextField>
        <Button onClick={close}>Close</Button>
        {bridge && r && (
          <Button
            startIcon={<PictureAsPdfIcon />}
            onClick={async () => {
              try {
                const path = await withBusy('Creating the PDF…', () => bridge!.savePdf(`Receipt ${r.receiptNo} - ${r.student.fullName}.pdf`, false, size));
                if (path) notifyOk(`Saved ${path}`);
              } catch (e) {
                notifyError(e);
              }
            }}
          >
            Save PDF
          </Button>
        )}
        <Button variant="contained" startIcon={<PrintIcon />} onClick={() => window.print()} autoFocus>
          Print
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/**
 * The receipt layout. A4 / Letter use the full page width (school details left, receipt number right,
 * full-width item table, amount in words, two signature lines); A5 is the same, smaller; the 80 mm roll is a narrow single column.
 */
export function ReceiptView({ r, paper = 'A4' }: { r: ReceiptDTO; paper?: ReceiptPaper }) {
  const roll = paper === '80mm';
  const anyVoided = r.lines.some((l) => l.voided);
  const allVoided = r.lines.every((l) => l.voided);
  return (
    <div className={`receipt size-${paper === '80mm' ? 'roll' : paper}`}>
      <div className="r-head">
        <div className="r-school">
          <ApuleLogo size={roll ? 64 : paper === 'A5' ? 72 : 88} variant="blue" sx={{ flexShrink: 0 }} />
          <div>
            <div className="r-school-name">{r.school.name}</div>
            {r.school.address && <div>{r.school.address}</div>}
            {r.school.phone && <div>Tel: {r.school.phone}</div>}
          </div>
        </div>
        <div className="r-title">
          <div className="r-label">OFFICIAL RECEIPT</div>
          <div className="r-no">No. {r.receiptNo}</div>
          <div>{fmtDateTime(r.issuedAt)}</div>
        </div>
      </div>

      {allVoided && <div className="r-void">VOID - THIS RECEIPT HAS BEEN CANCELLED</div>}

      <table className="r-meta">
        <tbody>
          <tr>
            <td>Received from</td>
            <td>
              <b>{r.student.fullName}</b>
            </td>
            {!roll && <td>Paid by</td>}
            {!roll && <td>{r.method === 'MOBILE' ? 'Mobile money' : r.method === 'BANK' ? 'Bank' : 'Cash'}</td>}
          </tr>
          <tr>
            <td>TRN</td>
            <td>{r.student.trn || '-'}</td>
            {!roll && <td>Phone</td>}
            {!roll && <td>{r.student.phone || '-'}</td>}
          </tr>
          {roll && (
            <tr>
              <td>Paid by</td>
              <td>{r.method === 'MOBILE' ? 'Mobile money' : r.method === 'BANK' ? 'Bank' : 'Cash'}</td>
            </tr>
          )}
        </tbody>
      </table>

      <table className="r-lines">
        <thead>
          <tr>
            <th>{roll ? 'Item' : 'Description'}</th>
            {!roll && <th>Course</th>}
            <th className="num">Amount</th>
            <th className="num">{roll ? 'Bal.' : 'Balance after'}</th>
          </tr>
        </thead>
        <tbody>
          {r.lines.map((l, i) => (
            <tr key={i} className={l.voided ? 'void' : undefined}>
              <td>
                {KIND_LABEL[l.kind]}
                {roll ? ` - ${l.courseName}` : ''}
                {l.note ? ` (${l.note})` : ''}
                {l.voided ? ' - VOID' : ''}
              </td>
              {!roll && <td>{l.courseName}</td>}
              <td className="num">{mk(l.amount)}</td>
              <td className="num">{l.kind === 'RTD_FEE' ? '' : mk(l.balanceAfter)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="r-total">
        <span>Total received</span>
        <span>{mk(r.total)}</span>
      </div>
      <div className="r-words">{amountInWords(r.total)}</div>
      {anyVoided && !allVoided && <div className="r-void">CONTAINS VOIDED ENTRIES</div>}

      <div className="r-sign">
        <div>
          <div className="r-line" />
          Received by: {r.issuedBy ?? ''} (cashier)
        </div>
        {!roll && (
          <div>
            <div className="r-line" />
            Student's signature
          </div>
        )}
      </div>
      <LegalFooter doc="receipt" compact />
    </div>
  );
}
