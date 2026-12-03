/**
 * Demand notices for late payments: the printable A4 letter, and a window that previews one or many notices
 * with Print / Save as PDF. Open it from anywhere with openDemandNotices(notices).
 */
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf';
import PrintIcon from '@mui/icons-material/Print';
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import { useSyncExternalStore } from 'react';
import type { DemandNoticeDTO } from '../../server/services/demand.ts';
import { amountInWords } from '../../shared/money.ts';
import { bridge, withBusy } from '../api.ts';
import { fmtDate, mk, notifyError, notifyOk } from '../util.tsx';
import { ApuleMark } from './Logo.tsx';
import { LegalFooter, PrintStyleNote, usePrintSettings } from './PrintSupport.tsx';
import { PrintArea } from './ui.tsx';

// ------------------------------------------------------------ open from anywhere

let open: DemandNoticeDTO[] = [];
const listeners = new Set<() => void>();
export function openDemandNotices(notices: DemandNoticeDTO[]) {
  open = notices;
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Mounted once in the app shell. */
export function DemandNoticeHost() {
  const notices = useSyncExternalStore(subscribe, () => open);
  const { draft } = usePrintSettings();
  if (!notices.length) return null;
  const close = () => openDemandNotices([]);
  const one = notices.length === 1 ? notices[0]! : null;
  return (
    <Dialog open onClose={close} fullWidth maxWidth="md">
      <DialogTitle>
        {one ? `${one.title} ${one.noticeNo} - ${one.student.fullName}` : `${notices.length} demand notices`}
        <Typography variant="body2" color="text.secondary">
          {one ? `${mk(one.amount)} to be paid by ${fmtDate(one.dueDate)}` : `${mk(notices.reduce((a, n) => a + n.amount, 0))} in total. Each notice prints on its own page.`}
        </Typography>
      </DialogTitle>
      <DialogContent sx={{ bgcolor: '#F2F4F7' }}>
        {notices.map((n) => (
          <Box
            key={n.id}
            className={draft ? 'paper-sheet dot-matrix' : 'paper-sheet'}
            sx={{ mx: 'auto', my: 2, bgcolor: '#fff', border: '1px solid', borderColor: 'divider', boxShadow: '0 2px 8px rgba(16,24,40,0.08)', p: 4, maxWidth: 800 }}
          >
            <div className={draft ? 'draft' : undefined}>
              <DemandNoticeDoc n={n} />
            </div>
          </Box>
        ))}
      </DialogContent>
      <PrintArea>
        {notices.map((n, i) => (
          <div key={n.id} className={i < notices.length - 1 ? 'page-break' : undefined}>
            <DemandNoticeDoc n={n} />
          </div>
        ))}
      </PrintArea>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Box sx={{ mr: 'auto' }}>
          <PrintStyleNote />
        </Box>
        <Button onClick={close}>Close</Button>
        {bridge && (
          <Button
            startIcon={<PictureAsPdfIcon />}
            onClick={async () => {
              try {
                const name = one ? `${one.noticeNo} ${one.student.fullName}.pdf` : `Demand notices ${new Date().toISOString().slice(0, 10)}.pdf`;
                const path = await withBusy('Creating the PDF…', () => bridge!.savePdf(name, false, 'A4'));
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

// ------------------------------------------------------------ the letter

const firstName = (full: string) => full.trim().split(/\s+/)[0] ?? full;

export function DemandNoticeDoc({ n }: { n: DemandNoticeDTO }) {
  const final = n.level >= 3;
  return (
    <div className="doc demand">
      <div className="banner">
        <ApuleMark size={58} sx={{ mr: 2, alignSelf: 'center' }} />
        <div style={{ flex: 1 }}>
          <small>{n.school.name}</small>
          <h1>{n.title}</h1>
          <div>Late payment of course fees</div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <small>
            {n.school.address}
            {n.school.address && <br />}
            {n.school.phone && `Tel ${n.school.phone}`}
          </small>
        </div>
      </div>

      <div className="two-col" style={{ marginTop: 14 }}>
        <div>
          <div className="muted">To</div>
          <div style={{ fontSize: 15, fontWeight: 600 }}>{n.student.fullName}</div>
          {n.student.phone && <div>Phone {n.student.phone}</div>}
          {n.student.trn && <div>TRN {n.student.trn}</div>}
        </div>
        <table className="dn-ref">
          <tbody>
            <tr>
              <td className="muted">Notice no.</td>
              <td>
                <b>{n.noticeNo}</b>
              </td>
            </tr>
            <tr>
              <td className="muted">Date</td>
              <td>{fmtDate(n.issuedAt.slice(0, 10))}</td>
            </tr>
            <tr>
              <td className="muted">Pay by</td>
              <td>
                <b>{fmtDate(n.dueDate)}</b>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <p style={{ marginTop: 16 }}>Dear {firstName(n.student.fullName)},</p>
      <p>
        <b>RE: {final ? 'FINAL DEMAND' : 'DEMAND'} FOR PAYMENT OF OUTSTANDING COURSE FEES - {mk(n.amount)}</b>
      </p>
      <p>
        Our records show that the following amount is owed on your account with {n.school.name}
        {n.lastPayment ? `. Your last payment was received on ${fmtDate(n.lastPayment)}${n.daysSincePayment !== null ? `, ${n.daysSincePayment} days ago` : ''}.` : ', and no payment has been recorded so far.'}
        {n.previous.length > 0 &&
          ` This follows our earlier notice${n.previous.length === 1 ? '' : 's'} ${n.previous.map((p) => `${p.noticeNo} of ${fmtDate(p.issuedAt.slice(0, 10))}`).join(' and ')}, which ${n.previous.length === 1 ? 'has' : 'have'} not been settled.`}
      </p>

      <table>
        <thead>
          <tr>
            <th>Course</th>
            <th>Enrolled</th>
            <th className="num">Course fee</th>
            <th className="num">Paid / credited</th>
            <th className="num">Amount owed</th>
          </tr>
        </thead>
        <tbody>
          {n.items.map((i, k) => (
            <tr key={k}>
              <td>{i.courseName}</td>
              <td>{i.enrolDate ? fmtDate(i.enrolDate) : '-'}</td>
              <td className="num">{mk(i.fee)}</td>
              <td className="num">{mk(i.paid)}</td>
              <td className="num">
                <b>{mk(i.balance)}</b>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="dn-total">
        <span>TOTAL AMOUNT DUE</span>
        <span>{mk(n.amount)}</span>
      </div>
      <div className="muted" style={{ fontStyle: 'italic', marginTop: 2 }}>
        {amountInWords(n.amount)}
      </div>

      <p style={{ marginTop: 14 }}>
        You are hereby {final ? 'finally ' : ''}required to pay the full amount of <b>{mk(n.amount)}</b> on or before <b>{fmtDate(n.dueDate)}</b> (
        {n.daysToPay} days from the date of this notice). Payment can be made at our office in cash, by mobile money or by bank transfer; please quote
        notice number {n.noticeNo}. If you cannot pay in full, contact the office before the due date to agree a payment plan in writing.
      </p>
      <p>
        {final
          ? 'This is our final notice. If the amount is not paid or a written payment plan agreed by the due date, your lessons and test bookings will be suspended and the debt will be referred for collection or legal recovery without further notice to you.'
          : 'If the amount is not paid by the due date, the school may suspend your lessons and test bookings and take further steps to recover the debt.'}
      </p>
      <p>If you have already paid, please accept our thanks and bring your receipt to the office so that we can update our records.</p>

      <div className="dn-sign">
        <div>
          <div className="dn-line" />
          For {n.school.name}
          <br />
          {n.issuedBy ?? ''}
        </div>
        <div>
          <div className="dn-line" />
          Received by the student (signature and date)
        </div>
      </div>
      <LegalFooter doc="demand" />
    </div>
  );
}
