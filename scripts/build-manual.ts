/**
 * Builds the complete APULE user manual (PDF with screenshots) into ./manual/.
 *
 *   npm run manual        (also runs automatically before building the installers: npm run dist)
 *
 * 1. Creates fictional demo data (scripts/demo-data.ts) - no real customers appear in the manual.
 * 2. Starts a private copy of APULE Server (own port, own name, no network announcement) and takes screenshots.
 * 3. Writes the manual from the same guides the app shows under Help (src/shared/help.ts), plus the screenshots.
 * 4. Deletes the previous manual in ./manual and saves the new one, named with the app version.
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DEVELOPER, HELP_GUIDES, shortcutRows } from '../src/shared/help.ts';
import { BRAND_BLUE, logoSvg } from '../src/shared/logo.ts';
import { DEMO_USERS, seedDemo } from './demo-data.ts';

const root = resolve(import.meta.dirname, '..');
const version: string = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
const require = createRequire(join(root, 'package.json'));
const { _electron } = require('playwright-core');

const log = (...a: unknown[]) => console.log('[manual]', ...a);
const work = mkdtempSync(join(tmpdir(), 'apule-manual-'));
log('demo data in', work);
await seedDemo(join(work, 'apule.db'));

// ---------------------------------------------------------------- screenshots
const PORT = '4199';
const app = await _electron.launch({
  executablePath: join(root, 'node_modules/electron/dist/electron.exe'),
  args: [join(root, 'dist/main/primary.cjs')],
  env: { ...process.env, APULE_DATA_DIR: work, APULE_PORT: PORT, APULE_APP_NAME: 'APULE Server (manual)', APULE_NO_MDNS: '1' },
});
const p = await app.firstWindow();
await p.setViewportSize({ width: 1366, height: 860 });
const shots: Record<string, string> = {};
const shot = async (name: string, clip?: { x: number; y: number; width: number; height: number }) => {
  await p.mouse.move(1355, 815); // park the mouse in an empty corner so no tooltip shows in the picture
  await p.waitForTimeout(1000);
  shots[name] = (await p.screenshot(clip ? { clip } : {})).toString('base64');
  log('screenshot', name);
};
const go = async (hash: string, waitText: string | RegExp) => {
  await p.goto(p.url().split('#')[0] + '#' + hash);
  await p.getByText(waitText).first().waitFor({ timeout: 20000 });
};
const apiGet = (path: string) =>
  p.evaluate(
    async ([path, port]: readonly [string, string]) => {
      const t = sessionStorage.getItem('apule.token');
      return (await fetch(`http://127.0.0.1:${port}${path}`, { headers: { authorization: 'Bearer ' + t } })).json();
    },
    [path, PORT] as const,
  );

await p.getByRole('button', { name: 'Log in' }).waitFor({ timeout: 30000 });
await shot('login.png');
await p.getByLabel(/^Username/).fill(DEMO_USERS.admin.username);
await p.getByLabel(/^Password/).fill(DEMO_USERS.admin.password);
await p.getByRole('button', { name: 'Log in' }).click();
await p.getByText('Needs attention').first().waitFor({ timeout: 30000 });
await shot('dashboard.png');
await shot('statusbar.png', { x: 0, y: 860 - 40, width: 1366, height: 40 });

await p.locator('nav[aria-label="Menu bar"] button', { hasText: /^File$/ }).click();
await shot('menu-file.png');
await p.keyboard.press('Escape');

await go('/students', 'Only students who owe money');
// filter arrow beside the Name heading
await p.getByRole('button', { name: /^Filter Name/ }).click();
await p.keyboard.type('ba');
await p.waitForTimeout(800);
await shot('students.png');
await p.keyboard.press('Enter');
await p.getByRole('button', { name: 'Clear filters' }).click();

await p.getByRole('button', { name: 'New student' }).first().click();
await p.getByLabel(/^Full name/).fill('Tamara Nkhoma');
await p.getByRole('dialog').getByLabel('Phone').fill('0999123456');
await p.getByRole('combobox', { name: /Course the student is joining/ }).click();
await p.getByRole('option', { name: /^B - 30 days/ }).click();
await shot('new-student.png');
await p.getByRole('button', { name: 'Save and open statement' }).click();
await p.getByText('Statement of account').first().waitFor({ timeout: 20000 });
await shot('statement.png');

const owing = (await apiGet('/api/students?limit=40&f_balance=positive')).rows as { id: number; fullName: string }[];
const student = owing.find((s) => s.fullName !== 'Tamara Nkhoma') ?? owing[0]!;
await go(`/students/${student.id}`, 'Record payment');
await shot('student.png');
await p.getByRole('button', { name: 'Record payment' }).first().click();
await p.getByRole('dialog').getByLabel('Amount').first().fill('50000');
await p.getByRole('button', { name: /Add another line/ }).click();
await p.getByRole('dialog').getByLabel('Amount').nth(1).fill('53000');
await shot('payment.png');
await p.getByRole('button', { name: 'Save and print receipt' }).click();
await p.getByText('OFFICIAL RECEIPT').first().waitFor({ timeout: 20000 });
await shot('receipt.png');
await p.getByRole('button', { name: 'Close' }).click();

await go('/receipts', 'Receipt book');
await shot('receipt-book.png');

await p.getByLabel('Notifications').click();
await p.getByRole('tab', { name: /Messages/ }).click();
await shot('notifications.png');
await p.getByRole('tab', { name: /Late payments/ }).click();
await shot('late-payments.png');
await p.keyboard.press('Escape');

await go('/reports', /last 12 months/);
await shot('reports.png');
await go('/reports?tab=weekly', 'Needs attention');
await shot('weekly.png');

await go(`/students/${student.id}`, 'Record payment');
await p.getByRole('button', { name: 'Record payment' }).first().click();
await p.getByRole('dialog').getByLabel('Amount').first().fill('20000');
await p.keyboard.press('Alt+f');
await p.waitForTimeout(400);
await p.locator('[role=menuitem]', { hasText: /Stop server and exit/ }).click();
await shot('exit.png');
await p.getByRole('button', { name: 'Cancel' }).last().click();
await p.waitForTimeout(300);
await p.getByRole('button', { name: 'Cancel' }).last().click();

await go('/profile', 'Change my password');
await shot('profile.png');
await go('/settings?tab=prices', 'Courses and prices');
await shot('settings-prices.png');
await go('/settings?tab=printouts', 'Legal notices on printouts');
await shot('settings-printouts.png');
await go('/settings?tab=audit', /entries/);
await shot('settings-audit.png');
await go('/help', 'Welcome to APULE');
await shot('help.png');

// ---------------------------------------------------------------- the manual
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const img = (file: string, caption: string) =>
  shots[file] ? `<figure><img src="data:image/png;base64,${shots[file]}" alt="${esc(caption)}"/><figcaption>${esc(caption)}</figcaption></figure>` : '';
const today = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

const chapters = HELP_GUIDES.map((g, i) => {
  const n = i + 2;
  return `<section class="chapter">
  <h2><span class="num">${n}</span> ${esc(g.title)}</h2>
  ${g.audience === 'administrators' ? '<p class="badge">For administrators</p>' : ''}
  <p class="lead">${esc(g.summary)}</p>
  ${g.steps ? `<h3>Step by step</h3><ol>${g.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}
  ${(g.tips ?? []).map((t) => `<div class="tip"><b>Tip.</b> ${esc(t)}</div>`).join('')}
  ${(g.shots ?? []).map((s) => img(s.file, s.caption)).join('')}
</section>`;
}).join('\n');

const html = `<!doctype html><html><head><meta charset="utf-8"><title>APULE User Manual</title><style>
  @page { size: A4; margin: 16mm 15mm 18mm; }
  body { font-family: 'Segoe UI', Roboto, Arial, sans-serif; color: #101828; font-size: 11pt; line-height: 1.5; margin: 0; }
  .cover { height: 250mm; display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center; page-break-after: always; }
  .cover .logo { width: 70mm; height: 70mm; }
  .cover h1 { font-size: 30pt; margin: 14mm 0 2mm; font-weight: 600; }
  .cover .sub { font-size: 15pt; color: #475467; }
  .cover .meta { margin-top: 18mm; color: #475467; font-size: 10.5pt; }
  .cover .dev { margin-top: 28mm; font-size: 10pt; color: #667085; }
  h2 { font-size: 18pt; font-weight: 600; color: ${BRAND_BLUE}; border-bottom: 2px solid ${BRAND_BLUE}; padding-bottom: 2mm; margin: 0 0 4mm; }
  h2 .num { display: inline-block; min-width: 10mm; color: #fff; background: ${BRAND_BLUE}; border-radius: 2mm; text-align: center; margin-right: 3mm; font-size: 14pt; padding: 0 2mm; }
  h3 { font-size: 12pt; margin: 5mm 0 2mm; }
  .chapter { page-break-before: always; }
  .lead { font-size: 11.5pt; }
  .badge { display: inline-block; background: #EEF2FF; color: ${BRAND_BLUE}; border-radius: 99px; padding: 0 3mm; font-size: 9pt; font-weight: 600; margin: 0 0 2mm; }
  ol li { margin-bottom: 1.5mm; }
  .tip { background: #FFFAEB; border: 1px solid #FEDF89; border-radius: 2mm; padding: 2.5mm 3.5mm; margin: 2.5mm 0; font-size: 10pt; }
  figure { margin: 5mm 0; page-break-inside: avoid; }
  figure img { width: 100%; border: 1px solid #D0D5DD; border-radius: 1.5mm; }
  figcaption { font-size: 9pt; color: #475467; font-style: italic; margin-top: 1.5mm; text-align: center; }
  table { width: 100%; border-collapse: collapse; font-size: 10pt; }
  th, td { text-align: left; padding: 1.6mm 2mm; border-bottom: 1px solid #EAECF0; vertical-align: top; }
  th { background: #F2F4F7; }
  kbd { font-family: inherit; font-size: 9pt; border: 1px solid #D0D5DD; border-bottom-width: 2px; border-radius: 1mm; padding: 0 1.5mm; background: #F9FAFB; white-space: nowrap; }
  .toc li { margin-bottom: 1mm; }
</style></head><body>

<div class="cover">
  <div class="logo">${logoSvg({ bg: BRAND_BLUE, radius: 40 })}</div>
  <h1>APULE User Manual</h1>
  <div class="sub">Driving school records: students, fees, receipts and reports</div>
  <div class="meta">Version ${esc(version)} · ${esc(today)}</div>
  <div class="dev">System developed by ${esc(DEVELOPER.name)} · ${esc(DEVELOPER.email)}</div>
</div>

<section>
  <h2>Contents</h2>
  <ol class="toc">
    <li>Before you start</li>
    ${HELP_GUIDES.map((g) => `<li>${esc(g.title)}</li>`).join('')}
    <li>Appendix A - Keyboard shortcuts</li>
    <li>Appendix B - Words used in APULE</li>
  </ol>
  <p>The pictures in this manual use made-up students and figures. Your screens show your own school's records.</p>
  <p>The same guides are inside APULE: press <kbd>F1</kbd> or choose <b>Help &gt; Help for beginners</b>.</p>
  ${img('help.png', 'Help inside APULE (F1)')}
</section>

<section class="chapter">
  <h2><span class="num">1</span> Before you start</h2>
  <p class="lead">APULE has two parts. They look different so nobody mixes them up.</p>
  <table>
    <tr><th></th><th>APULE Server</th><th>APULE (Workstation)</th></tr>
    <tr><td>Install on</td><td>One office computer that stays on while the office is open</td><td>Every other office computer</td></tr>
    <tr><td>What it does</td><td>Keeps all the records and makes daily backups</td><td>Works on the records kept by the server</td></tr>
    <tr><td>How to recognise it</td><td>Navy icon, SERVER badge, navy line at the top of the window</td><td>Blue icon, WORKSTATION badge, blue line at the top</td></tr>
  </table>
  <h3>Installing</h3>
  <ol>
    <li>On the server computer, run <b>APULE Server Setup</b>. It needs administrator rights so that the other computers can connect through Windows Firewall.</li>
    <li>Start APULE Server and create the first administrator account.</li>
    <li>On every other computer, run <b>APULE Setup</b>. Workstations find the server by its name, <b>apule-server.local</b>, on the office Wi-Fi.</li>
    <li>The administrator adds a user account for every member of staff under <b>Settings &gt; Users</b>.</li>
  </ol>
  <div class="tip"><b>Tip.</b> The old Excel receipt book can be brought in once, under <b>Settings &gt; Backups &amp; data &gt; Import the old Excel ledger</b> on the server computer.</div>
</section>

${chapters}

<section class="chapter">
  <h2><span class="num">A</span> Keyboard shortcuts</h2>
  <p>APULE uses the usual Windows keys.</p>
  <table>${shortcutRows(true, false).map(([k, v]) => `<tr><td style="width:62mm"><kbd>${esc(k)}</kbd></td><td>${esc(v)}</td></tr>`).join('')}</table>
</section>

<section class="chapter">
  <h2><span class="num">B</span> Words used in APULE</h2>
  <table>
    <tr><td style="width:45mm"><b>Account statement</b></td><td>A list of everything charged and paid on a student's course, with the balance after each line.</td></tr>
    <tr><td><b>Balance</b></td><td>What the student still has to pay for the course. A negative balance means the student has paid too much (is in credit).</td></tr>
    <tr><td><b>Dot-matrix style</b></td><td>The ink-saving way APULE prints: black typewriter-style text without logos, colours or charts.</td></tr>
    <tr><td><b>Enrolment</b></td><td>A student joining a course at an agreed fee.</td></tr>
    <tr><td><b>Late payment</b></td><td>A student who owes money and has not paid for a number of days (30 unless changed in Settings).</td></tr>
    <tr><td><b>RTD fee</b></td><td>Road Traffic fee collected on behalf of the Directorate of Road Traffic and Safety Services. It is not part of the course balance.</td></tr>
    <tr><td><b>Server / Workstation</b></td><td>The server computer keeps the records; workstations are the other office computers using them.</td></tr>
    <tr><td><b>TRN</b></td><td>Traffic Register Number of the student.</td></tr>
    <tr><td><b>Void</b></td><td>Cancelling an entry or receipt. It stays in the records, crossed out, and no longer counts.</td></tr>
  </table>
  <h3>Help and support</h3>
  <p>APULE was developed by <b>${esc(DEVELOPER.name)}</b>. For support or changes, write to <b>${esc(DEVELOPER.email)}</b>.</p>
</section>
</body></html>`;

const htmlPath = join(work, 'manual.html');
writeFileSync(htmlPath, html);
const pdfB64: string = await app.evaluate(
  async ({ BrowserWindow }: any, a: { file: string; version: string }) => {
    const w = new BrowserWindow({ show: false, width: 900, height: 1200 });
    await w.loadFile(a.file);
    const pdf = await w.webContents.printToPDF({
      pageSize: 'A4',
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: `<div style="width:100%;font-size:8px;color:#667085;padding:0 15mm;display:flex;justify-content:space-between"><span>APULE User Manual · version ${a.version}</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>`,
      margins: { top: 0.6, bottom: 0.7, left: 0.6, right: 0.6 },
    });
    w.destroy();
    return pdf.toString('base64');
  },
  { file: htmlPath, version },
);
await app.evaluate(({ app }: any) => app.exit(0)).catch(() => {});

// ---------------------------------------------------------------- replace the previous manual
const outDir = join(root, 'manual');
mkdirSync(outDir, { recursive: true });
for (const f of readdirSync(outDir)) if (f.toLowerCase().endsWith('.pdf')) rmSync(join(outDir, f));
const outFile = join(outDir, `APULE User Manual v${version}.pdf`);
writeFileSync(outFile, Buffer.from(pdfB64, 'base64'));
writeFileSync(
  join(outDir, 'README.txt'),
  `This folder holds the APULE user manual (PDF).\r\nIt is generated - do not edit it by hand. After changing APULE, run:  npm run manual\r\nThe old manual is removed and replaced with a new one for the current version (${version}).\r\nIt is also built automatically by "npm run dist" and installed with both apps (Help > User manual).\r\n`,
);
try {
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }); // the private server may still be closing its database
} catch {
  log('note: could not remove the temporary demo data in', work);
}
log('saved', outFile);
