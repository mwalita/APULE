/**
 * APULE Server (Primary): owns the database, serves the API on the office network,
 * advertises itself with mDNS, runs daily backups, and shows the same UI locally.
 */
import { app, BrowserWindow, dialog, ipcMain, Menu, shell, Tray, nativeImage } from 'electron';
import { Bonjour, type Service } from 'bonjour-service';
import { accessSync, constants, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_PORT, MDNS_SERVICE_TYPE, SERVER_HOSTNAME } from '../shared/api.ts';
import { createServer, type ApuleServer } from '../server/app.ts';
import { listBackups, restoreBackup, runBackup } from '../server/backup.ts';
import { getSetting, setSetting } from '../server/db/db.ts';
import { importLegacyWorkbook, readWorkbook, reportToXlsx } from '../server/import/excel.ts';
import { authenticate, jwtSecret } from '../server/auth.ts';
import { createMainWindow, lanAddresses, registerCommonIpc, singleInstance } from './common.ts';
import { startNameResponder } from './hostname.ts';

const PORT = Number(process.env.APULE_PORT ?? DEFAULT_PORT);
const BACKUP_EVERY_MS = 24 * 60 * 60 * 1000;

/** Shared data folder so the database does not depend on which Windows user is logged in. */
function dataDir(): string {
  const candidates = [process.env.APULE_DATA_DIR, process.env.ProgramData && join(process.env.ProgramData, 'APULE'), join(app.getPath('userData'), 'data')];
  for (const dir of candidates) {
    if (!dir) continue;
    try {
      mkdirSync(dir, { recursive: true });
      accessSync(dir, constants.W_OK);
      return dir;
    } catch {
      /* try the next one */
    }
  }
  throw new Error('No writable data folder');
}

let server: ApuleServer | null = null;
let bonjour: Bonjour | null = null;
let advert: Service | null = null;
let stopNameResponder: (() => void) | null = null;
let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let backupTimer: NodeJS.Timeout | null = null;
let quitting = false;

const DATA = () => dataDir();
const DB_PATH = () => join(DATA(), 'apule.db');
const backupDir = () => (server && getSetting(server.db, 'backup_dir')) || join(DATA(), 'backups');

async function startServer(): Promise<void> {
  server = createServer({ dbPath: DB_PATH(), backupDir: join(DATA(), 'backups'), version: app.getVersion() });
  await server.listen(PORT, '0.0.0.0');
  // APULE_NO_MDNS=1: do not announce apule-server.local (used by the manual builder so it never clashes with the real server)
  if (process.env.APULE_NO_MDNS) return;
  bonjour = new Bonjour();
  advert = bonjour.publish({ name: `APULE Server (${hostname()})`, type: MDNS_SERVICE_TYPE, port: PORT, txt: { app: 'apule', v: app.getVersion(), host: SERVER_HOSTNAME } });
  stopNameResponder = startNameResponder();
}

async function stopServer(): Promise<void> {
  stopNameResponder?.();
  stopNameResponder = null;
  advert?.stop?.();
  bonjour?.destroy();
  bonjour = advert = null;
  await server?.close();
  server = null;
}

async function backupIfDue(): Promise<void> {
  if (!server) return;
  const last = Number(getSetting(server.db, 'last_backup_at') ?? 0);
  if (Date.now() - last < BACKUP_EVERY_MS) return;
  try {
    await runBackup(server.db, backupDir());
    setSetting(server.db, 'last_backup_at', String(Date.now()));
  } catch (err) {
    console.error('automatic backup failed', err);
  }
}

function updateTray(): void {
  if (!tray) return;
  const ips = lanAddresses().map((a) => `${a.address}:${PORT}`);
  tray.setToolTip(`APULE Server - running\n${SERVER_HOSTNAME}\n${ips.join('\n') || 'No network'}`);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'APULE Server is running', enabled: false },
      { label: `Clients connect to ${SERVER_HOSTNAME}`, enabled: false },
      ...ips.map((ip) => ({ label: `   (current address ${ip})`, enabled: false })),
      { type: 'separator' },
      { label: 'Open APULE', click: () => showWindow() },
      { label: 'Open backups folder', click: () => shell.openPath(backupDir()) },
      { type: 'separator' },
      { label: 'Stop server and quit', click: () => { quitting = true; app.quit(); } },
    ]),
  );
}

function showWindow(): void {
  if (!win || win.isDestroyed()) {
    win = createMainWindow('primary', 'APULE Server');
    win.on('close', (e) => {
      // Closing the window keeps the server running for the other computers.
      if (!quitting) {
        e.preventDefault();
        win?.hide();
        tray?.displayBalloon?.({ title: 'APULE Server', content: 'Still running in the background so other computers can connect.' });
      }
    });
  }
  win.show();
  win.focus();
}

