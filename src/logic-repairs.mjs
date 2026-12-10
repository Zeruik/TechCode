import {createHash,randomUUID} from 'node:crypto'
import {lstatSync} from 'node:fs'
import {read,put} from './store.mjs'
import {inside} from './paths.mjs'
import {sensitive} from './extensions.mjs'
import {points,validResult} from './logic-points.mjs'
import {compileLogic,forbidden} from './logic-compile.mjs'
import {activateLogic,evaluateLogic} from './logic-runtime.mjs'
import {propose,invalid} from './logic-local.mjs'

const storage='无法安全保存补丁，未更改当前状态。'
const damaged='无法校验本机补丁，已恢复官方逻辑。'
const stale='请重新预览并确认。'
const badSample='请只填写简短的示例，不要包含密钥或私有路径。'
const reproduced='原版已通过所有样例，请补充一个能复现问题的例子。'
const failed='测试未通过，未应用补丁。'
const busy='请稍候…'
const sha=s=>createHash('sha256').update(s).digest('hex')
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const original=id=>points[id].base.toString().replace(/^function\s+\w+/, 'function '+id)
const policy=sha(JSON.stringify(['logic-v1',points,Object.keys(points).map(original)]))

function synthetic(s,max){
  if(typeof s!=='string'||s.length>max||sensitive(s)||
     /[\u0000-\u0008\u000b-\u001f\u200b-\u200f\u2028-\u202e\u2060-\u206f]|[a-z]:[/\\]|\\\\|\/(?:home|users|etc|root|var)\/|[\w.+-]+@[\w.-]+\.[a-z]{2,}/i.test(s))throw Error(badSample)
}
function examples(id,samples){
  if(typeof id!=='string'||!Object.hasOwn(points,id)||!Array.isArray(samples)||!samples.length||samples.length>4)throw Error(badSample)
  const p=points[id]
  let changed=false
  for(const row of samples){
    if(!Array.isArray(row)||row.length!==p.args.length+1)throw Error(badSample)
    const args=row.slice(0,-1),want=row.at(-1)
    for(const arg of args)synthetic(arg,160)
    if(id==='table'&&!['csv','tsv'].includes(args[1])||!validResult(id,args,want))throw Error(badSample)
    if(p.base(...args)!==want)changed=true
  }
  if(!changed)throw Error(reproduced)
  const extra=samples.some(x=>same(x,p.demo))?
    (p.kind==='match'?[['ｂｅｔａ.TXT','Beta',true],['List','ＬＩＳＴ',true]]:
      id==='table'?[['项目;金额;时间','csv',';']]:[['LANGUAGE-TS','typescript']]):[]
  return [...samples,...p.tests,...extra]
}
export function validateLogic(id,body,samples){
  const tests=examples(id,samples)
  if(typeof body!=='string'||sensitive(body))throw Error(forbidden)
  const {code,tree}=compileLogic(id,body)
  const checks=tests.map((row,i)=>{
    const args=row.slice(0,-1),expected=row.at(-1)
    const before=points[id].base(...args)
    let after=null
    try{after=evaluateLogic(id,tree,args)}catch{}
    return {args,expected,before,after,user:i<samples.length}
  })
  return {tree,review:{id,code,original:original(id),checks,passed:checks.every(t=>t.after===t.expected)}}
}

