// Bundles the Electron main processes and preload script into dist/main/*.cjs.
// npm packages stay external (electron-builder ships node_modules); our TypeScript is bundled.
import { build, context } from 'esbuild';

const watch = process.argv.includes('--watch');
const options = {
  entryPoints: { primary: 'src/main/primary.ts', client: 'src/main/client.ts', preload: 'src/main/preload.ts' },
  outdir: 'dist/main',
  outExtension: { '.js': '.cjs' },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node24',
  packages: 'external',
  sourcemap: true,
  logLevel: 'info',
};

if (watch) await (await context(options)).watch();
else await build(options);
