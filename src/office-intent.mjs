import {ensure,unpack,xml,one,children,descendants,ns,positionOf,literal,relationship,sha,patchParts,escapeXml,verifyParts,repack} from './office-parts.mjs'

import {coord,formulaRefs as refs,plainNumber,trialValues} from './sheet-math.mjs'

const P=ns.slide,A=ns.drawing,W=ns.word,X=ns.sheet
const conflict='底稿、页面或对象已变化，请重新选择并核对。'
const generic='此对象的结构较复杂，当前只支持查看。'
const positive=(n)=>/^[1-9]\d{0,9}$/.test(n)&&Number(n)<=4294967295
const clean=(text,n=80)=>String(text??'').replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g,' ').slice(0,n)
const number=(v,min=0)=>{
  ensure(/^-?\d{1,10}$/.test(v)&&Number(v)>=min&&Number(v)<2147483648)
  return Number(v)
}
const by=(n,tag,uri)=>children(n,tag,uri)[0]
const all=(n,tag,uri)=>[...descendants(n,tag,uri)]
const absent=(n,list,uri)=>list.every(k=>!descendants(n,k,uri).next().value)
// Only an absent lock or an explicit false permits editing. Unknown values
// and a selection lock require inspection in the original application.
const unlocked=v=>v===undefined||v.trim()==='false'||v.trim()==='0'
const editable=(node,tag,property)=>all(node,tag,A).every(({attrs})=>
  unlocked(attrs.noSelect)&&unlocked(attrs[property]))
