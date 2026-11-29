import { defineConfig } from 'vite'

// The frontend is a plain Vite app. Tauri is just one possible host:
// `vite dev` alone runs the editor in a normal browser (used by the
// verification harness), which is what keeps us portable to a
// Chromium-based host later.
export default defineConfig({
  clearScreen: false,
  server: {
    // Bind IPv4 explicitly. On this machine `localhost` resolves to ::1
    // first, so a default Vite listen is invisible to 127.0.0.1 checks.
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
  // Keep the Tauri API out of the prebundled editor deps. It is loaded only
  // by the dynamic import in src/bridge/index.ts when the Tauri runtime exists.
  optimizeDeps: {
    exclude: ['@tauri-apps/api'],
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('@tauri-apps') || id.includes('/bridge/tauriBridge')) {
            return 'host-tauri'
          }
        },
      },
    },
  },
})
