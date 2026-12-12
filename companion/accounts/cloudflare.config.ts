import {defineConfig,exports} from 'cf/config'
import * as entrypoint from '../../build/accounts/worker.mjs' with {type:'cf-worker'}
// Bind credentials and Access application IDs in the Worker settings. Unset = locked.
export default defineConfig({
  worker:{
    name:'techcode-accounts',compatibilityDate:'2026-05-01',entrypoint,
    exports:{Directory:exports.durableObject({storage:'sqlite'})},
    workersDev:true
  }
})
