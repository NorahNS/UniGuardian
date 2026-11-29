import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import process from 'node:process'

export default defineConfig(({mode})=>{
  // Only non-secret port settings are requested; no environment is exposed through define().
  const env=loadEnv(mode,process.cwd(),['API_PORT','API_PROXY_TARGET'])
  const port=process.env.API_PORT||env.API_PORT||'4001'
  const target=process.env.API_PROXY_TARGET||env.API_PROXY_TARGET||('http://127.0.0.1:'+port)
  const proxy={'/api':{target,changeOrigin:false}}
  return {
  plugins: [react()],
  server: {
    host: '127.0.0.1', port: 5173, strictPort: true, proxy,
    fs: { deny: ['**/.env', '**/.env.*', '**/.git/**', '**/server/**', '**/.data/**', '**/src/academic/seed.js', '**/src/academic/service.js', '**/src/academic/validate.js', '**/src/academic/saraBaseline.js', '**/src/StudentData.js', '**/src/studentAssistant.js', '**/tests/**', '**/scripts/**'] },
  },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true, proxy },
  }
})