const pane=(type,total,page,items,props={})=>{
  ensure(Number.isSafeInteger(page)&&page>=1&&page<=total,conflict)
  return {type,total,page,items,...props}
}
function position(shape){
  const transform=one(one(shape,'spPr',P),'xfrm',A)
  const off=one(transform,'off',A),ext=one(transform,'ext',A)
  const rect={x:number(off.attrs.x,-2147483648),y:number(off.attrs.y,-2147483648),w:number(ext.attrs.cx,1),h:number(ext.attrs.cy,1)}
  return {transform,rect,off}
}
function slide(parts,page,thumbnail,onlyThumbnail,focusThumbnail){
  const ppt='ppt/presentation.xml'
  const view=xml(parts[ppt],'presentation',P)
  ensure(!by(view,'modifyVerifier',P),'此演示文稿受保护，不能修改。')
  const size=one(view,'sldSz',P).attrs
  const slides=children(one(view,'sldIdLst',P),'sldId',P)
  const resolve=relationship(parts,ppt)
  const ids=new Set(),paths=new Set()
  for(const s of slides){
    const path=resolve(s.rels.id,'slide',/^ppt\/slides\/[^/]+\.xml$/)
    ensure(positive(s.attrs.id)&&!ids.has(s.attrs.id)&&!paths.has(path),conflict)
    ids.add(s.attrs.id)
    paths.add(path)
  }
  const entries=[]
  const state=pane('pptx',slides.length,page,entries,{width:number(size.cx,1),height:number(size.cy,1)})
  const part=[...paths][page-1],slideId=slides[page-1].attrs.id
  const content=xml(parts[part],'sld',P)
  const slideXml=new TextDecoder('utf-8',{fatal:true}).decode(parts[part])
  ensure(content.attrs.show===undefined||['true','1'].includes(content.attrs.show),'当前页在放映中隐藏，无法共享或修改。')
  const root=one(one(content,'cSld',P),'spTree',P)
  const shapes=all(root,'cNvPr',P)
  ensure(shapes.length<=1500&&shapes.every(s=>positive(s.attrs.id))&&new Set(shapes.map(s=>s.attrs.id)).size===shapes.length,conflict)
  const group=by(by(root,'grpSpPr',P),'xfrm',A)
  const absolute=!group||(!Number(group.attrs.rot||0)&&!group.attrs.flipH&&!group.attrs.flipV&&
    ['x','y'].every(a=>by(group,'chOff',A)?.attrs[a]===by(group,'off',A)?.attrs[a]&&
      by(group,'chExt',A)?.attrs['c'+a]===by(group,'ext',A)?.attrs['c'+a]))
  const objects=root.children.filter(s=>s.uri===P&&!['nvGrpSpPr','grpSpPr','extLst'].includes(s.name))
  ensure(objects.length<=160,'本页对象过多，暂不适合局部修改。')
  const fit={complete:objects.length===root.children.filter(s=>!['nvGrpSpPr','grpSpPr','extLst'].includes(s.name)).length}
  Object.defineProperty(state,'fit',{value:fit})
  let images=0
  for(const [z,s] of objects.entries()){
    const picture=s.name==='pic'
    const id=by(by(s,picture?'nvPicPr':'nvSpPr',P),'cNvPr',P)
    if(id?.attrs.hidden!==undefined&&!['false','0'].includes(id.attrs.hidden)){fit.complete=false;continue}
    const name=clean(id?.attrs.name||('#'+(z+1)))
    const row={name,key:id?slideId+'/'+id.attrs.id:slideId+'/other-'+z,
      kind:picture?'picture':s.name==='sp'?'text':'other',z,reason:generic}
    entries.push(row)
    if(!id)continue
    try{
      const {rect,off,transform}=position(s)
      if(rect.x<0||rect.y<0||rect.x+rect.w>state.width||rect.y+rect.h>state.height){
        fit.complete=false
        entries.pop()
        continue
      }
      row.rect=rect
      ensure(absolute&&!Number(transform.attrs.rot||0))
      if(transform.attrs.flipH||transform.attrs.flipV)fit.complete=false
      if(picture){
        ensure(absent(s,['hlinkClick','hlinkHover'],A))
        ensure(editable(s,'picLocks','noMove'))
        const link=one(one(s,'blipFill',P),'blip',A)
        ensure(!link.rels.link&&link.rels.embed&&absent(s,['videoFile','audioFile'],A))
        const media=relationship(parts,part)(link.rels.embed,'image',/^ppt\/media\/[^/]+\.(png|jpe?g)$/i)
        row.imageHash=sha(parts[media])
        // A relationship points to the original bitmap. Embedding its full
        // thumbnail could disclose the part hidden by a crop or mask.
        // A stretch rectangle can also push pixels outside the frame.
        const plain=['srcRect','fillRect'].every(tag=>all(s,tag,A)
          .every(r=>Object.values(r.attrs).every(v=>/^(?:0|0%)$/.test(v))))&&
          absent(s,['tile','custGeom','alphaModFix','alphaBiLevel','alphaRepl'],A)&&
          !link.children.length&&all(s,'prstGeom',A).every(g=>g.attrs.prst==='rect')
        if(!plain)fit.complete=false
        // The unshared desktop may prioritise one selected object. Keep the
        // same eight-image ceiling. A shared pin always wins over visual focus.
        const focused=!onlyThumbnail&&focusThumbnail&&row.key===focusThumbnail
        if(plain&&thumbnail&&(!onlyThumbnail||row.key===onlyThumbnail)&&
          (focused||images++<(!onlyThumbnail&&focusThumbnail?7:8)))
          row.thumb=thumbnail(parts[media],!!(onlyThumbnail||focused))
        row.edit='move'
        // Element offsets change when someone edits an earlier title. Bind
        // the picture itself, its bitmap, page and transform instead.
        const stamp=[part,slideId,page,state.width,state.height,z,media,row.imageHash,slideXml.slice(s.open,s.after)]
        Object.defineProperty(row,'pictureStamp',{value:sha(JSON.stringify(stamp))})
        row.anchors={x:positionOf(parts,part,off,'x'),y:positionOf(parts,part,off,'y')}
      }else{
        const box=one(s,'txBody',P)
        const texts=all(box,'t',A)
        row.text=clean(texts.map(n=>n.text).join(' '),300)
        ensure(absent(box,['fld','br','hlinkClick'],A)&&texts.length===1&&texts[0].text&&texts[0].text.length<=300)
        ensure(editable(s,'spLocks','noTextEdit'))
        row.anchors={text:literal(parts,part,texts[0])}
        row.text=texts[0].text
        row.edit='replace'
      }
      row.reason=''
    }catch{fit.complete=false;delete row.anchors;delete row.edit}
  }
  return state
}

