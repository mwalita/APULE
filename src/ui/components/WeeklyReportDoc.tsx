/** The weekly report as a printable A4 document (also shown as the on-screen preview). */
import type { WeeklyReport } from '../../server/services/weekly.ts';
import { fmtDate, fmtDateTime, KIND_LABEL, mk } from '../util.tsx';
import { ApuleMark } from './Logo.tsx';
import { BarChart, ColumnChart, compactMK } from './charts.tsx';
import { LegalFooter } from './PrintSupport.tsx';

const DAY = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function Issue({ title, count, children }: { title: string; count: number; children?: React.ReactNode }) {
  if (!count) return null;
  return (
    <div className="issue">
      <b>
        {title} ({count})
      </b>
      {children}
    </div>
  );
}

export function WeeklyReportDoc({ w }: { w: WeeklyReport }) {
  const s = w.summary;
  const i = w.issues;
  const issueCount =
    i.voided.length +
    i.refunds.length +
    i.feeOverrides.length +
    i.feeChanges.length +
    i.cancellations.length +
    i.priceChanges.length +
    i.overpaidThisWeek.length +
    i.staleDebtors.count +
    (i.backupWarning ? 1 : 0);

  return (
    <div className="doc">
      <div className="banner">
        <ApuleMark size={58} sx={{ mr: 2, alignSelf: 'center' }} />
        <div style={{ flex: 1 }}>
          <small>{w.school.name}</small>
          <h1>Weekly report</h1>
          <div>
            {fmtDate(w.period.from)} - {fmtDate(w.period.to)}
          </div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <small>
            Prepared {fmtDateTime(w.generatedAt)}
            <br />
            by {w.generatedBy}
          </small>
        </div>
      </div>

      <div className="tiles">
        <div className="tile">
          <div className="label">Money received</div>
          <div className="value">{mk(s.cashIn)}</div>
        </div>
        <div className="tile">
          <div className="label">Course payments</div>
          <div className="value">{mk(s.payments)}</div>
        </div>
        <div className="tile">
          <div className="label">RTD fees</div>
          <div className="value">{mk(s.rtdFees)}</div>
        </div>
        <div className="tile">
          <div className="label">Receipts issued</div>
          <div className="value">{s.receipts}</div>
        </div>
        <div className="tile">
          <div className="label">New students</div>
          <div className="value">{s.newStudents}</div>
        </div>
        <div className="tile">
          <div className="label">New enrolments</div>
          <div className="value">
            {s.newEnrolments} <span className="muted" style={{ fontSize: 10 }}>({mk(s.newEnrolmentFees)})</span>
          </div>
        </div>
        <div className="tile">
          <div className="label">Discounts / refunds</div>
          <div className="value">
            {mk(s.discounts)} / {mk(s.refunds)}
          </div>
        </div>
        <div className="tile">
          <div className="label">Owed today ({s.studentsOwing} students)</div>
          <div className="value">{mk(s.outstandingTotal)}</div>
        </div>
      </div>

      <h2 className="chart">Money received this week</h2>
      <div className="two-col chart" style={{ gridTemplateColumns: '3fr 2fr', alignItems: 'start' }}>
        <ColumnChart
          height={190}
          fallbackWidth={400}
          series={['Course payments', 'RTD fees']}
          data={w.byDay.map((d, k) => ({ label: `${DAY[k]} ${fmtDate(d.period)}`, tick: DAY[k], values: [d.payments - d.refunds, d.rtdFees] }))}
        />
        <div>
          <h3 style={{ marginTop: 0 }}>How students paid</h3>
          {w.byMethod.length ? (
            <BarChart
              fallbackWidth={270}
              data={w.byMethod.map((m) => ({ label: m.method === 'MOBILE' ? 'Mobile money' : m.method === 'CASH' ? 'Cash' : m.method === 'BANK' ? 'Bank' : m.method, value: m.cashIn }))}
              valueFormat={(n) => 'MK ' + compactMK(n)}
            />
          ) : (
            <div className="muted">No payments this week.</div>
          )}
        </div>
      </div>

      <h2>Needs attention</h2>
      {issueCount === 0 && <div className="ok">Nothing unusual this week.</div>}
      {i.backupWarning && <div className="issue"><b>Backups: </b>{i.backupWarning}</div>}
      <Issue title="Entries voided" count={i.voided.length}>
        <table>
          <tbody>
            {(i.voided as any[]).map((v) => (
              <tr key={v.id}>
                <td>{fmtDateTime(v.at)}</td>
                <td>{v.studentName}</td>
                <td>
                  {KIND_LABEL[v.kind]} {v.receiptNo ? `#${v.receiptNo}` : ''}
                </td>
                <td className="num">{mk(v.amount)}</td>
                <td>by {v.byUser}</td>
                <td className="muted">{v.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Issue>
      <Issue title="Refunds paid out" count={i.refunds.length}>
        <table>
          <tbody>
            {i.refunds.map((r: any) => (
              <tr key={r.id}>
                <td>{r.date}</td>
                <td>{r.studentName}</td>
                <td>#{r.receiptNo}</td>
                <td className="num">{mk(r.amount)}</td>
                <td>by {r.userName}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Issue>
      <Issue title="Enrolled at a fee different from the price list" count={i.feeOverrides.length}>
        <table>
          <tbody>
            {(i.feeOverrides as any[]).map((f) => (
              <tr key={f.id}>
                <td>{f.enrolDate}</td>
                <td>{f.studentName}</td>
                <td>{f.courseName}</td>
                <td className="num">
                  {mk(f.agreedFee)} <span className="muted">(list {mk(f.listPrice)})</span>
                </td>
                <td>by {f.byUser}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Issue>
      <Issue title="Fees changed after enrolment" count={i.feeChanges.length}>
        <table>
          <tbody>
            {i.feeChanges.map((f, k) => (
              <tr key={k}>
                <td>{fmtDateTime(f.at)}</td>
                <td>{f.studentName}</td>
                <td>{f.courseName}</td>
                <td className="num">
                  {mk(f.from)} → {mk(f.to)}
                </td>
                <td>by {f.byUser}</td>
                <td className="muted">{f.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Issue>
      <Issue title="Courses cancelled" count={i.cancellations.length}>
        <table>
          <tbody>
            {i.cancellations.map((c, k) => (
              <tr key={k}>
                <td>{fmtDateTime(c.at)}</td>
                <td>{c.studentName}</td>
                <td>{c.courseName}</td>
                <td className="num">{mk(c.fee)}</td>
                <td>by {c.byUser}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Issue>
      <Issue title="Price list changes" count={i.priceChanges.length}>
        <table>
          <tbody>
            {(i.priceChanges as any[]).map((p, k) => (
              <tr key={k}>
                <td>{p.courseName}</td>
                <td className="num">
                  {p.previous !== null ? `${mk(p.previous)} → ` : ''}
                  {mk(p.amount)}
                </td>
                <td>from {p.effectiveFrom}</td>
                <td>by {p.byUser}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Issue>
      <Issue title="Students now overpaid (in credit)" count={i.overpaidThisWeek.length}>
        <table>
          <tbody>
            {(i.overpaidThisWeek as any[]).map((o) => (
              <tr key={o.studentId}>
                <td>{o.studentName}</td>
                <td className="num">{mk(-o.balance)} in credit</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Issue>
      <Issue title={`Owing money with no payment for ${i.staleDebtors.days}+ days - ${mk(i.staleDebtors.total)}`} count={i.staleDebtors.count}>
        <table>
          <tbody>
            {i.staleDebtors.top.map((d) => (
              <tr key={d.studentId}>
                <td>{d.studentName}</td>
                <td>{d.phone ?? ''}</td>
                <td className="num">{mk(d.balance)}</td>
                <td className="muted">last activity {d.lastActivity}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {i.staleDebtors.count > i.staleDebtors.top.length && <div className="muted">…and {i.staleDebtors.count - i.staleDebtors.top.length} more (see Reports → Outstanding balances).</div>}
      </Issue>
      {i.undatedDebtors.count > 0 && (
        <div className="muted" style={{ margin: '6px 0' }}>
          Also {i.undatedDebtors.count} students from the old Excel ledger still owe {mk(i.undatedDebtors.total)}; their dates were not recorded.
        </div>
      )}

      <div className="two-col">
        <div>
          <h2>Money received by day</h2>
          <table>
            <thead>
              <tr>
                <th>Day</th>
                <th className="num">Payments</th>
                <th className="num">RTD</th>
                <th className="num">Received</th>
              </tr>
            </thead>
            <tbody>
              {w.byDay.map((d, k) => (
                <tr key={d.period}>
                  <td>
                    {DAY[k]} {d.period.slice(8)}/{d.period.slice(5, 7)}
                  </td>
                  <td className="num">{mk(d.payments)}</td>
                  <td className="num">{mk(d.rtdFees)}</td>
                  <td className="num">
                    <b>{mk(d.cashIn)}</b>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div>
          <h2>By staff member</h2>
          <table>
            <tbody>
              {w.byUser.length ? (
                w.byUser.map((u) => (
                  <tr key={(u as any).userName}>
                    <td>{(u as any).userName}</td>
                    <td className="num">{u.count} entries</td>
                    <td className="num">
                      <b>{mk(u.cashIn)}</b>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td className="muted">No entries</td>
                </tr>
              )}
            </tbody>
          </table>
          <h3>By payment method</h3>
          <table>
            <tbody>
              {w.byMethod.map((m) => (
                <tr key={m.method}>
                  <td>{m.method === 'MOBILE' ? 'Mobile money' : m.method === 'CASH' ? 'Cash' : m.method === 'BANK' ? 'Bank' : m.method}</td>
                  <td className="num">{mk(m.cashIn)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <h2>New enrolments</h2>
      {w.enrolments.length ? (
        <table>
          <thead>
            <tr>
              <th>Course</th>
              <th className="num">Enrolments</th>
              <th className="num">Already paid in full</th>
              <th className="num">Fees</th>
            </tr>
          </thead>
          <tbody>
            {w.enrolments.map((e) => (
              <tr key={e.courseName}>
                <td>{e.courseName}</td>
                <td className="num">{e.enrolments}</td>
                <td className="num">{e.fullyPaid}</td>
                <td className="num">{mk(e.fees)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="muted">No new enrolments.</div>
      )}

      <h2>All movements ({w.transactions.length})</h2>
      {w.transactions.length ? (
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Receipt</th>
              <th>Student</th>
              <th>Course</th>
              <th>Type</th>
              <th className="num">Amount</th>
              <th>Method</th>
              <th>By</th>
            </tr>
          </thead>
          <tbody>
            {w.transactions.map((t: any) => (
              <tr key={t.id} className={t.voided ? 'void' : undefined}>
                <td>{t.date}</td>
                <td>{t.receiptNo}</td>
                <td>{t.studentName}</td>
                <td>{t.courseName}</td>
                <td>{KIND_LABEL[t.kind]}</td>
                <td className="num">{mk(t.amount)}</td>
                <td>{t.method}</td>
                <td>{t.userName}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="muted">No money was recorded this week.</div>
      )}
      <LegalFooter doc="report" />
    </div>
  );
}
