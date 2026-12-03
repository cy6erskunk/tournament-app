import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import path from 'path'

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      // server-only throws outside Next's react-server build; tests import
      // server modules directly
      'server-only': path.resolve(__dirname, './node_modules/server-only/empty.js'),
    },
  },
})
