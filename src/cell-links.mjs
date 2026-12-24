import fs from 'node:fs'
import path from 'node:path'
import {checkSecrets} from './attachments.mjs'
import {inside} from './paths.mjs'
import {sha,ensure} from './office-parts.mjs'
import {cellInputs,inspectOffice,layoutPage} from './office-intent.mjs'

const changed='数据来源已改变，请重新核对表格和演示稿。'
const unsupported='请使用普通文字或数字，公式和旧缓存不能直接填入。'
const tooMany='本对话的表格关联已满，请先解除不再需要的关联。'
const token=data=>sha(JSON.stringify(data))
const checkVersion=(row,links)=>token([row,links.map(token)])
const matches=(link,key)=>link.key===key
const id=name=>sha(path.normalize(name))
const location=(ctx)=>inside(path.dirname(ctx.file),path.basename(ctx.file,'.json')+'-cells.json',true)

// Explicit per-thread bindings. Never guess a dependency by comparing
// visible strings in unrelated slides. Do not store the cell's plaintext.
function index(ctx){
  const file=location(ctx)
  const st=fs.lstatSync(file,{throwIfNoEntry:false})
  if(!st)return []
  ensure(st.isFile()&&st.nlink===1&&st.size<=163840,changed)
  const d=JSON.parse(fs.readFileSync(file,'utf8'))
  ensure(d.v===1&&typeof d.scope==='string'&&Array.isArray(d.rows)&&d.rows.length<=96&&
    d.checksum===token([d.scope,d.rows]),changed)
  return d.scope===ctx.scope?d.rows:[]
}

function summary(row){
  return {page:row.page,key:row.key,cell:row.ref.cell,book:row.ref.book,
    version:token(row),source:row.ref.source.slice(0,10)}
}

function address(v){
  ensure(typeof v==='string'&&/^[A-Z]{1,3}[1-9][0-9]{0,6}$/.test(v),'请输入单元格地址，例如 B2。')
  return v
}
function reading(book,file,cell,target){
  ensure(target&&typeof target.sheet==='string',changed)
  const {kind,text,style,sheet}=target
  ensure(text!==null,unsupported)
  checkSecrets(text)
  return {text,ref:{book,cell,kind,style,sheet:sha(sheet),source:file.source,identity:file.identity,value:sha(text)}}
}

