import {unzipSync} from 'fflate'
import {read,find} from 'cfb'

// Word 97–2003 text pieces; legacy files can contain macros and embedded objects.
// No Office process, external links, stylesheets or document code are invoked.
function word(raw){
  const file=read(raw,{type:'array'})
  const view=data=>new DataView(Uint8Array.from(data).buffer)
  const doc=find(file,'WordDocument').content,b=view(doc)
  if(b.getUint16(0,true)!==0xa5ec||b.getUint16(10,true)&0x100)throw Error()
  const table=view(find(file,b.getUint16(10,true)&512?'1Table':'0Table').content)
  const end=b.getUint32(76,true)
  let p=b.getUint32(418,true),result=''
  while(table.getUint8(p)===1)p+=3+table.getUint16(p+1,true)
  if(table.getUint8(p)!==2)throw Error()
  const n=(table.getUint32(p+1,true)-4)/12
  if(!Number.isInteger(n)||n<1||n>60000||end>1300000)throw Error()
  p+=5
  for(let i=0;i<n;i++){
    const pos=table.getUint32(p+i*4,true),to=table.getUint32(p+(i+1)*4,true)
    if(pos>=end)break
    const mark=table.getUint32(p+(n+1)*4+i*8+2,true),single=!!(mark&0x40000000)
    const offset=(mark&0x3fffffff)/(single?2:1)
    const len=(Math.min(to,end)-pos)*(single?1:2)
    if(len<0||len>2700000||result.length>1400000)throw Error()
    result+=new TextDecoder(single?'windows-1252':'utf-16le').decode(new Uint8Array(b.buffer,offset,len))
  }
  return result.replace(/\x13[^\x14\x15]*[\x14\x15]/g,'').replace(/\x07/g,'\t').replace(/[\x00-\x08\x10-\x1f]/g,'')
}
self.onmessage=({data:{bytes,ext}})=>{
  try{
    if(ext==='doc'){postMessage({legacy:word(bytes)});return}
    let sum=0,n=0
    const data=unzipSync(bytes,{filter:e=>{
      if(!/^(word\/(document\.xml|styles\.xml|_rels\/document.xml.rels|media\/[^/]+\.(png|jpe?g))|xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|styles\.xml|worksheets\/[\w-]+\.xml)|ppt\/(presentation\.xml|(?:_rels\/)?presentation\.xml\.rels|slides\/[^/\\]+\.xml))$/i.test(e.name))return false
      if(++n>650||e.originalSize>12500000||(sum+=e.originalSize)>44000000)throw Error()
      return true
    }})
    postMessage({data})
  }catch{postMessage({error:true})}
}
