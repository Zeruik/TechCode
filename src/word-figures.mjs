import {crc32,inflateSync} from 'node:zlib'

export const maxFigureBytes=2_000_000
const failed=()=>Error('请使用同一草稿目录内、2 MB 以内的非交错 RGB/RGBA 静态 PNG 插图，最多 400 万像素。')
// Keep only validated image chunks. Embedded metadata, private chunks and
// animation frames must never turn into outgoing Office content.
export function readFigure(raw){
  if(raw.length>maxFigureBytes||raw.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')throw failed()
  const chunks=[raw.subarray(0,8)],images=[]
  let offset=8,width,height,channels
  while(offset+12<=raw.length){
    const length=raw.readUInt32BE(offset)
    const end=offset+length+12
    if(end>raw.length||chunks.length>2048)throw failed()
    const kind=raw.toString('latin1',offset+4,offset+8)
    if(crc32(raw.subarray(offset+4,end-4))!==raw.readUInt32BE(end-4))throw failed()
    const data=raw.subarray(offset+8,end-4)
    if(kind==='IHDR'){
      if(offset!==8||length!==13||data[8]!==8||![2,6].includes(data[9])||data[10]||data[11]||data[12])throw failed()
      width=data.readUInt32BE(0);height=data.readUInt32BE(4)
      if(!width||!height||width*height>4000000||width>8192||height>8192)throw failed()
      channels=data[9]===6?4:3
    }else if(!width)throw failed()
    else if(kind==='IDAT')images.push(data)
    else if(kind==='IEND'){
      if(length!==0||end!==raw.length||!images.length)throw failed()
      const stride=width*channels+1
      let rows
      try{rows=inflateSync(Buffer.concat(images),{maxOutputLength:stride*height})}catch{throw failed()}
      if(rows.length!==stride*height)throw failed()
      for(let i=0;i<rows.length;i+=stride)if(rows[i]>4)throw failed()
      return {bytes:Buffer.concat([...chunks,raw.subarray(offset,end)]),width,height}
    }else{
      if(!/^[a-z][A-Za-z]{3}$/.test(kind)||['acTL','fcTL','fdAT','tRNS'].includes(kind))throw failed()
      offset=end
      continue
    }
    chunks.push(raw.subarray(offset,end))
    offset=end
  }
  throw failed()
}

const office='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
export function wordFigures(figures=[]){
  const drawings=new Map(),parts={}
  let links=''
  for(const [i,{index,bytes,width,height}] of figures.entries()){
    const id=i+1,r='Figure'+id
    const rate=Math.min(9525,5200000/width,6400000/height)
    const size='cx="'+Math.round(width*rate)+'" cy="'+Math.round(height*rate)+'"'
    parts['word/media/'+r+'.png']=['',bytes]
    links+='<Relationship Id="'+r+'" Type="'+office+'/image" Target="media/'+r+'.png"/>'
    drawings.set(index,'<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:drawing>'+
      '<wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="'+office+'">'+
      '<wp:extent '+size+'/><wp:docPr id="'+id+'" name="'+r+'"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>'+
      '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">'+
      '<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="'+id+'" name="'+r+'.png"/><pic:cNvPicPr/></pic:nvPicPr>'+
      '<pic:blipFill><a:blip r:embed="'+r+'"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>'+
      '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext '+size+'/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>'+
      '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>')
  }
  return {drawings,parts,links}
}
