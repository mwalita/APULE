import { QueryClient } from '@tanstack/react-query';
import { io, type Socket } from 'socket.io-client';
import { DEFAULT_PORT, type UserDTO } from '../shared/api.ts';

export interface Bridge {
  mode: 'primary' | 'client';
  port: number;
  openManual(): Promise<string | null>;
  info(): Promise<{ mode: string; version: string; hostname: string; lan: { name: string; address: string }[] }>;
  getServer(): Promise<string | null>;
  setServer(url: string | null): Promise<boolean>;
  discover(): Promise<{ name: string; url: string; host: string }[]>;
  savePdf(suggestedName: string, landscape?: boolean, paper?: string): Promise<string | null>;
  zoom(dir: 'in' | 'out' | 'reset'): Promise<number>;
  quit(): Promise<void>;
  serverInfo(): Promise<{ port: number; hostname: string; lan: { name: string; address: string }[]; dataDir: string; backupDir: string }>;
  importWorkbook(token: string, password: string): Promise<null | {
    summary: Record<string, any>;
    issues: number;
    duplicates: number;
    reportPath: string;
  }>;
  openPath(token: string, path: string): Promise<string>;
  chooseBackupDir(token: string): Promise<string | null>;
  restoreBackup(token: string, file: string): Promise<boolean>;
}

declare global {
  interface Window {
    apule?: Bridge;
  }
}

/** In a plain browser (development) behave like the primary talking to localhost. */
export const bridge: Bridge | undefined = window.apule;
export const isPrimary = (bridge?.mode ?? 'primary') === 'primary';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

let baseUrl = isPrimary ? `http://127.0.0.1:${bridge?.port ?? DEFAULT_PORT}` : '';
let token: string | null = sessionStorage.getItem('apule.token');
let socket: Socket | null = null;
const authListeners = new Set<() => void>();

export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false } },
});

export function getBaseUrl() {
  return baseUrl;
}
export function setBaseUrl(url: string) {
  baseUrl = url.replace(/\/+$/, '');
}
export function getToken() {
  return token;
}

export function setAuth(newToken: string | null, user?: UserDTO) {
  token = newToken;
  if (newToken) sessionStorage.setItem('apule.token', newToken);
  else sessionStorage.removeItem('apule.token');
  if (user) sessionStorage.setItem('apule.user', JSON.stringify(user));
  else if (!newToken) sessionStorage.removeItem('apule.user');
  connectSocket();
  authListeners.forEach((l) => l());
}

export function onAuthChange(fn: () => void) {
  authListeners.add(fn);
  return () => {
    authListeners.delete(fn);
  };
}

export function currentUser(): UserDTO | null {
  const s = sessionStorage.getItem('apule.user');
  return token && s ? (JSON.parse(s) as UserDTO) : null;
}

// ------------------------------------------------------------ "work in progress" tracking (centred loading indicator)

let busy: { id: number; label: string }[] = [];
let busySeq = 0;
const busyListeners = new Set<() => void>();
const emitBusy = () => busyListeners.forEach((l) => l());

/** Mark the start of something the user is waiting for; returns a function that marks the end. */
export function beginBusy(label = 'Working…'): () => void {
  const id = ++busySeq;
  busy = [...busy, { id, label }];
  emitBusy();
  let done = false;
  return () => {
    if (done) return;
    done = true;
    busy = busy.filter((b) => b.id !== id);
    emitBusy();
  };
}

/** Run something the user waits for (a PDF, an import, an export...) with the loading indicator showing. */
export async function withBusy<T>(label: string, fn: () => Promise<T>): Promise<T> {
  const end = beginBusy(label);
  try {
    return await fn();
  } finally {
    end();
  }
}

export function subscribeBusy(cb: () => void) {
  busyListeners.add(cb);
  return () => {
    busyListeners.delete(cb);
  };
}
/** Label of the most recent unfinished task, or '' when nothing is running. */
export const currentBusyLabel = () => busy[busy.length - 1]?.label ?? '';

function busyLabelFor(path: string, method: string): string {
  if (path.startsWith('/api/auth/login')) return 'Signing in…';
  if (path.startsWith('/api/setup')) return 'Creating the administrator…';
  if (/\/void$/.test(path)) return 'Voiding…';
  if (path === '/api/receipts') return 'Saving the payment…';
  if (path === '/api/backups') return 'Making a backup…';
  if (path === '/api/messages') return 'Sending…';
  if (path.includes('/enrolments')) return 'Saving the enrolment…';
  if (method === 'DELETE') return 'Deleting…';
  return 'Saving…';
}

