import { contextBridge, ipcRenderer } from 'electron';

const mode: 'primary' | 'client' = ipcRenderer.sendSync('apule:mode');
const port: number = ipcRenderer.sendSync('apule:port');

/** The only bridge between the web UI and the computer. Kept deliberately small. */
const api = {
  mode,
  port,
  openManual: (): Promise<string | null> => ipcRenderer.invoke('apule:open-manual'),
  info: () => ipcRenderer.invoke('apule:info'),
  savePdf: (suggestedName: string, landscape?: boolean, paper?: string): Promise<string | null> => ipcRenderer.invoke('apule:save-pdf', suggestedName, landscape, paper),
  zoom: (dir: 'in' | 'out' | 'reset'): Promise<number> => ipcRenderer.invoke('apule:zoom', dir),
  quit: () => ipcRenderer.invoke('apule:quit'),
  // client
  getServer: (): Promise<string | null> => ipcRenderer.invoke('apule:get-server'),
  setServer: (url: string | null) => ipcRenderer.invoke('apule:set-server', url),
  discover: () => ipcRenderer.invoke('apule:discover'),
  // primary (admin token required; checked in the main process)
  serverInfo: () => ipcRenderer.invoke('apule:server-info'),
  importWorkbook: (token: string, password: string) => ipcRenderer.invoke('apule:import-workbook', token, password),
  openPath: (token: string, path: string) => ipcRenderer.invoke('apule:open-path', token, path),
  chooseBackupDir: (token: string) => ipcRenderer.invoke('apule:choose-backup-dir', token),
  restoreBackup: (token: string, file: string) => ipcRenderer.invoke('apule:restore-backup', token, file),
};

contextBridge.exposeInMainWorld('apule', api);
export type ApuleBridge = typeof api;
