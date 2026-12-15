import {readFileSync} from 'node:fs'
import {makeOffice} from '../src/create-office.mjs'
import {unpack,repack} from '../src/office-parts.mjs'

const square=readFileSync(new URL('../assets/installer.png',import.meta.url))
const portrait=readFileSync(new URL('../assets/setup.png',import.meta.url))
function picture(id,x,w,h,mode){
  const lock=mode==='lock'?'<a:picLocks noMove="1"/>':''
  const clip=mode==='crop'?'<a:srcRect l="24000"/>':''
  return '<p:pic><p:nvPicPr><p:cNvPr id="'+id+'" name="Sample '+id+'"/><p:cNvPicPr>'+lock+
    '</p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rImage"/>'+clip+
    '<a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="'+x+'" y="2268000"/><a:ext cx="'+w+'" cy="'+h+
    '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>'
}
const table='<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="11" name="Table"/><p:cNvGraphicFramePr/><p:nvPr/>'+
  '</p:nvGraphicFramePr><p:xfrm><a:off x="6912000" y="3240000"/><a:ext cx="1800000" cy="720000"/></p:xfrm>'+
  '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr/>'+
  '<a:tblGrid><a:gridCol w="1800000"/></a:tblGrid><a:tr h="720000"><a:tc><a:txBody><a:bodyPr/><a:lstStyle/>'+
  '<a:p><a:r><a:t>Table A</a:t></a:r></a:p></a:txBody><a:tcPr/></a:tc></a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>'
export const variety=['square','portrait','none','lock','crop','long','table','both','edge','icon','middle','square']

export function deck(modes=variety,{fourThree=false}={}){
  const slides=modes.map((mode,i)=>({title:mode==='long'?
    'A very long heading that could wrap onto a second line':(i+1)+(i%2?' / Field notes':' · 自然观察')}))
  const parts=unpack(makeOffice({file_path:'Test.pptx',slides}).bytes)
  const width=fourThree?9144000:12192000
  if(fourThree)parts['ppt/presentation.xml']=Buffer.from(parts['ppt/presentation.xml'].toString().replace('12192000','9144000').replace('screen16x9','screen4x3'))
  const type='[Content_Types].xml'
  if(!parts[type].toString().includes('Extension="png"'))
    parts[type]=Buffer.from(parts[type].toString().replace('</Types>','<Default Extension="png" ContentType="image/png"/></Types>'))
  modes.forEach((mode,i)=>{
    const leaf='slide'+(i+1)+'.xml'
    const f='ppt/slides/'+leaf
    const rel='ppt/slides/_rels/'+leaf+'.rels'
    const orig=parts[f].toString()
    const tall=mode==='portrait',w=tall?1968000:mode==='icon'?360000:2520000
    const x=mode==='edge'?width-w-100:mode==='middle'?3600000:1080000+36000*i
    let add=''
    if(mode!=='none'){
      const image=tall?'tall.png':'square.png'
      parts['ppt/media/'+image]=tall?portrait:square
      parts[rel]=Buffer.from(parts[rel].toString().replace('</Relationships>','<Relationship Id="rImage" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/'+image+'"/></Relationships>'))
      add=picture(7,x,w,tall?3768000:w,mode)
      if(mode==='table')add+=table
      if(mode==='both')add+=picture(8,5220000,w,w)
    }
    const xml=orig.slice(0,orig.lastIndexOf('<p:sp>'))+add+orig.slice(orig.lastIndexOf('</p:sp>')+7)
    parts[f]=Buffer.from(fourThree?xml.replace('10515600','7467600'):xml)
  })
  return repack(parts)
}
