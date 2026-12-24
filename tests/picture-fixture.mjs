import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {makeOffice} from '../src/create-office.mjs'
import {unpack} from '../src/office-parts.mjs'

const change=(parts,f,from,to)=>{
  const s=Buffer.from(parts[f]).toString()
  assert.notEqual(s,s.replace(from,to))
  parts[f]=Buffer.from(s.replace(from,to))
}
const deck='ppt/presentation.xml',p2='ppt/slides/slide2.xml'
const request='右移5毫米。项目里的海岸样稿.pptx，仅修改第2页第一张图片（对象 ID 7）的位置，标题、其他页和其他对象不要动。请另存成校样.pptx，原件不能覆盖，若能力不足直接说明，不能用新建演示文稿代替。'
function sample({visible=false}={}){
  const parts=unpack(makeOffice({file_path:'A.pptx',slides:[{title:'A'},{title:'Board 🌅'},{title:'C'}]}).bytes)
  const img=(id,x)=>'<p:pic><p:nvPicPr><p:cNvPr id="'+id+'" name="card"/></p:nvPicPr><p:blipFill><a:blip r:embed="rThumb"/></p:blipFill><p:spPr><a:xfrm><a:off x="'+x+'" y="4000000"/><a:ext cx="540000" cy="200000"/></a:xfrm></p:spPr></p:pic>'
  change(parts,p2,'</p:spTree>',img(7,1440000)+img(8,5500000)+'</p:spTree>')
  parts['ppt/media/rect.png']=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')
  change(parts,'ppt/slides/_rels/slide2.xml.rels','</Relationships>','<Relationship Id="rThumb" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/rect.png"/></Relationships>')
  if(visible){
    // The minimal parser sample alone is not a visual interoperability test.
    // Supply the part type, shape geometry and real, visible square images.
    const type='[Content_Types].xml'
    if(!Buffer.from(parts[type]).toString().includes('Extension="png"')){
      change(parts,type,'</Types>','<Default Extension="png" ContentType="image/png"/></Types>')
    }
    parts['ppt/media/rect.png']=readFileSync(new URL('../assets/installer.png',import.meta.url))
    parts[p2]=Buffer.from(parts[p2].toString()
      .replaceAll('name="card"/></p:nvPicPr>','name="card"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>')
      .replaceAll('r:embed="rThumb"/></p:blipFill>','r:embed="rThumb"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>')
      .replaceAll('cy="200000"/></a:xfrm></p:spPr></p:pic>',
        'cy="540000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>'))
  }
  return parts
}

export {change,deck,p2,request,sample}
