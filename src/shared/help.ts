/**
 * Beginner guides: shown in the app (Help → Help for beginners, F1) and used to build the PDF user manual
 * (npm run manual), so both always say the same thing. Write for someone using a computer program for the first time.
 */
export interface HelpGuide {
  id: string;
  title: string;
  /** who the guide is for */
  audience: 'everyone' | 'administrators';
  summary: string;
  steps?: string[];
  tips?: string[];
  /** screenshots used in the PDF manual (file names produced by the manual builder) */
  shots?: { file: string; caption: string }[];
}

export const HELP_GUIDES: HelpGuide[] = [
  {
    id: 'welcome',
    title: 'Welcome to APULE',
    audience: 'everyone',
    summary:
      'APULE keeps the records of APULE Driving School: students, courses, fees, payments, receipts and reports. It replaces the old Excel receipt book. ' +
      'One office computer runs APULE Server, which holds all the records. Every other computer runs APULE (a "workstation") and works on the same records at the same time.',
    steps: [
      'Make sure the computer marked SERVER is switched on and APULE Server is running (look for the navy APULE steering-wheel icon next to the clock).',
      'On your computer, open APULE from the desktop or the Start menu. It finds the server by itself.',
      'Type your username and password and click Log in. Ask an administrator for an account if you do not have one.',
    ],
    tips: [
      'The SERVER computer has a navy badge and a navy line at the top of the window. Workstations are blue.',
      'Never share your password: everything you do is recorded under your name.',
    ],
    shots: [
      { file: 'login.png', caption: 'The log-in screen' },
      { file: 'dashboard.png', caption: 'The Dashboard, the first screen after logging in' },
    ],
  },
  {
    id: 'screen',
    title: 'Finding your way around the screen',
    audience: 'everyone',
    summary: 'Every screen has the same parts, so once you know them you can find everything.',
    steps: [
      'Menu bar (very top): File, Students, Receipts, Reports, View, Tools and Help. Click a word to see its commands.',
      'Sidebar (left): the main pages - Dashboard, Students, Receipts, Reports and Settings - and the search box.',
      'Top row: shows where you are (for example Home > Students > Tiwonge Banda), quick buttons (New student, New receipt, Late payments, Send a message, Reports, Refresh, Help) and the bell for notifications.',
      'Status bar (very bottom): the Online dot (connected to the server), the server or workstation icon (hover for details; on a workstation click it to change server), money received today, how many students owe, late payments, who is online and the last backup.',
    ],
    tips: [
      'Click the little house in the top row to go back to the Dashboard at any time.',
      'When APULE is working, a "Please wait" box appears in the middle of the screen. Wait for it to finish.',
    ],
    shots: [
      { file: 'menu-file.png', caption: 'The File menu: every command has an icon, and shortcut keys are shown on the right' },
      { file: 'statusbar.png', caption: 'The status bar at the bottom of the window' },
    ],
  },
  {
    id: 'new-student',
    title: 'Register a new student and open their account',
    audience: 'everyone',
    summary: 'Do this when a new student comes to join a course.',
    steps: [
      'Click New student (on the Dashboard or the Students page), or press Ctrl+N.',
      "Type the student's full name, phone number and TRN (Traffic Register Number) if they have one.",
      'Under Course, choose the course they are joining. The fee from the price list fills in by itself.',
      'If the student was given a different fee, change it and type the reason (for example "Promotion").',
      'Leave "Open the student\'s account statement after saving" ticked and click Save and open statement.',
      'The account statement opens, showing the course fee charged. You can print it, or take the first payment straight away.',
    ],
    tips: ['If you do not know the course yet, leave Course empty and click Save student. You can enrol them later from their page.'],
    shots: [
      { file: 'new-student.png', caption: 'New student with the course chosen' },
      { file: 'statement.png', caption: 'The account statement that opens after saving' },
    ],
  },
  {
    id: 'payment',
    title: 'Take a payment and print a receipt',
    audience: 'everyone',
    summary: 'Do this every time a student pays money, including RTD (Road Traffic) fees.',
    steps: [
      'Find the student (type their name in the search box on the left, or press Ctrl+F) and open their page.',
      'Click Record payment.',
      'Check the course, choose the type (Course payment, RTD fee or Discount) and type the amount.',
      'If the student pays an RTD fee at the same time, click "Add another line" so both go on one receipt.',
      'Choose how they paid (Cash, Mobile money or Bank) and click Save and print receipt.',
      'The receipt appears with its number. Click Print, then give the receipt to the student.',
      'Receipts are laid out for A4 paper. To print on another size (A5, Letter or an 80 mm receipt roll), choose it in the Paper box at the bottom of the receipt before you click Print or Save PDF.',
    ],
    tips: [
      'You can also start from Receipts > New receipt (Ctrl+Shift+N) and pick the student there.',
      'APULE warns you if the amount is more than the student owes.',
      'Made a mistake? Ask an administrator to void the entry; it is never deleted, only crossed out.',
    ],
    shots: [
      { file: 'student.png', caption: "A student's page: balance, courses and every payment" },
      { file: 'payment.png', caption: 'Recording a payment and an RTD fee on one receipt' },
      { file: 'receipt.png', caption: 'The receipt, ready to print' },
    ],
  },
  {
    id: 'find',
    title: 'Find students, receipts and information in tables',
    audience: 'everyone',
    summary: 'Every list in APULE can be searched and filtered, and shows 20 rows at a time so it stays quick.',
    steps: [
      'To find a student quickly, type part of their name, phone, TRN or a receipt number in the search box on the left (Ctrl+F).',
      'In any table, click the small arrow beside a column name to filter that column, type what you are looking for and press Enter. For example click the arrow beside Name and type "phiri".',
      'Some columns give a list to pick from instead (for example Paid by: Cash, Mobile money, Bank).',
      'A filtered column shows a funnel instead of the arrow; click it to change or clear that filter.',
      'Click Clear filters to show everything again.',
      'At the bottom of the table choose 20, 50 or 100 rows per page, and use the arrows to move between pages.',
    ],
    shots: [{ file: 'students.png', caption: 'The students list: the arrows beside the column names open the filters' }],
  },
  {
    id: 'statement',
    title: 'Print a student statement',
    audience: 'everyone',
    summary: 'A statement shows everything charged and paid on a course, with the running balance, up to today or until the course is finished.',
    steps: [
      "Open the student's page and click Statement (or go to Receipts > Student statements and choose the student).",
      'If the student has more than one course, choose the course or All courses.',
      'Click Print, or Save as PDF to keep a copy on the computer.',
    ],
    tips: ['When a course is finished, open it on the student page, click Edit and set Status to Completed. The statement then shows the completion date.'],
    shots: [{ file: 'statement.png', caption: 'A statement in the ink-saving dot-matrix style' }],
  },
  {
    id: 'receipt-book',
    title: 'Look up or reprint a receipt',
    audience: 'everyone',
    summary: 'Every receipt issued in APULE is kept in the receipt book.',
    steps: [
      'Click Receipts in the sidebar. The Receipt book tab lists receipts, newest first.',
      'Click the arrow beside Receipt or Student and type a receipt number or a name, or choose dates at the top.',
      'Click a receipt to open it, then Print or Save PDF.',
    ],
    shots: [{ file: 'receipt-book.png', caption: 'The receipt book' }],
  },
  {
    id: 'late',
    title: 'Late payments and messages',
    audience: 'everyone',
    summary: 'The bell in the top row shows messages from other computers, important alerts and students who are late paying.',
    steps: [
      'Click the bell. The Messages & alerts tab shows messages and alerts; the Late payments tab lists students who owe money and have not paid for a while.',
      'After phoning a late student, click the clock next to their name, choose when to be reminded again and write a note (for example "Will pay on Friday").',
      'To send a message to everyone (or one person), type it at the top of the Messages tab and click Send. It pops up on the other computers straight away.',
    ],
    shots: [
      { file: 'notifications.png', caption: 'Messages and alerts' },
      { file: 'late-payments.png', caption: 'Late payments with the "contacted" button' },
    ],
  },
  {
    id: 'demand',
    title: 'Demand notices for late payments',
    audience: 'everyone',
    summary: 'A demand notice is a formal printed letter asking a student who owes money to pay by a date. Use it for debt follow-up.',
    steps: [
      'For one student: open their page and click Demand notice (it shows only when they owe money). Check the amount, then click Issue and print.',
      'For everyone who is late: click the bell, open the Late payments tab and click "Print demand notices for all". Or click the hammer icon next to one name.',
      'The notice opens ready to print or save as PDF. Give it to the student or send it, and ask them to sign the "received" line if you hand it over.',
      'Each notice gets a number (for example DN-000012) and asks for payment within the number of days set in Settings (7 days unless changed).',
      'If you issue another notice later, it becomes a Second demand notice, then a Final demand notice, which warns that lessons and tests will be suspended and the debt referred for collection.',
      'Reports > Demand notices lists every notice: who has paid since, who is still waiting, and who is past the due date. Click a row to reprint it.',
    ],
    tips: [
      'While a notice is waiting, the student is taken off the late-payments reminders until the due date.',
      "Have the school's legal adviser check the wording printed at the bottom (Settings > Printouts).",
    ],
  },
  {
    id: 'corrections',
    title: 'Reversals, adjustments and cancellations',
    audience: 'administrators',
    summary: 'Mistakes are never deleted. They are corrected with a reversal, an adjustment or a cancellation, and every one shows on the statement.',
    steps: [
      "Reverse an entry: on the student's page, click the reverse arrow at the end of the payment, discount, refund or RTD fee, and give a reason. The entry is crossed out and the statement shows it with a matching reversal line dated today.",
      'Reverse a whole receipt: open the receipt (Receipts > Receipt book) and click Void. Every entry on it is reversed.',
      'Adjust a balance: click Adjust on the course. Choose Add a charge (for example extra lessons), Write off an amount, or Correct the course fee, enter the amount and a reason. The statement shows an adjustment line.',
      'Cancel a course: click Edit on the course, choose Cancelled and give a reason. What is still owed is written off and the statement shows the cancellation. Choose Active again to reinstate the course; the written-off amount is charged again.',
      'Each course on the student page has a "Changes to this account" list showing every adjustment, cancellation and reinstatement, with who made it and why.',
    ],
  },
  {
    id: 'reports',
    title: 'Reports and the weekly report',
    audience: 'everyone',
    summary: 'Reports show money received, who owes money and how many students joined each course.',
    steps: [
      'Click Reports in the sidebar. Overview shows the main graphs.',
      'Weekly report (PDF) gives a full report for one week, Monday to Sunday. Use the arrows to choose the week, then Save as PDF or Print.',
      'Money received, Outstanding balances and Enrolments show tables you can filter and export to Excel.',
    ],
    shots: [
      { file: 'reports.png', caption: 'Reports overview' },
      { file: 'weekly.png', caption: 'The weekly report as it prints (dot-matrix style)' },
    ],
  },
  {
    id: 'exit',
    title: 'End of the day: log out and exit',
    audience: 'everyone',
    summary: 'Always log out when someone else will use the computer, and exit APULE at the end of the day.',
    steps: [
      'To let someone else use the computer: File > Log out. APULE stays open for the next person.',
      'To close APULE: File > Exit (or Alt+F4). APULE asks first and tells you if anything has not been saved.',
      'On the SERVER computer, File > Stop server and exit stops the server for everyone, so only do it when the office is closed. It makes a backup first.',
    ],
    tips: [
      'If you forget to log out, APULE logs you out by itself after a period without activity.',
      'Change your own password any time under File > My profile.',
    ],
    shots: [
      { file: 'exit.png', caption: 'APULE asks before exiting and warns about unsaved work' },
      { file: 'profile.png', caption: 'My profile: change your name or password' },
    ],
  },
  {
    id: 'admin',
    title: 'For administrators: prices, users and settings',
    audience: 'administrators',
    summary: 'Administrators look after the price list, staff accounts, printouts, backups and the activity log under Settings.',
    steps: [
      'Settings > Courses & prices: click Prices next to a course to set a new price and the date it starts. Students already enrolled keep their fee.',
      'Settings > Courses & prices: the red bin deletes a course nobody has enrolled on. In the Prices window, the red bin deletes a wrong price; every course keeps at least one price.',
      'Settings > Users: add staff, choose Clerk or Administrator, reset passwords or disable accounts. The red bin removes a user: they can no longer log in, but their name stays on the receipts and records they made.',
      "Deleting a student: open the student's page and click the red bin next to Edit. This is for students entered by mistake or twice. Students who have receipts in the receipt book can't be deleted; cancel their courses instead. APULE makes a backup first and keeps a copy in the activity log.",
      'Settings > Printouts: choose dot-matrix (ink saving) or colour printing, choose the receipt paper size (A4 by default; A5, Letter or 80 mm roll), and edit the legal notice printed on receipts, statements and reports.',
      'Settings > Backups & data (server only): make a backup now, choose the backup folder, or restore a backup.',
      'Settings > Activity log: see every change made in APULE, who made it and when.',
    ],
    tips: ['Keep a copy of the backups folder on a USB drive or in OneDrive.', 'Only administrators can void entries, record refunds and change fees after enrolment.'],
    shots: [
      { file: 'settings-prices.png', caption: 'Courses and prices' },
      { file: 'settings-printouts.png', caption: 'Printouts and legal notices' },
      { file: 'settings-audit.png', caption: 'The activity log' },
    ],
  },
  {
    id: 'problems',
    title: 'If something goes wrong',
    audience: 'everyone',
    summary: 'Most problems have a simple fix.',
    steps: [
      '"Server offline" (red at the top or bottom of the screen): check that the SERVER computer is on and APULE Server is running, and that your computer is on the office Wi-Fi. APULE reconnects by itself.',
      'Forgotten password: ask an administrator to set a new one under Settings > Users.',
      'Printer uses too much ink: ask an administrator to choose Dot-matrix under Settings > Printouts.',
      'A payment was entered wrongly: ask an administrator to void it, then enter it again correctly.',
    ],
  },
];