export async function api<T = any>(path: string, init: { method?: string; body?: unknown; busy?: string | false } = {}): Promise<T> {
  const method = init.method ?? 'GET';
  // Changes always show the indicator; reads only when asked (pages show it through their queries).
  const end = init.busy === false ? null : method !== 'GET' || init.busy ? beginBusy(init.busy || busyLabelFor(path, method)) : null;
  try {
    return await request<T>(path, init);
  } finally {
    end?.();
  }
}

async function request<T>(path: string, init: { method?: string; body?: unknown }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(baseUrl + path, {
      method: init.method ?? 'GET',
      headers: {
        ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(computerName ? { 'x-apule-computer': computerName } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'Cannot reach the APULE Server. Check that it is running and that this computer is on the same Wi-Fi.');
  }
  if (res.status === 401 && token && !path.startsWith('/api/auth/login')) {
    setAuth(null);
    throw new ApiError(401, 'Your session has ended. Please log in again.');
  }
  const text = await res.text();
  const data = text ? JSON.parse(text) : undefined;
  if (!res.ok) throw new ApiError(res.status, data?.error ?? `Request failed (${res.status})`);
  return data as T;
}

/** Download an export from the server and hand it to the browser's save dialog. */
export async function download(path: string) {
  const end = beginBusy('Preparing the Excel file…');
  try {
    await downloadFile(path);
  } finally {
    end();
  }
}

async function downloadFile(path: string) {
  const res = await fetch(baseUrl + path, { headers: token ? { authorization: `Bearer ${token}` } : {} });
  if (!res.ok) throw new ApiError(res.status, (await res.json().catch(() => null))?.error ?? 'Export failed');
  const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? 'export.xlsx';
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

// ------------------------------------------------------------ live updates

export type ConnectionState = 'connected' | 'disconnected' | 'connecting';
const connListeners = new Set<(s: ConnectionState) => void>();
let connState: ConnectionState = 'connecting';
const setConn = (s: ConnectionState) => {
  connState = s;
  connListeners.forEach((l) => l(s));
};
export function onConnectionChange(fn: (s: ConnectionState) => void) {
  connListeners.add(fn);
  fn(connState);
  return () => {
    connListeners.delete(fn);
  };
}

function connectSocket() {
  socket?.disconnect();
  socket = null;
  if (!token || !baseUrl) return;
  setConn('connecting');
  socket = io(baseUrl, { auth: { token, computer: computerName }, transports: ['websocket'], reconnectionDelayMax: 5000 });
  socket.on('connect', () => {
    setConn('connected');
    // Anything may have changed while we were offline.
    queryClient.invalidateQueries();
  });
  socket.on('disconnect', () => setConn('disconnected'));
  socket.on('connect_error', () => setConn('disconnected'));
  socket.on('changed', (e: { entity: string; id?: number }) => {
    // The status bar and reminders summarise everything, so they refresh on any change.
    queryClient.invalidateQueries({ queryKey: ['status'] });
    if (e.entity === 'presence') return;
    if (e.entity === 'notifications') {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      queryClient.invalidateQueries({ queryKey: ['reminders'] });
    } else if (e.entity === 'student') {
      queryClient.invalidateQueries({ queryKey: ['students'] });
      queryClient.invalidateQueries({ queryKey: ['reports'] });
      queryClient.invalidateQueries({ queryKey: ['reminders'] });
      queryClient.invalidateQueries({ queryKey: ['receipts'] });
      queryClient.invalidateQueries({ queryKey: ['statement'] });
      if (e.id) queryClient.invalidateQueries({ queryKey: ['student', e.id] });
      else queryClient.invalidateQueries({ queryKey: ['student'] });
    } else {
      queryClient.invalidateQueries({ queryKey: [e.entity === 'course' ? 'courses' : e.entity === 'user' ? 'users' : 'settings'] });
    }
  });
  // A message typed on another computer pops up immediately.
  socket.on('chat-message', (m: { fromUserId: number | null; toUserId: number | null; from: string | null; fromComputer: string | null; body: string }) => {
    const me = currentUser();
    if (!me || m.fromUserId === me.id) return;
    if (m.toUserId && m.toUserId !== me.id) return;
    messageListeners.forEach((l) => l(m));
  });
}

// ------------------------------------------------------------ incoming messages & this computer's name

type IncomingMessage = { from: string | null; fromComputer: string | null; body: string; toUserId: number | null };
const messageListeners = new Set<(m: IncomingMessage) => void>();
export function onIncomingMessage(fn: (m: IncomingMessage) => void) {
  messageListeners.add(fn);
  return () => {
    messageListeners.delete(fn);
  };
}

/** Windows computer name, so others can see where a message came from or who is online. */
let computerName: string | null = null;
export async function loadComputerName() {
  try {
    computerName = (await bridge?.info())?.hostname ?? null;
  } catch {
    computerName = null;
  }
}

export function startLiveUpdates() {
  connectSocket();
}
