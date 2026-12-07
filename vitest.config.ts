import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    // One build of dist/ before any worker starts; a worker that rebuilt it
    // would race the others on the same files. See tests/support/built-cli.ts.
    globalSetup: ['./tests/support/built-cli.ts'],
  },
})