/** Keyboard shortcuts (shown in Help and in the shortcuts dialog). */
export function shortcutRows(admin: boolean, isServer = false): [string, string][] {
  return [
    ['Alt + underlined letter', 'Open a menu (Alt+F File, Alt+S Students, Alt+R Receipts, Alt+P Reports, Alt+V View, Alt+H Help' + (admin ? ', Alt+T Tools)' : ')')],
    ['F10', 'Go to the menu bar; then ← → ↑ ↓ and Enter'],
    [`Ctrl+F`, 'Find a student'],
    [`Ctrl+N`, 'New student'],
    [`Ctrl+Shift+N`, 'New receipt'],
    [`Ctrl+P`, 'Print (receipts, statements, reports)'],
    [`F12  or  Ctrl+Shift+S`, 'Save as PDF'],
    [`F5  or  Ctrl+R`, 'Refresh'],
    [`Ctrl+Tab  /  Ctrl+Shift+Tab`, 'Next / previous tab on the page'],
    ['Alt+Home', 'Dashboard'],
    ['Alt+←  /  Alt+→', 'Back / forward'],
    [`Ctrl+Shift+L`, 'Late payments'],
    [`Ctrl+Shift+M`, 'Send a message'],
    [`Ctrl+=  /  Ctrl+-  /  Ctrl+0`, 'Zoom in / out / actual size (or Ctrl + mouse wheel)'],
    ['Esc', 'Close a dialog or menu'],
    [isServer ? 'Alt+F4' : 'Alt+F4', isServer ? 'Close the window (the server keeps running in the tray)' : 'Exit APULE (asks first)'],
    ['F1', 'Help for beginners'],
  ];
}

export const DEVELOPER = { name: 'Great Idea', email: 'greatideacreativeworks@gmail.com' };