function paragraphs(parts,page){
  const part='word/document.xml'
  const settings=parts['word/settings.xml']&&xml(parts['word/settings.xml'],'settings',W)
  ensure(!settings||absent(settings,['documentProtection','writeProtection','trackRevisions'],W),'Word 文档处于修订或保护状态，请先核对原稿。')
  const root=one(xml(parts[part],'document',W),'body',W)
  ensure(absent(root,['permStart','permEnd','fldChar','ins','del','moveFrom','moveTo'],W),'正文包含保护区、修订或跨段域，当前仅支持查看。')
  const nodes=children(root,'p',W)
  const start=(page-1)*20
  const state=pane('docx',Math.ceil(nodes.length/20),page,[])
  for(const [i,p] of nodes.slice(start,start+20).entries()){
    const index=start+i+1
    if(!absent(p,['vanish','specVanish','webHidden','instrText'],W))continue
    const texts=all(p,'t',W)
    const row={kind:'paragraph',key:'p/'+index,name:'¶ '+index,text:clean(texts.map(n=>n.text).join(''),600),reason:generic}
    state.items.push(row)
    const runs=children(p,'r',W)
    if(!row.text||texts.length!==1||runs.length!==1||texts[0].text.length>1800||
      !p.children.every(n=>n.uri===W&&['pPr','r','bookmarkStart','bookmarkEnd'].includes(n.name))||
      !runs[0].children.every(n=>n.uri===W&&['rPr','t'].includes(n.name))||
      !absent(p,['vanish','webHidden'],W))continue
    try{
      row.anchors={text:literal(parts,part,texts[0])}
      row.text=texts[0].text
      row.edit='replace'
      row.reason=''
    }catch{}
  }
  return state
}

// This parser intentionally accepts one change. Any additional verb,
// page, target or conflicting constraint invalidates the entire preview.
export function parseMove(text,page){
  ensure(typeof text==='string'&&text.length<=100,'请指定方向和毫米数。')
  const plain=text.normalize('NFKC').replace(/\s+/g,'')
  const cn=/^(?:请)?(?:只)?(?:把|将)?(?:第(\d+)[页张])?(?:(?:这张|这幅|选中的|指定的|该)?(?:图片|图))?(?:向|往)?([左右上下])(?:移动|移)(\d{1,3}(?:\.\d{1,3})?)(?:毫米|mm)(?:[,、。]?(?:标题|其余|其他|其它|其他页)(?:别动|不变|不要动|不动|保持不变))*[。.！!]?$/i.exec(plain)
  const en=/^move(?:the|this)?(?:selected)?(?:image|picture)?(?:onslide(\d+))?(left|right|up|down)(\d{1,3}(?:\.\d{1,3})?)mm[.!]?$/i.exec(plain)
  const arrow=/^([←→↑↓])(\d{1,3}(?:\.\d{1,3})?)mm$/i.exec(plain)
  const short=/^(left|right|up|down)(\d{1,3}(?:\.\d{1,3})?)mm$/i.exec(plain)
  const m=cn||en||(arrow?[null,null,'左右上下'['←→↑↓'.indexOf(arrow[1])],arrow[2]]:short&&[null,null,short[1],short[2]])
  ensure(m&&+m[3]>0,'一次只移动一个方向，请写明距离，例如“右移 5 mm”。')
  ensure(!m[1]||+m[1]===page,'指令中的页码与选择不一致。')
  const dir=m[2].toLowerCase()
  return {axis:['左','右','left','right'].includes(dir)?'x':'y',
    delta:Math.round(Number(m[3])*36000)*(['左','上','left','up'].includes(dir)?-1:1)}
}
const overlap=(a,b)=>Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))*
  Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y))
