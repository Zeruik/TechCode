import {layoutPage,previewOffice} from './office-intent.mjs'
import {sha,ensure} from './office-parts.mjs'

const changed='规则或底稿已变化，请重新预演。'
const scale=1000000
const width=(view,axis)=>axis==='x'?view.width:view.height
const validStep=n=>Number.isInteger(n)&&n!==0&&Math.abs(n)<=250000
const hash=v=>sha(JSON.stringify(v))

// A rule has no handle to the source file, contents, bitmap or authority.
// Drivers present it as percentage of the slide width (or height).
export function proposedRule(doc,plan){
  const {diff:d}=plan
  ensure(doc.view.type==='pptx'&&d.source===doc.view.source&&d.edit==='move'&&!d.series,changed)
  const ppm=Math.round(scale*(d.after-d.before)/width(doc.view,d.field))
  ensure(validStep(ppm),'请示范页面尺寸 25% 以内的位移。')
  return {axis:d.field,ppm}
}
export function validRule(rule){
  return rule?.v===1&&['x','y'].includes(rule.axis)&&validStep(rule.ppm)&&
    typeof rule.rev==='string'&&/^[0-9a-f-]{36}$/.test(rule.rev)
}
export function layoutRule(input,rev){
  const rule={v:1,axis:input?.axis,ppm:input?.ppm,rev}
  ensure(validRule(rule),changed)
  return rule
}
function decide(doc,page,rule){
  const skip=why=>({row:{page,why}})
  let frame
  try{frame=layoutPage(doc,page)}catch{return skip('shape')}
  const {items,view}=frame
  const pictures=items.filter(row=>row.kind==='picture')
  if(!pictures.length)return skip('absent')
  if(pictures.length!==1)return skip('many')
  const picture=pictures[0]
  if(!picture.edit)return skip('locked')
  // Conservative first version. Do not infer text extents or move a
  // grouped, cropped, hidden, decorative or ambiguously positioned image.
  if(!frame.complete||items.length>20||items.some(r=>!r.rect||r.kind==='other'))return skip('shape')
  if(items.some(r=>r.kind==='text'&&(!r.text||r.text.length>36)))return skip('text')
  const {rect:r,key,imageHash}=picture
  if(r.w*r.h<view.width*view.height*0.025)return skip('small')
  const length=width(view,rule.axis)
  const microns=Math.round(length*Math.abs(rule.ppm)/scale/36)
  if(microns<1||microns>999999)return skip('bounds')
  const direction=(rule.axis==='x'?'←→':'↑↓')[rule.ppm>0?1:0]
  const instruction=direction+(microns/1000)+'mm'
  let delta
  try{delta=previewOffice(frame,{page,key,edit:'move',source:view.source,instruction})}
  catch{return skip('bounds')}
  const {before,after,field}=delta.diff
  const shifted={...r,[field]:after}
  for(const other of items)if(other!==picture){
    const {x,y,w,h}=other.rect
    for(const box of [r,shifted])if(x<box.x+box.w&&x+w>box.x&&y<box.y+box.h&&y+h>box.y)return skip('bounds')
  }
  const shapes=items.map(o=>({key:o.key,...o.rect}))
  const row={page,key,before,after,width:view.width,height:view.height,shapes}
  return {row,diff:{page,key,before,after,imageHash},changes:delta.changes}
}

function validate(doc,rule){
  ensure(doc.view.type==='pptx'&&validRule(rule),changed)
  // Keep the work bound even for an archive with a very large master or
  // relationship table. More complex decks keep ordinary single edits.
  const parts=doc.parts
  ensure(doc.view.total<=300&&parts['ppt/presentation.xml'].length<512*1024&&
    parts['ppt/_rels/presentation.xml.rels']?.length<512*1024,'此文稿请逐页核对。')
}
export function layoutSurvey(doc,rule,start){
  validate(doc,rule)
  ensure(Number.isInteger(start)&&start>0&&start<=doc.view.total,changed)
  const rows=[]
  for(let i=start;i<=Math.min(start+11,doc.view.total);i++)rows.push(decide(doc,i,rule).row)
  return {rule,rows,start,source:doc.view.source,version:hash([doc.view.source,rule,start,rows])}
}
export function seriesPlan(doc,rule,pages){
  validate(doc,rule)
  ensure(Array.isArray(pages)&&pages.length>0&&pages.length<=12&&pages.every((p,i)=>
    Number.isInteger(p)&&p>0&&p<=doc.view.total&&(!i||p>pages[i-1]))&&pages.at(-1)-pages[0]<12,changed)
  const series=[],changes=[]
  for(const page of pages){
    const result=decide(doc,page,rule)
    ensure(result.diff,changed)
    series.push(result.diff)
    changes.push(...result.changes)
  }
  const {page,key,before,after}=series[0]
  const diff={source:doc.view.source,type:'pptx',page,key,edit:'move',field:rule.axis,
    before,after,rule,series,related:[],warning:''}
  return {diff,changes,version:hash(diff)}
}
export function surveyPlan(doc,rule,selection){
  const scan=layoutSurvey(doc,rule,selection?.start)
  ensure(scan.version===selection?.version&&Array.isArray(selection.pages)&&selection.pages.length<=12&&
    selection.pages.every(page=>scan.rows.some(s=>s.page===page&&s.key)),changed)
  return seriesPlan(doc,rule,selection.pages)
}
