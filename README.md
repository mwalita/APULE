# APULE Driving School ledger

Desktop app that replaces `1.RECEIPT BOOK-BALANCES CHECK.xlsx`. One computer runs **APULE Server** and holds the database. Every other computer on the same Wi-Fi runs **APULE** (the client) and works on the same data live.

## Installing in the office

1. **Server computer** (should stay on during office hours): run `APULE Server Setup x.y.z.exe`. It needs administrator rights so it can open port 4100 in Windows Firewall for the local network.
2. Start APULE Server and create the administrator account.
3. Go to **Settings → Import the old Excel ledger**, choose the workbook and enter its password. Open the import report it produces and work through the *Rows to review* sheet.
4. In **Settings**, enter the school's name, address and phone (they are printed on receipts). Then add staff under **Users**.
5. **Other computers**: run `APULE Setup x.y.z.exe`. It always connects to the server by its network name, **`apule-server.local`**, so nothing needs to be typed in and it keeps working when the router gives the server a new IP address.

**About the server name.** The APULE Server answers for `apule-server.local` itself, using multicast DNS. Windows 10/11 resolves these names without any router or DNS-server setup. If a router blocks multicast (rare; some "guest" or "client isolation" Wi-Fi modes do), clients can still connect by typing the server's IP address on the connect screen. Only one APULE Server should run per network.

**Server vs Workstation.** The two apps look different, so nobody mixes them up:

| | APULE Server | APULE (Workstation) |
|---|---|---|
| Icon and logo tile | navy | APULE blue |
| Sidebar badge | SERVER | WORKSTATION |
| Thin strip along the top of the window | navy | blue |
| Status bar (bottom left) | Online dot and a server icon; hover for "This computer is the APULE Server" and how many computers are connected | Online dot and a computer icon; hover for the server name, click to change server |

**Menu bar and shortcuts (Windows conventions).** File, Students, Receipts, Reports, View, Tools (administrators) and Help are along the top of the window.
- **Menus:** Alt plus the underlined letter opens a menu (Alt+F, Alt+S, Alt+R, Alt+P, Alt+V, Alt+T, Alt+H); F10 goes to the menu bar, and the arrow keys move between menus.
- **Shortcuts:**

| Keys | Action |
|---|---|
| Ctrl+F | Find a student |
| Ctrl+N / Ctrl+Shift+N | New student / new receipt |
| Ctrl+P | Print |
| F12 or Ctrl+Shift+S | Save as PDF |
| F5 or Ctrl+R | Refresh |
| Ctrl+Tab | Next tab |
| Alt+Home | Dashboard |
| Alt+← / Alt+→ | Back / forward |
| Ctrl+Shift+L | Late payments |
| Ctrl+Shift+M | Send a message |
| Ctrl+= / Ctrl+- / Ctrl+0 | Zoom |
| Alt+F4 | Exit |
| F1 | Full list of shortcuts |

**Exiting and logging out.** Exit and Log out always ask first:
- APULE waits for anything still saving, and lists unsaved work that would be lost.
- You are always logged out.
- On the server, it says how many workstations will disconnect and makes a backup first. Closing the server window only hides it to the tray.

After a period with no activity, APULE logs out by itself (default 30 minutes; Settings → General), with a one-minute warning. **My profile** (File menu, your name in the sidebar, or the exit dialog) lets anyone change their own name and password.

**Dashboard.** Click **Customise** on the dashboard to choose which figures and cards show, put them in order, and pick a bar or pie chart for the breakdown cards (money this month by type, owed by course, enrolments this month, courses by status). The bars/pie switch is also on each chart card. The layout is saved per user on each computer; *Back to the standard layout* resets it. Beside the notifications bell are quick buttons for New student, New receipt, Late payments, Send a message, Reports, Refresh and Help.

**School logo.** Administrators can upload the school's own logo (PNG, JPG, WEBP or SVG) under Settings → General → School logo. It replaces the built-in APULE logo in the app, on the login screen and on receipts, statements, reports and demand notices, on every computer. *Use the APULE logo* goes back to the built-in one.

**Printouts.** Receipts, statements and the weekly report print in an ink-saving dot-matrix style by default: plain black typewriter text, thin rules, no logo, colour or charts. You can switch to the standard colour style under Settings → Printouts. Receipts are laid out for **A4** paper by default; a different default (A5, Letter or an 80 mm receipt roll) can be set in Settings → Printouts, and the Paper box on each receipt changes the size for that printout. Each document type carries its own legal notice at the bottom; administrators can edit the wording in the same place. The default wording is a starting point; have the school's legal adviser check it. While APULE is busy saving, loading a page, exporting, making a PDF or importing, a "Please wait" box shows in the middle of the screen.