function officeParts(raw,type){
  const parts=unpack(raw)
  const input=type==='pptx'?'ppt/presentation.xml':type==='docx'?'word/document.xml':type==='xlsx'?'xl/workbook.xml':null
  ensure(input&&parts[input])
  const rel=xml(parts['_rels/.rels'],'Relationships').children.filter(r=>r.attrs.Type===ns.rel+'/officeDocument')
  ensure(rel.length===1&&rel[0].attrs.Target.replace(/^\//,'')===input)
  return parts
}
export function inspectOffice(raw,type,page=1,thumbnail,onlyThumbnail,focusThumbnail){
  const parts=officeParts(raw,type)
  const data=type==='pptx'?slide(parts,page,thumbnail,onlyThumbnail,focusThumbnail):type==='docx'?paragraphs(parts,page):sheet(parts,page)
  const source=sha(raw)
  const {items,...rest}=data
  const view={source,...rest,items:items.map(({anchors,related,...publicFields})=>publicFields)}
  return {parts,view,items,catalog:data.catalog,inputs:data.inputs}
}
// For an explicitly chosen set of slides, reuse the parsed package and
// never expose its relationships, anchors or binary parts to the renderer.
export function layoutPage(doc,page){
  ensure(doc.view.type==='pptx')
  const view=slide(doc.parts,page)
  return {view:{...view,source:doc.view.source},complete:view.fit.complete,items:view.items}
}
export function previewOffice(doc,request){
  const {source,key,page,edit}=request
  const {view,items}=doc
  ensure(source===view.source&&page===view.page&&typeof key==='string',conflict)
  const row=items.find(s=>s.key===key)
  ensure(row&&row.edit&&edit===row.edit&&row.anchors,conflict)
  let field,before,after,changes,warning='',related=[],estimates
  if(edit==='move'){
    const {axis,delta}=parseMove(request.instruction,page)
    before=row.rect[axis]
    after=before+delta
    field=axis
    const shifted={...row.rect,[axis]:after}
    const {x,y,w,h}=shifted
    ensure(x>=0&&y>=0&&x+w<=view.width&&y+h<=view.height,'移动后图片会超出页面，请缩短距离。')
    for(const r of items){
      if(!r.rect){warning='部分对象无法计算边界，请在办公软件中核对版式。';continue}
      ensure(r===row||overlap(shifted,r.rect)<=overlap(row.rect,r.rect),'目标区域有其他内容，请缩短距离后预览。')
    }
    changes=[{...row.anchors[axis],to:String(after)}]
  }else if(edit==='replace'){
    const text=request.text
    ensure(typeof text==='string'&&text.trim()===text&&text.length>0&&text!==row.text&&text.length<=(view.type==='pptx'?300:1800)&&
      !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069\ufffe\uffff]|\p{Cs}/u.test(text),'请输入单行、非空的新内容。')
    field='text'
    before=row.text
    after=text
    if(text.length>row.text.length)warning='内容变长，请在办公软件中检查换行和版式。'
    changes=[{...row.anchors.text,to:escapeXml(text)}]
  }else{
    ;({field,before,after,changes,warning,related,estimates}=editCell(doc,row,request.text))
  }
  const diff={source,type:view.type,page,key,edit,field,before,after,warning,related}
  return {diff,changes,version:sha(JSON.stringify(diff)),estimates}
}
export function verifyOffice(doc,plan,bytes){
  verifyParts(doc.parts,bytes,plan.changes)
  const {type,page,key,edit,field,after}=plan.diff
  const read=inspectOffice(bytes,type,page)
  const out=read.items.find(s=>s.key===key)
  ensure(out&&(edit==='move'?out.rect?.[field]:out.text)===after,'副本中的目标与预览不一致，未通过。')
  if(plan.diff.series){
    const checked=[]
    for(const row of plan.diff.series){
      const result=layoutPage(read,row.page).items.find(v=>v.key===row.key)
      ensure(result?.edit==='move'&&result.rect[field]===row.after&&result.imageHash===row.imageHash,
        '副本中的目标与预览不一致，未通过。')
      checked.push({page:row.page,key:row.key})
    }
    const total=Object.keys(read.parts).length
    return {sha256:read.view.source,verified:true,parts:total,unchanged:total-new Set(plan.changes.map(c=>c.part)).size,checked}
  }
  return {sha256:read.view.source,verified:true,parts:Object.keys(read.parts).length,unchanged:Object.keys(read.parts).length-new Set(plan.changes.map(c=>c.part)).size}
}
export function renderOffice(doc,plan){
  const bytes=repack(patchParts(doc.parts,plan.changes))
  const verified=verifyOffice(doc,plan,bytes)
  return {bytes,verified}
}

// Excel edits leave formatting, leading zeros, shared strings and dates
// alone. We can invalidate a known dependency, never assert a recalculation.
// Excel stores an index, not the actual label, in a shared-string cell. Only
// resolve referenced entries. Keep the workbook's own styles and serials intact.
// An Excel styles part is shared by every cell. Track the records used by
// this xf, including inherited styles. Hash nodes once even for a large table.
// This affects the impact report only. Saving still checks the entire file.
function linkedStyle(parts,styles,xf,parents){
  const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(parts['xl/styles.xml'])
  const colors=by(styles,'colors',X)
  const palette=parts['xl/theme/theme1.xml']
  const cached=new Map(),keys=new Map()
  const nodeHash=n=>{
    if(!n||!Number.isInteger(n.open))return ''
    if(!cached.has(n))cached.set(n,sha(text.slice(n.open,n.after)))
    return cached.get(n)
  }
  const index=(group,name)=>children(by(styles,group,X),name,X)
  const fonts=index('fonts','font'),fills=index('fills','fill'),borders=index('borders','border')
  const formats=new Map(index('numFmts','numFmt').map(n=>[n.attrs.numFmtId,n]))
  const common=[nodeHash(colors),palette?sha(palette):'']
  const record=n=>n?.attrs&&[nodeHash(n),nodeHash(fonts[n.attrs.fontId??0]),nodeHash(fills[n.attrs.fillId??0]),
    nodeHash(borders[n.attrs.borderId??0]),nodeHash(formats.get(n.attrs.numFmtId))]
  return id=>{
    if(!/^(0|[1-9]\d{0,5})$/.test(id))return
    const style=xf[id]
    if(!style)return
    if(!keys.has(id))keys.set(id,sha(JSON.stringify(['cell-style-v2',common,record(style),record(parents[style.attrs.xfId])])))
    return keys.get(id)
  }
}
function cellDisplay(parts,book){
  const shared=parts['xl/sharedStrings.xml']?children(xml(parts['xl/sharedStrings.xml'],'sst',X),'si',X):[]
  const styles=parts['xl/styles.xml']&&xml(parts['xl/styles.xml'],'styleSheet',X)
  const formats=new Map(children(by(styles,'numFmts',X),'numFmt',X).map(n=>[n.attrs.numFmtId,n.attrs.formatCode]))
  const xf=children(by(styles,'cellXfs',X),'xf',X)
  const modern=['1','true'].includes(by(book,'workbookPr',X)?.attrs.date1904)
  const values=new Map()
  function display(c,raw,exact=false){
    const fmt=xf[c.attrs.s??0]?.attrs.numFmtId,mask=formats.get(fmt)
    ensure(!mask?.includes(';'),'含有分段显示规则的表格请在原应用中核对。')
    if(c.attrs.t==='s'){
      const index=number(raw)
      const si=shared[index]
      ensure(si)
      if(!values.has(index))values.set(index,si.children.map(n=>n.name==='t'?n.text:n.name==='r'?by(n,'t',X)?.text:'').join(''))
      return exact?values.get(index):clean(values.get(index),120)
    }
    if(c.attrs.t==='inlineStr'){
      const node=by(c,'is',X)
      const value=node?.children.map(n=>n.name==='t'?n.text:n.name==='r'?by(n,'t',X)?.text:'').join('')
      return exact?value:clean(value,120)
    }
    if(raw&&(!c.attrs.t||c.attrs.t==='n')&&/^\d{1,7}$/.test(raw)){
      if(/^0{2,32}$/.test(mask))return raw.padStart(mask.length,'0')
      if(fmt==='14'||/^(?:yyyy|yy)[\-./]mm?[\-./]dd?$/i.test(mask)){
        const n=Number(raw)
        if(!modern&&n===60)return '1900-02-29'
        if(n>=1&&n<2957000)return new Date((n-(modern?24107:n<60?25568:25569))*86400000).toISOString().slice(0,10)
      }
    }
    return clean(raw,120)
  }
  // Treat custom formats and inherited styles as display-only. Dates, padded
  // identifiers, percentages or masked values must never become plain inputs.
  const parents=children(by(styles,'cellStyleXfs',X),'xf',X)
  const general=style=>style&&(!style.attrs.numFmtId||style.attrs.numFmtId==='0')&&!by(style,'protection',X)
  let linked
  if(styles)display.styleKey=id=>(linked??=linkedStyle(parts,styles,xf,parents))(id)
  display.plain=c=>{
    if(!styles)return c.attrs.s===undefined||c.attrs.s==='0'
    const style=xf[c.attrs.s??0]
    return general(style)&&(style.attrs.xfId===undefined||general(parents[style.attrs.xfId]))
  }
  return display
}
function sheet(parts,page,onCell){
  const file='xl/workbook.xml',book=xml(parts[file],'workbook',X)
  // Some writers emit <workbookProtection/> and <definedNames/> in a plain
  // workbook. Reject even a single flag, an actual name or a nested declaration.
  for(const tag of ['workbookProtection','definedNames']){
    const items=all(book,tag,X)
    ensure(items.length<=1&&items.every(n=>book.children.includes(n)&&!n.hasAttributes&&!n.children.length&&!n.text.trim()),
      '工作簿受保护或包含定义名称，仅支持预览。')
  }
  ensure(absent(book,['fileSharing','externalReferences','definedName'],X))
  const list=children(one(book,'sheets',X),'sheet',X)
  ensure(list.length===1&&(!list[0].attrs.state||list[0].attrs.state==='visible')&&!parts['xl/calcChain.xml'],
    '只支持单一可见工作表。包含隐表、多表、名称或计算链的文件可继续预览。')
  const part=relationship(parts,file)(list[0].rels.id,'worksheet',/^xl\/worksheets\/[^/]+\.xml$/)
  const table=xml(parts[part],'worksheet',X)
  ensure(absent(table,['sheetProtection','mergeCells','dataValidations','tableParts','conditionalFormatting','extLst'],X))
  const rows=children(one(table,'sheetData',X),'row',X)
  const visible=(v)=>v===undefined||v==='false'||v==='0'
  ensure(visible(by(table,'sheetFormatPr',X)?.attrs.zeroHeight)&&
    rows.every(r=>visible(r.attrs.hidden)&&Number(r.attrs.ht??1)>0)&&
    all(table,'col',X).every(c=>visible(c.attrs.hidden)&&Number(c.attrs.width??1)>0),
    '包含隐藏行或列。请在本机核对，不会发送给手机。')
  const cells=rows.flatMap(r=>children(r,'c',X))
  const indexed=new Set()
  ensure(cells.length<=12000&&all(table,'f',X).length<=200)
  const data=[],display=cellDisplay(parts,book),inputs=new Map()
  const plain=rows.every(r=>r.attrs.s===undefined&&r.attrs.customFormat===undefined)&&
    all(table,'col',X).every(c=>c.attrs.style===undefined)
  const first=(page-1)*32
  for(const c of cells){
    const name=c.attrs.r,point=coord(name)
    ensure(!indexed.has(name))
    indexed.add(name)
    const formula=by(c,'f',X),cache=by(c,'v',X)
    const row={kind:'cell',name,key:'cell/'+name,text:display(c,cache?.text||''),reason:'此单元格仅供预览。'}
    if(formula){
      const reason='本表包含外部引用、数组或无法追踪的公式，只支持预览。'
      ensure(!formula.children.length&&!Object.keys(formula.attrs).length&&(!c.attrs.t||c.attrs.t==='n')&&
        children(c,'v',X).length<=1&&children(c,'f',X).length===1&&c.attrs.cm===undefined,reason)
      let reads
      try{reads=refs(formula.text)}catch{ensure(false,reason)}
      row.text='='+formula.text
      row.cached=clean(cache?.text,120)
      const anchors={text:literal(parts,part,formula)}
      if(cache&&cache.text)anchors.cache=literal(parts,part,cache)
      Object.assign(row,{edit:'formula',reason:'',anchors,related:{point,reads}})
    }else if(plain&&display.plain(c)&&(!c.attrs.t||c.attrs.t==='n')&&
      Object.keys(c.attrs).every(k=>['r','s','t'].includes(k))&&c.children.length===1&&
      cache&&!cache.hasAttributes&&!cache.children.length&&plainNumber(cache.text)&&row.text===cache.text){
      inputs.set(point.join(','),Number(cache.text))
      // Decode spans only for visible cells, not for the entire sheet.
      if(data.length>=first&&data.length<first+32){
        try{
          const text=literal(parts,part,cache)
          if(text.value===cache.text)Object.assign(row,{edit:'number',reason:'',anchors:{text},related:{point}})
        }catch{/* Leave non-literal XML read-only. */}
      }
    }
    onCell?.(c,cache,formula,display,list[0].attrs.name)
    data.push(row)
  }
  const state=pane('xlsx',Math.ceil(data.length/32),page,data.slice(32*(page-1),32*page),{sheetName:clean(list[0].attrs.name)})
  Object.defineProperty(state,'inputs',{value:inputs})
  Object.defineProperty(state,'catalog',{value:data.filter(r=>r.edit==='formula')})
  return state
}
// Separate local-only projection. A normal Office preview never exports
// the workbook index, untruncated cell values or hidden worksheet data.
export function cellInputs(raw,addresses){
  const parts=officeParts(raw,'xlsx')
  const styles=parts['xl/styles.xml']
  const styleHash=styles?sha(styles):''
  const result=new Map()
  for(const id of addresses)coord(id)
  sheet(parts,1,(c,cache,f,display,name)=>{
    const key=c.attrs.r
    if(!addresses.has(key))return
    const type=c.attrs.t||'n'
    const index=c.attrs.s||'0'
    const previousStyle=sha(JSON.stringify([styleHash,index]))
    const style=display.styleKey?.(index)??previousStyle
    const value=cache?.text||''
    const plain=['s','inlineStr'].includes(type)
    const text=plain?display(c,value,true):value
    const number=type==='n'&&/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value)
    const valid=!!text&&text.length<=300&&text.trim()===text&&clean(text,300)===text&&
      !/[\u007f\u2066-\u2069]|\p{Cs}/u.test(text)&&!c.attrs.cm&&!c.attrs.vm&&
      children(c,'v',X).length<=1&&children(c,'is',X).length<=1&&
      (type!=='inlineStr'||!cache)
    const kind=f?'formula':!valid?'unknown':plain?'text':number?'number':'unknown'
    // Only a literal is eligible. In particular the last saved result of an
    // Excel formula is never evidence of a current calculation.
    result.set(key,{kind,style,previousStyle,sheet:name,text:kind==='text'||kind==='number'?text:null})
  })
  return result
}

