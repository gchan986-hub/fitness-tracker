/// <reference types="vitest/config" />
import { defineConfig } from 'vite'

// Runs the cloud-sync tests against the local Firebase emulator:
//   npm run test:cloud   (starts the emulator, runs these tests, stops it)
export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify('test') },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.cloud.test.ts'],
    testTimeout: 30_000,
    hookTimeout: 30_000,
    fileParallelism: false,
    // Talk to the local emulator directly, never through an HTTP(S) proxy that may be configured.
    env: { no_grpc_proxy: '127.0.0.1,localhost', NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost' },
  },
})
