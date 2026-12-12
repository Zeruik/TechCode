import {defineConfig} from 'cf/config'

// Static mirror. Never attach a device identity or account database here.
export default defineConfig({
  worker:{
    name:'techcode-website',
    compatibilityDate:'2026-12-01',
    workersDev:true,
    assets:{notFoundHandling:'404-page'}
  }
})
