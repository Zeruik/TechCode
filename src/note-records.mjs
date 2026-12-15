// The transcript, preferences and these local revocations can be restored
// independently. A stale copy of the first two must not undo a revocation.
// No excerpts, filenames, user identity or project paths belong in a record.
import fs from 'node:fs'
import {createHash} from 'node:crypto'
import {inside} from './paths.mjs'

const opaque=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const invalid='摘要清除记录异常，请检查本地记录。'
const digest=(source,row)=>createHash('sha256').update(JSON.stringify([1,source,row])).digest('hex')

function merged(previous,row){
  if(!row||typeof row!=='object'||Array.isArray(row))throw Error(invalid)
  const next={...previous}
  for(const [id,scope] of Object.entries(row)){
    if(!opaque.test(id)||!['all','shared'].includes(scope))throw Error(invalid)
    if(next[id]!=='all')next[id]=scope
  }
  return next
}

export class NoteRecords{
  constructor(dir,put){
    this.dir=inside(dir,'note-privacy',true)
    this.put=put
  }
  setPaused(pause){
    if(!fs.existsSync(this.dir)&&!pause)return
    fs.mkdirSync(this.dir,{recursive:true,mode:0o700})
    const file=inside(this.dir,'paused',true)
    if(pause){
      if(!fs.existsSync(file))this.put(file,{v:1})
    }else if(fs.existsSync(file))fs.unlinkSync(file)
  }
  save(source,row,old){
    if(!opaque.test(source))throw Error(invalid)
    const next=merged(old,row)
    if(!old||digest(source,next)!==digest(source,old)){
      fs.mkdirSync(this.dir,{recursive:true,mode:0o700})
      const file=inside(this.dir,source+'.json',true)
      this.put(file,{v:1,source,blocks:next,checksum:digest(source,next)})
    }
    return next
  }
  restore(prefs,unavailable){
    const prior={}
    if(fs.existsSync(this.dir))for(const file of fs.readdirSync(this.dir)){
      if(file==='paused'){prefs.autoNotes=false;continue}
      if(!file.endsWith('.json'))continue
      const id=file.slice(0,-5)
      if(!opaque.test(id))continue
      try{
        const d=JSON.parse(fs.readFileSync(inside(this.dir,file),'utf8'))
        if(d.v!==1||d.source!==id||d.checksum!==digest(id,d.blocks))throw Error(invalid)
        prior[id]=merged({},d.blocks)
      }catch{
        // Never treat an unreadable decision as consent. Keep unrelated chats usable.
        unavailable.add(id)
      }
    }
    if(prefs.autoNotes===false)this.setPaused(true)
    for(const [id,row] of Object.entries(prefs.noteBlocks||{})){
      if(!opaque.test(id)||unavailable.has(id))continue
      try{prior[id]=this.save(id,row,prior[id])}catch{unavailable.add(id)}
    }
    if(Object.keys(prior).length)prefs.noteBlocks={...prefs.noteBlocks,...prior}
  }
}
