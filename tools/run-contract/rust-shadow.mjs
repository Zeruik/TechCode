// Offline experiment only. The .rt contract and its obligations are checked
// exclusively by Rattle. rustc measures just the common executable expression.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdtempSync,readFileSync,rmdirSync,unlinkSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {basename,isAbsolute,join} from 'node:path'
import {phases,actions,reasons,reject} from './cases.mjs'

const hash=b=>createHash('sha256').update(b).digest('hex')
const index=names=>new Map(names.map((name,i)=>[name,i]))
const phaseIndex=index(phases),actionIndex=index(actions),reasonIndex=index(reasons)

export function rustShadow(rustc){
  assert(isAbsolute(rustc)&&/^rustc(?:\.exe)?$/i.test(basename(rustc)),'Specify an absolute path to rustc')
  const source=readFileSync(new URL('./src/lib.rt',import.meta.url),'utf8').replaceAll('\r\n','\n')
  const signature='fn decide(phase: u8, action: u8, reason: u8) -> u8'
  assert(source.includes('#[total]\npub '+signature+'\n    ensures {'))
  const offset=source.indexOf('\n{\n')
  const body=source.slice(offset+1).trim()
  assert(offset>0&&body.endsWith('}'))
  // The shared expression only compares integer tags. Fail if the subset grows.
  assert.equal(body.replace(/\b(?:if|else|phase|action|reason)\b|\s+|\d+|==|>|&&|[{}]/g,''),'')
  const code='#[no_mangle]\npub extern "C" '+signature+' '+body+'\n'
  const folder=mkdtempSync(join(tmpdir(),'techcode-shadow-'))
  const file=join(folder,'decision.wasm')
  try{
    const version=execFileSync(rustc,['--version'],{encoding:'utf8',timeout:10000}).trim()
    execFileSync(rustc,['-','--edition=2021','--target=wasm32-unknown-unknown',
      '--crate-type=cdylib','--crate-name=decision','-C','opt-level=2','-C','panic=abort',
      '-C','codegen-units=1','-C','strip=symbols','-o',file],{input:code,cwd:folder,timeout:30000})
    const bytes=readFileSync(file)
    const module=new WebAssembly.Module(bytes)
    assert.deepEqual(WebAssembly.Module.imports(module),[])
    const {decide}=new WebAssembly.Instance(module).exports
    const lookup=(phase,action,reason)=>phases[decide(phaseIndex.get(phase)??reject,
      actionIndex.get(action)??reject,reasonIndex.get(reason)??reject)]
    return {lookup,decide,metadata:{version,source:hash(source),rust:hash(code),wasm:hash(bytes),size:bytes.length,imports:0,rattleProof:'not run'}}
  }finally{
    if(existsSync(file))unlinkSync(file)
    rmdirSync(folder)
  }
}