**Help and the user manual.** Press F1 (or go to Help > Help for beginners) for step-by-step guides. The complete user manual, with screenshots of every screen, is a PDF in the `manual\` folder. It is installed with both apps and opens from Help > User manual (PDF). After changing APULE, run `npm run manual`: it deletes the old manual and builds a new one for the current version. `npm run dist` also does this before building the installers. The screenshots use made-up demo data (`scripts/demo-data.ts`), never real students. The guides themselves live in `src/shared/help.ts`, so the in-app help and the PDF always say the same thing.

**Tables.** Every column that can be filtered has a small arrow beside its name (like Excel's AutoFilter); click it to type or pick a filter, and a funnel shows which columns are filtered. Tables also have plus 20 / 50 / 100 rows per page (20 by default). The large tables (students, receipt book, outstanding balances, activity log) load only the page being viewed.

**Corrections: reversals, adjustments and cancellations.** Nothing that touches money is deleted. Administrators reverse a wrong entry (or void a whole receipt), *Adjust* a course balance (add a charge, write off an amount, or correct the fee), or cancel a course with a reason (what is still owed is written off; reinstating charges it again). Statements show each of these as its own line: an entry and its reversal cancel each other out. The student's page lists every change with who made it and why.

**Demand notices.** For debt follow-up, print a formal demand notice for a student who owes money (their page → *Demand notice*), or for everyone on the late-payments list at once (bell → Late payments). Notices are numbered (DN-000001), give a number of days to pay (Settings → General, 7 by default), and escalate: first notice, second notice, then final demand. Reports → Demand notices shows who has paid since, who is still waiting and who is past the due date. The legal wording is editable in Settings → Printouts.

**Deleting things (administrators).** A student entered by mistake or twice can be deleted from their page (the red bin next to *Edit*). You have to give a reason and type "delete", APULE makes a backup first, and a full copy goes into the activity log. Students with receipts in the receipt book can't be deleted, because receipt numbers must never have gaps; cancel their courses instead. In Settings → Courses & prices you can delete a wrong price (a course keeps at least one) or a course nobody has enrolled on. In Settings → Users you can remove a user: they can no longer log in, their username is freed, and their name stays on the records they made.

**Where things are.** The Dashboard is the home page. Course prices and staff accounts are in **Settings** (tabs: General, Courses & prices, Users, Backups & data, and Network on the server). Press Ctrl+K anywhere to search for a student.

**Weekly report.** Go to **Reports → Weekly report (PDF)**, pick the week, and choose **Save as PDF** or **Print**. It covers money received by day, staff member and payment method; new students and enrolments; every movement; and a *Needs attention* list: voided entries, refunds, fees different from the price list, fee changes, cancellations, price changes, students in credit, students who owe money and haven't paid for 30+ days, and backups that are out of date. This works on every computer.

Closing the server window keeps it running in the tray so clients stay connected. To stop it, right-click the tray icon and choose **Stop server and quit**.

Data lives in `C:\ProgramData\APULE\apule.db`. A backup is made automatically once a day (the last 30 are kept), and **Settings → Backups** has *Back up now* and *Restore*.

## Development

```bash
npm install
npm test               # unit + API tests (run from an upper-case C:\ path on Windows, see note)
npm run typecheck
npm run start:primary  # build and run the server app (APULE_DATA_DIR=<folder> to use a scratch database)
npm run start:client   # build and run the client app
npm run dist           # build both Windows installers into release/
npm run import -- <workbook.xlsx> <password> <scratch.db> [report.xlsx]   # try the import without the UI
```

Note: on Windows, run vitest from `C:\...`, not `c:\...`. A lower-case drive letter loads vitest twice, and you get `Cannot read properties of undefined (reading 'config')`.

**Logo.** The APULE logo is drawn in code in `src/shared/logo.ts`, which is the single source. `npm run logo` regenerates the standalone SVGs in `src/ui/public/logo/` and the PNG icons: `build/icon.png` for the installer and app, `src/ui/public/icon.png` for the tray, and `favicon.png` for the window. The wordmark uses an installed heavy font (Montserrat or Arial Black).

| Folder | What |
|---|---|
| `src/shared` | Types, validation, money, course-code normaliser, old-ledger cell parsers |
| `src/server` | Fastify API, SQLite (`node:sqlite`), auth, reports, backups, Excel import |
| `src/main` | Electron main processes: `primary.ts` (server, tray, mDNS, backups), `client.ts` (discovery) |
| `src/ui` | React UI shared by both apps |
