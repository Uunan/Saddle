import { defineConfig } from 'vitest/config';

export default defineConfig({
  define: {
    __SADDLE_TEST__: 'true',
  },
  test: {
    environment: 'jsdom',
    include: ['test/unit/**/*.test.ts'],
  },
});
