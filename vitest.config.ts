import { defineConfig } from 'vitest/config';

// Separate from vite.config.ts (whose root is the UI folder) so tests are found from the project root.
export default defineConfig({
  test: { include: ['tests/**/*.test.ts'] },
});