// This is deliberately separate from the agent router. Drafts are memory-only,
// and only the object tested here can be approved by the focused main window.
export class LogicRepairs {
  constructor({dir,version,protect,disabled=false,generate=propose}){
    Object.assign(this,{dir,version,protect,disabled,generate,active:new Map(),revision:0,notice:''})
  }
  get file(){
    const file=inside(this.dir,'logic-repairs.json',true)
    const stat=lstatSync(file,{throwIfNoEntry:false})
    if(stat&&(!stat.isFile()||stat.size>160000))throw Error(storage)
    return file
  }
  get busy(){return !!(this.job||this.writing)}
  async encryption(){
    if(!await this.protect.isAsyncEncryptionAvailable()||
      process.platform==='linux'&&!/^(gnome_libsecret|kwallet[56]?|gnome_keyring)$/.test(this.protect.getSelectedStorageBackend?.()||''))throw Error(storage)
  }
  state(){
    const rows=Array.from(this.active,([id,v])=>({id,tree:v.tree}))
    return {rows,revision:this.revision,notice:this.notice,disabled:this.disabled}
  }
  publish(rows){
    this.active=rows
    this.revision++
    activateLogic(this.state().rows)
  }
  async restore(){
    if(this.disabled){this.notice='安全模式已停用本机代码补丁。';return}
    try{
      const blob=read(this.file,null)
      if(!blob)return
      if(blob.expired===true){this.notice='旧版修复已停用。';return}
      if(blob.version!==this.version||blob.policy!==policy){
        this.notice='旧版修复已停用。'
        put(this.file,{expired:true})
        return
      }
      if(typeof blob.cipher!=='string'||!/^[a-zA-Z0-9+/]+=*$/.test(blob.cipher))throw Error(damaged)
      await this.encryption()
      const {result}=await this.protect.decryptStringAsync(Buffer.from(blob.cipher,'base64'))
      const {version,hash,patches}=JSON.parse(result)
      if(version!==this.version||hash!==policy||!Array.isArray(patches)||patches.length>Object.keys(points).length)throw Error(damaged)
      const rows=new Map()
      for(const {id,body,samples} of patches){
        const v=validateLogic(id,body,samples)
        if(!v.review.passed||rows.has(id))throw Error(damaged)
        rows.set(id,{id,body,samples,...v})
      }
      this.publish(rows)
    }catch{this.notice=damaged}
  }
  async save(rows){
    if(this.writing||this.disabled)throw Error(busy)
    this.writing=true
    try{
      let blob=null
      if(rows.size){
        await this.encryption()
        const patches=Array.from(rows.values(),({id,body,samples})=>({id,body,samples}))
        const sealed=await this.protect.encryptStringAsync(JSON.stringify({version:this.version,hash:policy,patches}))
        blob={version:this.version,policy,cipher:sealed.toString('base64')}
      }
      put(this.file,blob)
      this.publish(rows)
      this.notice=''
    }catch{throw Error(storage)}
    finally{this.writing=false}
  }
  cancel(){
    this.job?.abort()
    this.job=null
    this.pending=null
  }
  inspect(id){return this.active.get(id)?.review}
  async preview({id,model,description='',samples},generate=this.generate){
    if(this.disabled||this.writing||this.active.has(id))throw Error(stale)
    this.cancel()
    const tests=examples(id,samples)
    synthetic(description,320)
    const spec=points[id]
    const cases=tests.map(t=>{
      const args=t.slice(0,-1)
      return {input:args,expected:t.at(-1),actual:spec.base(...args)}
    })
    const broken=cases.filter(c=>c.actual!==c.expected)
    const hint=spec.kind==='match'?'For different character widths use .normalize("NFKC") before .toLowerCase() on both arguments. Return a boolean.':
      id==='table'?'Write the CSV branch only. Return "," when text includes a comma. Otherwise detect these delimiters with text.includes and return the matching delimiter: '+broken.map(c=>JSON.stringify(c.expected)).join(', ')+'. Default to a comma.':
      'Use a ternary. '+broken.map(c=>'When label.toLowerCase() equals '+JSON.stringify(c.input[0].toLowerCase())+' return '+JSON.stringify(c.expected)).join('. ')+'. Otherwise return label.toLowerCase().'
    const problem={arguments:spec.args,original:original(id),
      preserve:tests.filter((_,i)=>cases[i].actual===cases[i].expected),
      failures:broken,hint,issue:description}
    if(id==='table'){
      problem.original='function table(text) { return "," }'
      problem.arguments=['text']
      problem.preserve=problem.preserve.filter(x=>x[1]==='csv').map(([text,,want])=>[text,want])
      problem.failures=broken.map(c=>[c.input[0],c.expected])
    }
    const job=this.job=new AbortController()
    const signal=AbortSignal.any([job.signal,AbortSignal.timeout(150000)])
    try{
      for(let i=0;i<2;i++){
        let draft
        try{draft=await generate(model,problem,signal)}
        catch(e){
          if(i===1||e?.message!==invalid)throw e
          problem.retry='Use single quotes for every JS string literal. Return valid JSON.'
          continue
        }
        const body=id==='table'?'  if (ext === "tsv") return "\\t";\n'+draft:draft
        signal.throwIfAborted()
        let review
        try{({review}=validateLogic(id,body,samples))}
        catch{
          if(i===1)throw Error(forbidden)
          problem.retry='Unsupported syntax. Use only the operations listed and provide a return expression alone.'
          continue
        }
        if(!review.passed){
          if(i===1)return review
          problem.retry={failed:review.checks.filter(c=>c.after!==c.expected).slice(0,4),previous:body}
          continue
        }
        const nonce=randomUUID()
        this.pending={nonce,expires:performance.now()+600000,id,body,samples:structuredClone(samples),revision:this.revision}
        return {...review,nonce}
      }
    }catch(e){
      if(signal.aborted)throw Error(job.signal.aborted?'已取消':'本机模型超时，请重试。')
      throw e
    }finally{if(this.job===job)this.job=null}
  }
  async apply(a){
    const v=this.pending
    this.pending=null
    if(this.busy||!v||a?.nonce!==v.nonce||a.confirmed!==true||Object.keys(a).length!==2||
       v.expires<performance.now()||v.revision!==this.revision||this.active.has(v.id))throw Error(stale)
    const {id,body,samples}=v
    const verified=validateLogic(id,body,samples)
    if(!verified.review.passed)throw Error(failed)
    await this.save(new Map(this.active).set(id,{id,body,samples,...verified}))
  }
  async rollback({id}){
    if(!this.active.has(id)||this.writing)throw Error(stale)
    this.cancel()
    const next=new Map(this.active)
    next.delete(id)
    await this.save(next)
  }
}
