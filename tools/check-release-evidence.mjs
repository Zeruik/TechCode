import fs from 'node:fs'
import {pathToFileURL} from 'node:url'

export const releaseChecks=Object.freeze({
  unit:'suite',windows:'packaged-desktop',linux:'packaged-desktop',macIntel:'packaged-desktop',
  macArm:'packaged-desktop',uos:'vendor-desktop',kylin:'vendor-desktop',localTools:'live-model',
  update:'older-installed-app',privacy:'release-review',signatures:'signed-assets'
})
const versionRE=/^\d+\.\d+\.\d+$/
const commitRE=/^[a-f\d]{40}$/
const proofRE=/^(?:[a-f\d]{64}|run:[a-z\d][a-z\d-]{0,79})$/

// This is a release checklist gate, not a verifier of a run ID or signatures.
// The release owner still inspects the evidence and verifies official assets.
export function releaseBlockers(report,{version,commit}={}){
  if(!versionRE.test(version||'')||!commitRE.test(commit||''))return ['expected-version-or-commit']
  if(report?.version!==version||report?.commit!==commit)return ['candidate-mismatch']
  const failed=[]
  for(const [key,kind] of Object.entries(releaseChecks)){
    const check=report.checks?.[key]
    if(check?.kind!==kind||check?.status!=='pass'||check.commit!==commit||!proofRE.test(check.proof||''))failed.push(key)
  }
  return failed
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    const [file,version,commit]=process.argv.slice(2)
    if(!file||!version||!commit)throw Error()
    const blockers=releaseBlockers(JSON.parse(fs.readFileSync(file,'utf8')),{version,commit})
    if(blockers.length){console.error('Release evidence incomplete: '+blockers.join(', '));process.exitCode=1}
    else console.log('Release checklist complete. Independently verify the referenced evidence and asset signatures before publishing.')
  }catch{
    console.error('Usage: node tools/check-release-evidence.mjs <evidence.json> <version> <immutable-commit>')
    process.exitCode=2
  }
}