export class CellLinks{
  constructor({regular,available,busy,atomic}){
    Object.assign(this,{regular,available,busy,atomic})
  }
  load(ctx,book){
    ensure(!ctx.remote&&typeof book==='string'&&/\.xlsx$/i.test(book),changed)
    this.available(ctx.root,book)
    ensure(!this.busy(ctx,{name:book,output:book}),'表格正在编辑，请保存并关闭后再核对。')
    return this.regular(ctx.root,book)
  }
  read(ctx,book,cell){
    address(cell)
    const file=this.load(ctx,book)
    const data=cellInputs(file.raw,new Set([cell])).get(cell)
    return reading(book,file,cell,data)
  }
  validate(ctx,ref,text){
    ensure(!ctx.remote&&typeof text==='string',changed)
    const current=this.read(ctx,ref.book,ref.cell)
    ensure(current.text===text&&token(current.ref)===token(ref),changed)
    return current.ref
  }
  assertCurrent(ctx,ref){
    if(!ref)return
    const file=this.load(ctx,ref.book)
    ensure(file.identity===ref.identity&&file.source===ref.source,changed)
  }
  save(ctx,rows){
    ensure(rows.length<=96,tooMany)
    this.atomic(location(ctx),{v:1,scope:ctx.scope,rows,checksum:token([ctx.scope,rows])})
  }
  // Never consult other workbooks while simply viewing an Office file.
  check(ctx,rows,deck){
    const {source}=deck
    const books=new Map()
    for(const r of rows){
      if(source!==r.source)continue
      if(!books.has(r.ref.book))books.set(r.ref.book,new Set())
      books.get(r.ref.book).add(address(r.ref.cell))
    }
    ensure(books.size<=4,'一次最多核对四份工作簿。')
    for(const [book,cells] of books){
      try{
        const file=this.load(ctx,book)
        books.set(book,{source:file.source,identity:file.identity,data:cellInputs(file.raw,cells)})
      }catch{books.set(book,null)}
    }
    // Decode the presentation at most once per explicit check. Recover the
    // old value from the exact bound object, never from the matching text
    // of another object or an unverified workbook's formula cache.
    const pages=new Map()
    let doc
    const original=({page,key})=>{
      if(!pages.has(page)){
        doc??=inspectOffice(deck.raw,'pptx',page)
        const items=doc.view.page===page?doc.items:layoutPage(doc,page).items
        pages.set(page,new Map(items.filter(v=>v.edit==='replace').map(v=>[v.key,v.text])))
      }
      return pages.get(page).get(key)
    }
    return rows.map(r=>{
      const {book,cell,kind,style,value,sheet}=r.ref
      const table=books.get(book),item=table?.data.get(cell)
      const state=source!==r.source?'slideChanged':!item||typeof item.sheet!=='string'||sha(item.sheet)!==sheet?'unknown':
        item.kind==='formula'?'formula':item.text===null||item.kind!==kind?'unknown':
        sha(item.text)!==value?'data':item.style!==style&&item.previousStyle!==style?'style':
        table.source!==r.ref.source?'other':'same'
      const row={...summary(r),state,current:state==='slideChanged'?undefined:table?.source?.slice(0,10)}
      if(state==='data'){
        try{
          const {ref,text}=reading(book,table,cell,item)
          const before=original(r)
          ensure(typeof before==='string'&&sha(before)===value,changed)
          checkSecrets(before)
          const version=checkVersion({...r,ref},rows)
          row.delta={before,after:text,version}
        }catch{row.state='unknown'}
      }
      return row
    })
  }
  local(ctx,r,a){
    ensure(!ctx.remote&&typeof a.name==='string'&&/\.pptx$/i.test(a.name),changed)
    if(a.action==='cellList'&&!fs.existsSync(location(ctx)))return {rows:[]}
    const deck=this.regular(ctx.root,a.name)
    ensure(deck.identity===a.identity&&deck.source===a.source,changed)
    const target=id(a.name)
    const rows=index(ctx),own=rows.filter(row=>row.target===target)
    if(a.action==='cellList')return {rows:own.map(summary)}
    if(a.action==='checkCells')return {rows:this.check(ctx,own,deck)}
    ensure(!r||['verified','cancelled','stale'].includes(r.state),'请先处理当前预览。')
    if(a.action==='unlinkCell'){
      const row=own.find(row=>token(row)===a.version)
      ensure(row,changed)
      this.save(ctx,rows.filter(item=>item!==row))
      return {removed:true}
    }
    const item=inspectOffice(deck.raw,'pptx',a.page).items.find(row=>row.key===a.key)
    ensure(item?.edit==='replace',changed)
    const data=this.read(ctx,a.book,a.cell)
    const next={target,source:deck.source,page:a.page,key:a.key,ref:data.ref}
    const version=checkVersion(next,own)
    if(a.action==='cellValue'){
      if(a.checked!==undefined)ensure(a.checked===version,changed)
      return {ref:data.ref,text:data.text,version,match:data.text===item.text}
    }
    ensure(a.action==='bindCell'&&item.text===data.text&&a.version===version,changed)
    const result=[...rows.filter(row=>row.target!==target||!matches(row,a.key)),next]
    this.limit(result.filter(row=>row.target===target))
    this.save(ctx,result)
    return {added:true}
  }
  limit(links){
    ensure(links.length<=24&&new Set(links.map(row=>row.ref.book)).size<=4,tooMany)
  }
  // A reviewed copy inherits only verified links that still refer to
  // unchanged objects. Manual replacement detaches that one text box.
  prepare(ctx,r,verified){
    if(!/\.pptx$/i.test(r.name)||!r.draft)return
    const rows=index(ctx)
    const from=id(r.name),target=id(r.output)
    const copied=rows.filter(row=>row.target===from&&row.source===r.source&&!matches(row,r.key))
      .map(row=>({...row,target,source:verified.sha256}))
    if(r.draft.binding)copied.push({target,source:verified.sha256,page:r.page,key:r.key,ref:r.draft.binding})
    if(!copied.length)return
    this.limit(copied)
    const result=[...rows.filter(row=>row.target!==target),...copied]
    ensure(result.length<=96&&Buffer.byteLength(JSON.stringify(result))<158000,tooMany)
    return result
  }
}
