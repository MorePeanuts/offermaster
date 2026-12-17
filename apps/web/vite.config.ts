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
          // Keep locale hooks with their components. Only split translation dictionaries.
          if (/\/antd\/es\/.*locale\/\w{2}_\w{2}\.js$/.test(id)) return 'locale'
          if (/\/antd\/es\/(timeline|steps|calendar)\//.test(id)) return 'views'
          if (/\/antd\//.test(id)) return 'antd'
          if (/\/@rc-component\/(picker|table)\//.test(id)) return 'data-controls'
          return 'components'
        },
      },
    },
  },
})