function editCell(doc,row,text){
  const numeric=row.edit==='number'
  let reads
  if(numeric){
    ensure(plainNumber(text)&&Number(text)!==Number(row.text),'请输入新的普通数字，最多 15 位。不含千分位、单位、公式或前导零。')
  }else{
    ensure(row.edit==='formula'&&typeof text==='string'&&text.startsWith('=')&&text.length<=241&&row.text!==text)
    try{reads=refs(text.slice(1))}catch{ensure(false,'仅支持普通单元格的四则运算和 SUM 区间。')}
  }
  const affected=new Set([row])
  for(const r of affected){
    for(const entry of doc.catalog)if(!affected.has(entry)&&entry.related.reads(r.related.point))affected.add(entry)
  }
  if(!numeric)ensure(![...affected].some(r=>reads(r.related.point)),'公式会产生循环引用。')
  const estimates=trialValues(doc,row,numeric?Number(text):reads,affected)
  const changes=[{...row.anchors.text,to:numeric?text:escapeXml(text.slice(1))}]
  for(const ref of affected)if(ref.anchors.cache)changes.push({...ref.anchors.cache,to:''})
  return {field:numeric?'number':'formula',before:row.text,after:text,changes,estimates,
    related:[...affected].slice(1).map(e=>e.name),
    warning:numeric?(affected.size>1?'关联公式的旧值将清空，请在表格软件中重算。':''):'目标及关联公式的旧缓存值将清空，未重算。请用表格软件重新计算并核对。'}
}