/** Admin-only actions that touch files on this computer: only reachable through IPC, never over the network. */
function registerPrimaryIpc(): void {
  const requireAdmin = (token: string) => {
    if (!server) throw new Error('Server is not running');
    const user = authenticate(server.db, jwtSecret(server.db), token);
    if (!user || user.role !== 'ADMIN') throw new Error('Only an administrator can do this');
    return user;
  };

  ipcMain.handle('apule:server-info', () => ({ port: PORT, hostname: SERVER_HOSTNAME, lan: lanAddresses(), dataDir: DATA(), backupDir: backupDir() }));

  ipcMain.handle('apule:import-workbook', async (_e, token: string, password: string) => {
    const user = requireAdmin(token);
    const pick = await dialog.showOpenDialog(win!, {
      title: 'Choose the old ledger workbook',
      filters: [{ name: 'Excel workbook', extensions: ['xlsx'] }],
      properties: ['openFile'],
    });
    if (pick.canceled || !pick.filePaths[0]) return null;
    const wb = await readWorkbook(readFileSync(pick.filePaths[0]), password);
    await runBackup(server!.db, backupDir()); // safety copy before a large change
    const report = importLegacyWorkbook(server!.db, wb, user.id);
    const reportPath = join(DATA(), `import-report-${Date.now()}.xlsx`);
    writeFileSync(reportPath, await reportToXlsx(report));
    server!.io.emit('changed', { entity: 'student' });
    server!.io.emit('changed', { entity: 'course' });
    const { issues, possibleDuplicates, ...summary } = report;
    return { summary, issues: issues.length, duplicates: possibleDuplicates.length, reportPath };
  });

  ipcMain.handle('apule:open-path', (_e, token: string, path: string) => {
    requireAdmin(token);
    return shell.openPath(path);
  });

  ipcMain.handle('apule:choose-backup-dir', async (_e, token: string) => {
    requireAdmin(token);
    const pick = await dialog.showOpenDialog(win!, { title: 'Backup folder', properties: ['openDirectory', 'createDirectory'] });
    if (pick.canceled || !pick.filePaths[0]) return null;
    setSetting(server!.db, 'backup_dir', pick.filePaths[0]);
    return pick.filePaths[0];
  });

  ipcMain.handle('apule:restore-backup', async (_e, token: string, file: string) => {
    requireAdmin(token);
    const backup = listBackups(backupDir()).find((b) => b.file === file);
    if (!backup) throw new Error('Backup not found');
    const confirm = await dialog.showMessageBox(win!, {
      type: 'warning',
      buttons: ['Restore', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      title: 'Restore backup',
      message: `Replace ALL current data with the backup from ${new Date(backup.createdAt).toLocaleString()}?`,
      detail: 'Everything recorded after that backup will be lost. Other computers will be disconnected briefly. A safety copy of the current data is kept.',
    });
    if (confirm.response !== 0) return false;
    await stopServer();
    try {
      restoreBackup(backup.path, DB_PATH());
    } finally {
      await startServer();
    }
    return true;
  });
}

// Distinct name (and so a distinct single-instance lock and settings folder) from the client app.
app.setName(process.env.APULE_APP_NAME || 'APULE Server');

if (singleInstance(() => showWindow())) {
  app.whenReady().then(async () => {
    app.setAppUserModelId('mw.apule.server');
    registerCommonIpc('primary');
    registerPrimaryIpc();
    try {
      await startServer();
    } catch (err: any) {
      dialog.showErrorBox(
        'APULE Server could not start',
        err?.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Is APULE Server already running?` : String(err?.message ?? err),
      );
      app.exit(1);
      return;
    }
    tray = new Tray(nativeImage.createFromPath(join(__dirname, '..', 'ui', 'icon.png')));
    tray.on('click', () => showWindow());
    updateTray();
    setInterval(updateTray, 60_000);
    void backupIfDue();
    backupTimer = setInterval(() => void backupIfDue(), 60 * 60 * 1000);
    showWindow();
  });

  app.on('window-all-closed', () => {
    /* keep running in the tray */
  });

  app.on('before-quit', (e) => {
    if (!server) return;
    quitting = true;
    e.preventDefault();
    if (backupTimer) clearInterval(backupTimer);
    // Exit policy: always leave a fresh backup behind when the server stops (unless one was just made).
    const finalBackup = async () => {
      if (!server) return;
      const last = Number(getSetting(server.db, 'last_backup_at') ?? 0);
      if (Date.now() - last < 10 * 60_000) return;
      try {
        await runBackup(server.db, backupDir());
        setSetting(server.db, 'last_backup_at', String(Date.now()));
      } catch (err) {
        console.error('backup on exit failed', err);
      }
    };
    finalBackup()
      .then(() => stopServer())
      .finally(() => app.exit(0));
  });
}
