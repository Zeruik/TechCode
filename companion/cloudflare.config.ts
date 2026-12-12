import {bindings,defineConfig,exports} from 'cf/config'
import * as entrypoint from '../build/companion/worker.mjs' with {type:'cf-worker'}

const id=process.env.TECHCODE_HOST_PUBLIC_ID||''
if(!/^[0-9a-f]{64}$/.test(id))throw Error('Set TECHCODE_HOST_PUBLIC_ID to the desktop public identity.')
export default defineConfig({
  worker:{
    name:'techcode-link-'+id.slice(0,12),
    compatibilityDate:'2026-05-01',
    entrypoint,
    exports:{Link:exports.durableObject({storage:'sqlite'})},
    env:{HOST_PUBLIC_ID:bindings.text(id)},
    workersDev:true
  }
})
