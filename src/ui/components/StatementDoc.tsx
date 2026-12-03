/** A student's statement of account as a printable A4 document (also the on-screen preview). */
import type { Statement } from '../../server/services/receipting.ts';
import { fmtDate, fmtDateTime, mk } from '../util.tsx';
import { ApuleMark } from './Logo.tsx';
import { LegalFooter } from './PrintSupport.tsx';

const STATUS: Record<string, string> = { ACTIVE: 'In progress', COMPLETED: 'Completed', CANCELLED: 'Cancelled' };

/** Short tag in front of lines that are not ordinary charges or payments. */
const LINE_TAG: Partial<Record<string, string>> = { REVERSAL: 'REVERSAL', CANCELLATION: 'CANCELLED', REINSTATEMENT: 'REINSTATED', ADJUSTMENT: 'ADJ' };

export function StatementDoc({ s }: { s: Statement }) {
  const asAt = fmtDate(s.generatedAt.slice(0, 10));
  return (
    <div className="doc">
      <div className="banner">
        <ApuleMark size={58} sx={{ mr: 2, alignSelf: 'center' }} />
        <div style={{ flex: 1 }}>
          <small>{s.school.name}</small>
          <h1>Statement of account</h1>
          <div>as at {asAt}</div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <small>
            {s.school.address}
            {s.school.address && <br />}
            {s.school.phone && `Tel ${s.school.phone}`}
          </small>
        </div>
      </div>

      <div className="two-col" style={{ marginTop: 12 }}>
        <div>
          <div className="muted">Student</div>
          <div style={{ fontSize: 15, fontWeight: 500 }}>{s.student.fullName}</div>
          {s.student.phone && <div>Phone {s.student.phone}</div>}
          {s.student.trn && <div>TRN {s.student.trn}</div>}
        </div>
        <div className="tile" style={{ justifySelf: 'end', minWidth: 220, borderLeftColor: s.balance > 0 ? '#c62828' : '#2e7d32' }}>
          <div className="label">{s.balance > 0 ? 'Balance due' : s.balance < 0 ? 'In credit' : 'Balance'}</div>
          <div className="value">{mk(Math.abs(s.balance))}</div>
        </div>
      </div>

      {s.accounts.map((a) => (
        <div key={a.enrolmentId}>
          <h2>
            {a.courseName} - {STATUS[a.status] ?? a.status}
          </h2>
          <div className="muted" style={{ marginBottom: 6 }}>
            Enrolled {a.enrolDate ? fmtDate(a.enrolDate) : 'date not recorded'}
            {a.status === 'COMPLETED' ? (a.completedAt ? ` · completed ${fmtDate(a.completedAt)}` : ' · completed') : a.status === 'ACTIVE' ? ` · statement up to ${asAt}` : ''}
            {a.legacy && ' · brought forward from the old Excel ledger'}
          </div>
          {a.cancellation && (
            <div className="st-note st-cancel">
              CANCELLED{a.cancellation.date ? ` on ${fmtDate(a.cancellation.date)}` : ''}
              {a.cancellation.by ? ` by ${a.cancellation.by}` : ''}
              {a.cancellation.reason ? `: ${a.cancellation.reason}` : ''}. This course no longer counts towards the balance due.
            </div>
          )}
          <table>
            <thead>
              <tr>
                <th style={{ width: 90 }}>Date</th>
                <th>Description</th>
                <th style={{ width: 80 }}>Ref</th>
                <th className="num">Charged</th>
                <th className="num">Paid / credited</th>
                <th className="num">Balance</th>
              </tr>
            </thead>
            <tbody>
              {a.lines.map((l, i) => (
                <tr key={i} className={`st-${l.type.toLowerCase()}`}>
                  <td>{l.date ? fmtDate(l.date) : <span className="muted">-</span>}</td>
                  <td className="desc">
                    {LINE_TAG[l.type] && <span className="st-tag">{LINE_TAG[l.type]}</span>}
                    {l.description}
                  </td>
                  <td className="muted">{l.ref ?? ''}</td>
                  <td className="num">{l.debit ? mk(l.debit) : ''}</td>
                  <td className="num">{l.credit ? mk(l.credit) : ''}</td>
                  <td className="num">
                    <b>{mk(l.balance)}</b>
                  </td>
                </tr>
              ))}
              <tr>
                <td colSpan={3} style={{ textAlign: 'right', fontWeight: 500 }}>
                  Totals ({a.totals.balance > 0 ? 'balance due' : a.totals.balance < 0 ? 'in credit' : 'fully paid'} in the last column)
                </td>
                <td className="num">{mk(a.totals.debits)}</td>
                <td className="num">{mk(a.totals.credits)}</td>
                <td className="num" style={{ fontWeight: 700, color: a.totals.balance > 0 ? '#c62828' : '#2e7d32' }}>
                  {mk(Math.abs(a.totals.balance))}
                </td>
              </tr>
            </tbody>
          </table>
          {a.rtd.length > 0 && (
            <div className="muted" style={{ marginTop: 6 }}>
              Road Traffic (RTD) fees collected and passed on to the Directorate (not part of the course balance):{' '}
              {a.rtd.map((r) => `${r.date ? fmtDate(r.date) : 'undated'} ${mk(r.amount)}${r.ref ? ` (${r.ref})` : ''}${r.reversed ? ' - reversed' : ''}`).join('; ')} - total {mk(a.totals.rtd)}.
            </div>
          )}
          <div className="muted" style={{ marginTop: 4 }}>
            Summary: fees {mk(a.totals.fees)} · paid {mk(a.totals.paid)}
            {a.totals.discounts ? ` · discounts ${mk(a.totals.discounts)}` : ''}
            {a.totals.refunds ? ` · refunded ${mk(a.totals.refunds)}` : ''}
            {a.totals.writtenOff ? ` · written off on cancellation ${mk(a.totals.writtenOff)}` : ''}
            {a.reversals > 0 &&
              ` · ${a.reversals} entr${a.reversals === 1 ? 'y was' : 'ies were'} reversed; each is shown with its reversal, which cancels it out`}
            {a.adjustments > 0 && ` · ${a.adjustments} fee adjustment${a.adjustments === 1 ? '' : 's'}`}.
          </div>
        </div>
      ))}
      {!s.accounts.length && <div className="muted" style={{ marginTop: 12 }}>This student is not enrolled in any course.</div>}

      <div className="muted" style={{ marginTop: 24, display: 'flex', justifyContent: 'space-between' }}>
        <span>
          Prepared {fmtDateTime(s.generatedAt)} by {s.generatedBy}
        </span>
        <span>Signature: ____________________</span>
      </div>
      <LegalFooter doc="statement" />
    </div>
  );
}
