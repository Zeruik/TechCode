import fs from 'node:fs'
import {unpack,sha,ns,xml,one,children,descendants,relationship,ensure,maxDocSize} from './office-parts.mjs'
import {inside} from './paths.mjs'

// Only for decks this application created. Never follow relationships in an
// arbitrary user attachment, or silently switch to a different/revised deck.
export function readStudioSlides(root,name,receipt){
  const file=inside(root,name)
  const stat=fs.statSync(file)
  ensure(stat.isFile()&&stat.size===receipt?.bytes&&stat.size<=maxDocSize)
  const bytes=fs.readFileSync(file)
  ensure(sha(bytes)===receipt.sha256)
  const parts=unpack(bytes),fileName='ppt/presentation.xml'
  const deck=xml(parts[fileName],'presentation',ns.slide)
  const ids=children(one(deck,'sldIdLst',ns.slide),'sldId',ns.slide)
  const locate=relationship(parts,fileName),seen=new Set()
  ensure(ids.length&&ids.length<=50)
  return ids.map(node=>{
    const part=locate(node.rels.id,'slide',/^ppt\/slides\/slide\d+\.xml$/)
    ensure(!seen.has(part));seen.add(part)
    const slide=xml(parts[part],'sld',ns.slide)
    const [title,...body]=[...descendants(slide,'t',ns.drawing)].map(n=>n.text)
    ensure(title)
    return {title,bullets:body.filter(Boolean)}
  })
}
