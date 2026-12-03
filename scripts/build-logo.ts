/**
 * Writes the APULE logo files from src/shared/logo.ts:
 *   src/ui/public/logo/*.svg   standalone SVGs (full logo and mark, in white, blue and on a blue tile)
 *   build/icon.png             256 x 256 app / installer icon
 *   src/ui/public/icon.png     32 x 32 tray icon
 *   src/ui/public/favicon.png  64 x 64 window/favicon
 * PNGs are rendered with Electron so they match the SVGs exactly.
 *   node scripts/build-logo.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { BRAND_BLUE, logoSvg, markSvg, SERVER_NAVY } from '../src/shared/logo.ts';

const root = resolve(import.meta.dirname, '..');
const out = join(root, 'src/ui/public/logo');
mkdirSync(out, { recursive: true });

const files: Record<string, string> = {
  'apule-logo.svg': logoSvg({ bg: BRAND_BLUE }), // like the original artwork: white on a blue square
  'apule-logo-white.svg': logoSvg({ fg: '#FFFFFF', cut: BRAND_BLUE }), // transparent, for blue backgrounds
  'apule-logo-blue.svg': logoSvg({ fg: BRAND_BLUE, cut: '#FFFFFF' }), // transparent, for white paper
  'apule-mark.svg': markSvg({ bg: BRAND_BLUE, radius: 96 }), // app icon tile (Workstation)
  'apule-mark-server.svg': markSvg({ bg: SERVER_NAVY, radius: 96 }), // app icon tile (Server)
  'apule-mark-white.svg': markSvg({ fg: '#FFFFFF', cut: BRAND_BLUE }),
  'apule-mark-blue.svg': markSvg({ fg: BRAND_BLUE, cut: '#FFFFFF' }),
};
for (const [name, svg] of Object.entries(files)) writeFileSync(join(out, name), svg);
console.log('wrote', Object.keys(files).length, 'SVG files to', out);

// ---- PNG icons, rendered by Electron
const require = createRequire(join(root, 'package.json'));
const { _electron } = require('playwright-core');
// Server app = navy, Workstation (client) app = brand blue, so the two are easy to tell apart.
const tile = (bg: string, radius = 96) => markSvg({ bg, radius });
const pngs: { file: string; size: number; svg: string }[] = [
  { file: join(root, 'build/icon-server.png'), size: 256, svg: tile(SERVER_NAVY) },
  { file: join(root, 'build/icon-client.png'), size: 256, svg: tile(BRAND_BLUE) },
  { file: join(root, 'build/icon.png'), size: 256, svg: tile(BRAND_BLUE) },
  { file: join(root, 'src/ui/public/favicon-server.png'), size: 64, svg: tile(SERVER_NAVY) },
  { file: join(root, 'src/ui/public/favicon-client.png'), size: 64, svg: tile(BRAND_BLUE) },
  { file: join(root, 'src/ui/public/favicon.png'), size: 64, svg: tile(BRAND_BLUE) },
  { file: join(root, 'src/ui/public/icon.png'), size: 32, svg: tile(SERVER_NAVY, 112) }, // tray icon (Server only)
];
const app = await _electron.launch({ executablePath: join(root, 'node_modules/electron/dist/electron.exe'), args: ['-e', ''] });
for (const p of pngs) {
  const html = join(tmpdir(), `apule-icon-${p.size}.html`);
  writeFileSync(html, `<html><body style="margin:0;background:transparent"><div style="width:${p.size}px;height:${p.size}px">${p.svg}</div></body></html>`);
  const b64: string = await app.evaluate(
    async ({ BrowserWindow }: any, a: { html: string; size: number }) => {
      const w = new BrowserWindow({ width: a.size, height: a.size, show: false, transparent: true, frame: false, useContentSize: true });
      w.webContents.setZoomFactor(1);
      await w.loadFile(a.html);
      const img = await w.webContents.capturePage({ x: 0, y: 0, width: a.size, height: a.size });
      w.destroy();
      return img.resize({ width: a.size, height: a.size, quality: 'best' }).toPNG().toString('base64');
    },
    { html, size: p.size },
  );
  writeFileSync(p.file, Buffer.from(b64, 'base64'));
  console.log('rendered', p.file);
}
await app.close();
