import {defineConfig} from 'vite'
import {cloudflare} from '@cloudflare/vite-plugin'
import {fileURLToPath} from 'node:url'

export default defineConfig({
  publicDir:fileURLToPath(new URL('../../site/',import.meta.url)),
  plugins:[cloudflare()],
  build:{rollupOptions:{input:'./entry.js'}}
})
