import fs from 'node:fs'
import {inside} from './paths.mjs'
import {sha} from './office-parts.mjs'
import {inspectOffice,previewOffice,renderOffice,verifyOffice} from './office-intent.mjs'
import {designedPage} from './create-office.mjs'
import {fixedText} from './studio-layout.mjs'
import {readStudioSlides,studioBytes} from './studio-verify.mjs'
import {newStudioGrant} from './operation-policy.mjs'
import {checkSecrets} from './attachments.mjs'

// Only the immediately preceding desktop receipt is eligible. A name, pasted
// path or answer from a model never identifies the source or the destination.
export async function revisePresentation(c,brief,source,name,actions,check){
  const {page,bullet,text}=brief.revision
  const original=inside(c.project,source.name)
  const receipt={...source.receipt}
  const target=inside(c.project,name,true)
  if(!source.slides[page-1]||bullet>source.slides[page-1].bullets.length)
    throw Error('演示稿里找不到这个页码或要点序号，请核对后重试。')
  const grant=newStudioGrant(c,name)
  const validate=issued=>{
    check()
    if(c.isDirty?.(original)||inside(c.project,source.name)!==original)
      throw Error('底稿有未保存的编辑或位置变化，请先核对。')
    if(inside(c.project,name,true)!==target||fs.existsSync(target)||c.isDirty?.(target))
      throw Error('副本名称已被占用，没有覆盖。')
    if(grant&&grant!==newStudioGrant(c,name,issued))throw Error('本次生成权限已变化，未保存副本。')
    try{return studioBytes(c.project,source.name,receipt)}
    catch{throw Error('底稿已变化，未套用之前的改动。')}
  }
  checkSecrets(text)
  // Host-only geometry check. Do not decode or send the original bitmap.
  const doc=inspectOffice(validate(false),'pptx',page,()=>true)
  const id=2+bullet
  const object=doc.items.find(row=>row.key.endsWith('/'+id)&&row.edit==='replace')
  const box=designedPage(doc)?.ops.find(op=>op.type==='text'&&op.id===id)
  if(!object||!box||object.text!==box.text||doc.view.total!==source.slides.length)
    throw Error('不能确认目标文本框及版式，未保存副本。请在演示稿预览里选择对象。')
  if(object.text===text)throw Error('所选文字已经相同，没有重复创建副本。')
  try{fixedText(text,box.w,box.h,box.size,box.bold)}
  catch{throw Error('新文字超过原有文本框。请缩短文字，或在预览中调整排版。未改动原件。')}
  const plan=previewOffice(doc,{source:receipt.sha256,key:object.key,page,edit:'replace',text})
  const {bytes,verified}=renderOffice(doc,plan)
  const label='第 '+page+' 页 · '+(bullet?'要点 '+bullet:'标题')
  const patch={before:label+'\n'+object.text,after:label+'\n'+text,
    digest:sha(JSON.stringify([source.name,receipt.sha256,plan.version,name,verified.sha256]))}
  actions.announce(name)
  if(grant)actions.auto(patch,grant==='assist')
  else if(!await actions.confirm({summary:name,patch}))throw Error('已取消另存，原件未改动。')
  validate(true)
  fs.writeFileSync(target,bytes,{flag:'wx'})
  const office={bytes:bytes.length,sha256:verified.sha256}
  try{
    const saved=studioBytes(c.project,name,office)
    verifyOffice(doc,plan,saved)
    studioBytes(c.project,source.name,receipt)
    const actual=readStudioSlides(c.project,name,office)
    const expected=structuredClone(source.slides)
    if(bullet)expected[page-1].bullets[bullet-1]=text
    else expected[page-1].title=text
    if(JSON.stringify(actual)!==JSON.stringify(expected))throw Error()
  }catch{throw Error('副本已写入，原件或副本回读没有通过。请先核对文件，避免重复生成。')}
  return {office,description:label+' · '+object.key+'。已核对原件、修改后的文字和其他内容。'}
}
