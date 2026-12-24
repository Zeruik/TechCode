import {sha,ensure} from './office-parts.mjs'
import {previewOffice} from './office-intent.mjs'

// The only edit we can carry over is a pinned picture translation. Compare
// package parts, not ZIP timestamps. Outside the active slide, even changes
// to a shared layout, theme, bitmap or relationship must stop the carry-over.
// On the slide, mask only unambiguous single-run text in fixed, separate
// boxes. Never store the prior title, slide XML or a thumbnail in the lock.
const intersects=(a,b)=>!b||a.x<b.x+b.w&&b.x<a.x+a.w&&a.y<b.y+b.h&&b.y<a.y+a.h
export function pictureBase(doc,diff){
  if(diff.edit!=='move'||diff.series)return
  const image=doc.items.find(v=>v.key===diff.key)
  if(!image?.pictureStamp)return
  const {part}=image.anchors[diff.field]
  const dest={...image.rect,[diff.field]:diff.after}
  const xml=new TextDecoder('utf-8',{fatal:true}).decode(doc.parts[part])
  const holes=doc.items.filter(v=>v.edit==='replace'&&v.anchors?.text?.part===part&&
    !intersects(image.rect,v.rect)&&!intersects(dest,v.rect))
    .sort((a,b)=>a.anchors.text.start-b.anchors.text.start)
  const other=Object.keys(doc.parts).filter(k=>k!==part).sort().map(k=>[k,sha(doc.parts[k])])
  const skips=holes.map(v=>({...v.anchors.text,key:v.key}))
  function layout(exempt){
    const spans=[]
    let cursor=0
    for(const {start,end,key} of exempt){
      ensure(start>=cursor&&end>start&&end<=xml.length)
      spans.push(sha(xml.slice(cursor,start)),key)
      cursor=end
    }
    spans.push(sha(xml.slice(cursor)))
    return sha(JSON.stringify([part,spans,other]))
  }
  const text=skips.map(({start,end})=>sha(xml.slice(start,end)))
  const base={v:1,field:diff.field,before:diff.before,after:diff.after,shape:image.pictureStamp,
    layout:layout(skips),text}
  // A second fingerprint omits precisely the numeric value of the other
  // coordinate. It still covers slide order, object ID, shape, crop, layer,
  // original bitmap, all other objects and the exact same safe text boxes.
  // Older proposals deliberately have no such proof.
  const axis=diff.field==='x'?'y':'x'
  const anchor=image.anchors[axis]
  if(anchor?.part===part&&doc.items.every(v=>v.rect)&&
    xml.slice(anchor.start,anchor.end)===String(image.rect[axis])){
    const exempt=[...skips,{...anchor,key:[image.key,axis]}].sort((a,b)=>a.start-b.start)
    base.cross={field:axis,position:image.rect[axis],layout:layout(exempt)}
  }
  return base
}

export function comparePicture(r,doc,identity){
  if(!['preview','held'].includes(r.state)||r.draft?.edit!=='move'||r.key!==r.pinned||r.draft.key!==r.key)return
  const base=r.pictureBase
  if(base?.v!==1||!Array.isArray(base.text)||!['x','y'].includes(base.field)||
    !Number.isSafeInteger(base.before)||!Number.isSafeInteger(base.after))return {reason:'untracked'}
  const target=doc?.view.page===r.page&&doc.items.find(v=>v.key===r.key)
  const result={field:base.field,before:base.before,after:base.after}
  if(identity!==r.identity)return {...result,reason:'replaced'}
  if(!target||target.edit!=='move')return {...result,reason:'missing'}
  result.current=target.rect[base.field]
  const changed=target.pictureStamp!==base.shape
  const axis=base.field==='x'?'y':'x'
  const before=base.cross?.position,current=target.rect[axis]
  const reject=changed?'picture':'layout'
  if(changed&&(r.state!=='held'||result.current!==base.before||
      base.cross?.field!==axis||!Number.isSafeInteger(before)||before===current))
    return {...result,reason:'picture'}
  try{
    const {diff}=previewOffice(doc,{...r.draft,page:r.page,source:doc.view.source})
    const fresh=pictureBase(doc,diff)
    if(!fresh||fresh.text.length!==base.text.length||fresh.field!==base.field||
       fresh.before!==base.before||fresh.after!==base.after)return {...result,reason:reject}
    if(changed){
      if(!fresh.cross||fresh.cross.layout!==base.cross.layout)return {...result,reason:reject}
      result.keep={field:axis,before,current}
    }else if(fresh.layout!==base.layout)return {...result,reason:'layout'}
    result.edited=fresh.text.filter((v,i)=>v!==base.text[i]).length
    return {...result,reason:'ready'}
  }catch{return {...result,reason:reject}}
}
