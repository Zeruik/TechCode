import fs from 'node:fs'
import path from 'node:path'
import {presentedTurn} from './run-projection.mjs'

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/
const unavailable='无法读取这份历史，原记录未改动。'
function check(p,file=false){
  const st=fs.lstatSync(p)
  if(st.isSymbolicLink()||(file?!st.isFile()||st.nlink!==1:!st.isDirectory()))throw Error(unavailable)
  return p
}

// Never construct Store here. Its normal startup may recover and save interrupted turns.
export function openHistory(data){
  const folder=()=>{
    const base=check(data)
    const marker=check(path.join(base,'.techcode-data'),true)
    if(fs.readFileSync(marker,'utf8').trim()!=='TechCode')throw Error(unavailable)
    return check(path.join(base,'chats'))
  }
  function load(id){
    if(typeof id!=='string'||!uuid.test(id))throw Error(unavailable)
    const dir=check(path.join(folder(),id))
    const c=JSON.parse(fs.readFileSync(check(path.join(dir,'chat.json'),true),'utf8'))
    if(c?.id!==id||typeof c.project!=='string'||!Array.isArray(c.turns)||
      !c.turns.every(t=>t&&typeof t.id==='string'&&Array.isArray(t.items??[])&&
        (t.items??[]).every(i=>i&&typeof i==='object'&&!Array.isArray(i))))throw Error(unavailable)
    return c
  }
  return (op,args)=>{
    if(op==='historyList'){
      const rows=[]
      let skipped=0
      for(const id of fs.readdirSync(folder())){
        if(!uuid.test(id))continue
        try{
          const c=load(id)
          rows.push({id,title:typeof c.title==='string'?c.title:'',archived:!!c.archived,
            updated:Number.isFinite(c.updated)?c.updated:0})
        }catch{skipped++}
      }
      let language='zh-CN'
      try{
        const prefs=check(path.join(data,'preferences.json'),true)
        const saved=JSON.parse(fs.readFileSync(prefs,'utf8')).language
        if(typeof saved==='string')language=saved
      }catch{} // Missing preferences must not prevent reading valid records.
      return {language,rows:rows.sort((a,b)=>b.updated-a.updated),skipped}
    }
    if(op==='historyRead'){
      const c=load(args?.id)
      return c.turns.map(presentedTurn).map(t=>{
        const out=pick(t,'id prompt model status execution runNeedsReview end requests companion')
        if(t.goal)out.goal={root:t.execution?.task,steps:{length:t.goal.steps?.length}}
        if(t.wordProgress)out.wordProgress={total:t.wordProgress.total}
        out.media={length:t.media?.length};out.files={length:t.files?.length}
        out.error=typeof t.error==='string'?t.error:undefined
        out.items=itemsForView(t.items??[])
        out.artifacts=Array.isArray(t.artifacts)?t.artifacts.map(f=>pick(f,'file sha256 bytes callId verified')):[]
        out.workers=Array.isArray(t.workers)?t.workers.map(w=>({...worker(w),past:Array.isArray(w?.past)?w.past.map(worker):[]})):[]
        return out
      })
    }
    throw Error('离线历史审阅仅允许查看本机历史。')
  }
}

function pick(row,keys){
  return Object.fromEntries(keys.split(' ').filter(k=>row&&Object.hasOwn(row,k)).map(k=>[k,row[k]]))
}
const worker=w=>pick(w,'round delegateId name start runAt end status')
function itemsForView(items){
  return items.map(i=>{
    if(i.kind==='text')return pick(i,'kind content')
    if(i.kind!=='tool')return {kind:i.kind}
    const row=pick(i,'kind id tool summary round done denied failed askedAt unconfirmed start end verifiedParagraphs verifiedSlides')
    if(i.video)row.video=pick(i.video,'frames sha256')
    if(i.office)row.office=pick(i.office,'sha256')
    return row
  })
}
