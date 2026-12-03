/**
 * Default legal notices printed at the bottom of each document.
 * Administrators can replace them in Settings → Printouts. These defaults are a starting point
 * and should be reviewed by the school's legal adviser before use.
 */
export type LegalDoc = 'receipt' | 'statement' | 'report' | 'demand';

export const LEGAL_DEFAULTS: Record<LegalDoc, string> = {
  receipt:
    'This receipt is valid only if it shows this receipt number and is signed by an authorised cashier of APULE Driving School. ' +
    'Course fees received are applied to the course named above and are refundable only in line with the school\'s published refund policy. ' +
    'RTD fees are collected on behalf of the Directorate of Road Traffic and Safety Services and are passed on in full; the school is not responsible for ' +
    'RTD charges, test bookings or decisions. Please check this receipt before leaving and report any error within 7 days. Keep it as your proof of payment; ' +
    'lost receipts can only be replaced by a certified copy.',
  statement:
    'This statement shows the transactions recorded by APULE Driving School up to the date printed above. Payments made after that date, or not yet ' +
    'recorded, are not included. This statement is not a receipt. Please report any difference within 14 days of the statement date, quoting your receipt ' +
    'numbers. The school may correct errors at any time. Any balance due must be paid in full before the final driving test is booked or a completion ' +
    'certificate is issued.',
  demand:
    'This notice is a formal demand for payment of the amount shown, which is due under the course agreement between you and APULE Driving School. ' +
    'If you have already paid, please bring your receipt to the office so that our records can be corrected, and ignore this notice. ' +
    'If you dispute the amount, contact the office in writing before the due date. If payment is not received by the due date, the school may suspend ' +
    'lessons and the booking of tests, withhold completion documents, and refer the debt for collection or legal recovery, and reasonable costs of ' +
    'recovery may be added where the law allows. This notice is not a receipt.',
  report:
    'CONFIDENTIAL - for the internal use of APULE Driving School management only. This report contains personal and financial information about students ' +
    'and must be stored securely and not copied or shared outside the school. Figures are based on records entered in APULE at the time of printing and may ' +
    'change if entries are corrected or voided later.',
};

export const LEGAL_SETTING_KEY: Record<LegalDoc, string> = {
  receipt: 'legal_receipt',
  statement: 'legal_statement',
  report: 'legal_report',
  demand: 'legal_demand',
};
