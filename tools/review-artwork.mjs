// Desktop artwork is a small, known set of exported stills. Inspect structural
// chunks, never byte-search compressed pixels. A new export format needs review.
const pngHeader=Buffer.from('89504e470d0a1a0a','hex')
const pngChunks=new Set(['IHDR','PLTE','pHYs','sRGB','cHRM','gAMA','tRNS','IDAT','IEND'])
const webpChunks=new Set(['VP8X','ALPH','VP8 ','VP8L'])

function still(b,png){
  let offset=png?8:12,pixels=false
  if(png?!b.subarray(0,8).equals(pngHeader):b.length<12||b.toString('latin1',0,4)!=='RIFF'||
      b.toString('latin1',8,12)!=='WEBP'||b.readUInt32LE(4)!==b.length-8)return false
  while(offset+8<=b.length){
    const length=png?b.readUInt32BE(offset):b.readUInt32LE(offset+4)
    const start=offset+(png?4:0)
    const name=b.toString('latin1',start,start+4)
    if(png){
      if(!pngChunks.has(name)||(name==='IHDR')!==(offset===8))return false
      if(name==='IHDR'&&length!==13)return false
      if(name==='IEND')return pixels&&length===0&&offset+12===b.length
      if(name==='IDAT'&&length)pixels=true
    }else{
      if(!webpChunks.has(name)||pixels)return false
      if(name==='VP8X'&&(offset!==12||length!==10))return false
      if((name==='VP8 '||name==='VP8L')&&length)pixels=true
    }
    offset+=length+(png?12:8+length%2)
  }
  return !png&&pixels&&offset===b.length
}

export function validImage(name,b){
  if(/\.png$/i.test(name))return still(b,true)
  if(/\.webp$/i.test(name))return still(b,false)
  if(!/\.ico$/i.test(name)||b.length<22||b.readUInt32LE(0)!==65536)return false
  const count=b.readUInt16LE(4)
  let end=6+count*16
  if(!count||end>b.length)return false
  for(let i=0;i<count;i++){
    const length=b.readUInt32LE(14+16*i),start=b.readUInt32LE(18+16*i)
    if(start!==end||start+length>b.length||!still(b.subarray(start,start+length),true))return false
    end=start+length
  }
  return end===b.length
}
