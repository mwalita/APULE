/**
 * APULE Client: a window onto the APULE Server running on another computer in the office.
 * It finds the server with mDNS, or uses an address typed in by the user.
 */
import { app, ipcMain } from 'electron';
import { Bonjour } from 'bonjour-service';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_SERVER_URL, MDNS_SERVICE_TYPE } from '../shared/api.ts';
import { createMainWindow, registerCommonIpc, singleInstance } from './common.ts';

const configFile = () => join(app.getPath('userData'), 'client.json');

function readConfig(): { server?: string } {
  try {
    return JSON.parse(readFileSync(configFile(), 'utf8'));
  } catch {
    return {};
  }
}

function discover(timeoutMs = 3000): Promise<{ name: string; url: string; host: string }[]> {
  return new Promise((resolve) => {
    const bonjour = new Bonjour();
    const found = new Map<string, { name: string; url: string; host: string }>();
    const browser = bonjour.find({ type: MDNS_SERVICE_TYPE }, (svc) => {
      // Always connect by the server's network name, so a new IP address from the router does not matter.
      const name = (svc.txt as Record<string, string> | undefined)?.host;
      if (name) {
        const url = `http://${name}:${svc.port}`;
        found.set(url, { name: svc.name, url, host: name });
      }
    });
    setTimeout(() => {
      browser.stop();
      bonjour.destroy();
      resolve([...found.values()]);
    }, timeoutMs);
  });
}

let win: Electron.BrowserWindow | null = null;

// Distinct name (and so a distinct single-instance lock and settings folder) from the server app.
app.setName('APULE');

if (singleInstance(() => win?.show())) {
  app.whenReady().then(() => {
    app.setAppUserModelId('mw.apule.client');
    registerCommonIpc('client');
    // Unless someone deliberately typed another address, always use the standard server name.
    ipcMain.handle('apule:get-server', () => readConfig().server ?? DEFAULT_SERVER_URL);
    ipcMain.handle('apule:set-server', (_e, url: string | null) => {
      writeFileSync(configFile(), JSON.stringify({ ...readConfig(), server: url ?? undefined }, null, 2));
      return true;
    });
    ipcMain.handle('apule:discover', () => discover());
    win = createMainWindow('client', 'APULE');
  });
  app.on('window-all-closed', () => app.quit());
}
