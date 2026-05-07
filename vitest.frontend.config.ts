import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: [
      'apps/web-company/app/**/*.test.ts',
      'apps/web-student/app/**/*.test.ts',
    ],
    reporters: 'default',
    restoreMocks: true,
  },
});
