import fs from 'node:fs'
import {unpack,sha,ns,xml,one,children,descendants,relationship,ensure,maxDocSize} from './office-parts.mjs'
import {inside} from './paths.mjs'
import {jpegFrame} from './preview-image.mjs'

// Only for decks this application created. Never follow relationships in an
// arbitrary user attachment, or silently switch to a different/revised deck.
export function studioBytes(root,name,receipt){
  const file=inside(root,name)
  const stat=fs.statSync(file)
  ensure(stat.isFile()&&stat.size===receipt?.bytes&&stat.size<=maxDocSize)
  const bytes=fs.readFileSync(file)
  ensure(sha(bytes)===receipt.sha256)
  return bytes
}
export function readStudioSlides(root,name,receipt,photos=[]){
  const bytes=studioBytes(root,name,receipt)
  const parts=unpack(bytes),fileName='ppt/presentation.xml'
  const deck=xml(parts[fileName],'presentation',ns.slide)
  const ids=children(one(deck,'sldIdLst',ns.slide),'sldId',ns.slide)
  const locate=relationship(parts,fileName),seen=new Set()
  ensure(ids.length&&ids.length<=50)
  let pictureBytes=0
  return ids.map((node,index)=>{
    const part=locate(node.rels.id,'slide',/^ppt\/slides\/slide\d+\.xml$/)
    ensure(!seen.has(part));seen.add(part)
    const slide=xml(parts[part],'sld',ns.slide)
    const pics=[...descendants(slide,'pic',ns.slide)]
    if(pics.length){
      ensure(pics.length===1&&photos.length<8)
      const blip=one(one(pics[0],'blipFill',ns.slide),'blip',ns.drawing)
      ensure(!blip.rels.link&&blip.rels.embed==='rId2')
      const key=relationship(parts,part)(blip.rels.embed,'image',/^ppt\/media\/photo\d+\.jpeg$/)
      ensure(key==='ppt/media/photo'+(index+1)+'.jpeg')
      const data=Buffer.from(parts[key]),frame=jpegFrame(data)
      ensure(frame&&frame.width<=1600&&frame.height<=1600&&frame.width*frame.height<=1510000)
      ensure((pictureBytes+=data.length)<=8*1024*1024)
      photos.push({...frame,page:index+1,data,digest:sha(data)})
    }
    const [title,...body]=[...descendants(slide,'t',ns.drawing)].map(n=>n.text)
    ensure(title)
    return {title,bullets:body.filter(Boolean)}
  })
}
