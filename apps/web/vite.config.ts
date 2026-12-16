import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: 'dist',
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('/node_modules/')) return
          if (/\/(react|react-dom|scheduler)\//.test(id)) return 'react'
          if (/\/(luxon|zod|papaparse)\//.test(id)) return 'parsing'
          if (/\/antd\//.test(id)) return 'antd'
          return 'components'
        },
      },
    },
  },
})
