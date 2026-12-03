import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron';
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { hostname, networkInterfaces } from 'node:os';
import { basename, join } from 'node:path';
import { paperSpec } from '../shared/paper.ts';

export type AppMode = 'primary' | 'client';

/** IPv4 addresses on the office network (Wi-Fi / Ethernet), for display and for clients to type in. */
export function lanAddresses(): { name: string; address: string }[] {
  const out: { name: string; address: string }[] = [];
  for (const [name, list] of Object.entries(networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')) out.push({ name, address: a.address });
    }
  }
  return out;
}

export function createMainWindow(mode: AppMode, title: string): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 1000,
    minHeight: 640,
    title,
    show: false,
    icon: join(__dirname, '..', 'ui', mode === 'primary' ? 'favicon-server.png' : 'favicon-client.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  win.once('ready-to-show', () => win.show());

  // External links open in the normal browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file:') && !url.startsWith(process.env.APULE_DEV_URL ?? '\0')) e.preventDefault();
  });

  if (process.env.APULE_DEV_URL) win.loadURL(process.env.APULE_DEV_URL);
  else win.loadFile(join(__dirname, '..', 'ui', 'index.html'));
  return win;
}

export function registerCommonIpc(mode: AppMode): void {
  ipcMain.on('apule:mode', (e) => {
    e.returnValue = mode;
  });
  // Port of the local APULE Server (the Server app talks to itself on 127.0.0.1)
  ipcMain.on('apule:port', (e) => {
    e.returnValue = Number(process.env.APULE_PORT ?? 4100);
  });
  // Help → User manual: the newest PDF in the manual folder (installed with the app, or in the project folder when developing)
  ipcMain.handle('apule:open-manual', async () => {
    const dirs = [join(process.resourcesPath ?? '', 'manual'), join(__dirname, '..', '..', 'manual')];
    for (const dir of dirs) {
      if (!existsSync(dir)) continue;
      const pdf = readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.pdf')).sort().pop();
      if (pdf) {
        const err = await shell.openPath(join(dir, pdf));
        return err || null;
      }
    }
    return 'The user manual was not found. Ask your administrator to reinstall APULE.';
  });
  ipcMain.handle('apule:info', () => ({ mode, version: app.getVersion(), hostname: hostname(), lan: lanAddresses() }));

  // The app draws its own menu bar (File, Students, ...). Removing Electron's hidden default menu
  // frees shortcuts like Ctrl+R and Ctrl+N for APULE.
  Menu.setApplicationMenu(null);
  ipcMain.handle('apule:zoom', (e, dir: 'in' | 'out' | 'reset') => {
    const wc = e.sender;
    const level = dir === 'reset' ? 0 : wc.getZoomLevel() + (dir === 'in' ? 0.5 : -0.5);
    wc.setZoomLevel(Math.max(-3, Math.min(3, level)));
    return Math.round(wc.getZoomFactor() * 100);
  });
  ipcMain.handle('apule:quit', () => {
    app.quit();
  });

  // Turn what the window is currently showing for print (the report) into an A4 PDF and let the user save it.
  ipcMain.handle('apule:save-pdf', async (e, suggestedName: string, landscape = false, paper?: string) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (!win) return null;
    // Receipts can be A4 (default), A5, Letter or an 80 mm roll; other documents are A4.
    const spec = paperSpec(paper);
    const m = paper ? spec.pdfMargin : 0.5;
    const pdf = await e.sender.printToPDF({
      pageSize: paper ? spec.pdf : 'A4',
      landscape: !!landscape,
      printBackground: true,
      margins: { top: m, bottom: paper === '80mm' ? m : m + 0.1, left: m, right: m },
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate:
        '<div style="width:100%;font-size:8px;color:#666;padding:0 12mm;display:flex;justify-content:space-between">' +
        '<span>APULE Driving School</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>',
    });
    const safeName = basename(String(suggestedName || 'report')).replace(/[^\w .-]+/g, '_').replace(/(\.pdf)?$/i, '.pdf');
    const pick = await dialog.showSaveDialog(win, {
      title: 'Save report as PDF',
      defaultPath: join(app.getPath('documents'), safeName),
      filters: [{ name: 'PDF document', extensions: ['pdf'] }],
    });
    if (pick.canceled || !pick.filePath) return null;
    writeFileSync(pick.filePath, pdf);
    void shell.openPath(pick.filePath);
    return pick.filePath;
  });
}

export function singleInstance(onSecond: () => void): boolean {
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return false;
  }
  app.on('second-instance', onSecond);
  return true;
}
