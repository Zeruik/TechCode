const be=(b,p)=>b[p]*256+b[p+1],le3=(b,p)=>b[p]+b[p+1]*256+b[p+2]*65536
const str=(b,p)=>String.fromCharCode(...b.subarray(p,p+4))
export function dimensions(b){
  if(b.length<24)return []
  const v=new DataView(b.buffer,b.byteOffset,b.byteLength)
  if(str(b,0)==='\x89PNG'&&str(b,12)==='IHDR')return [v.getUint32(16),v.getUint32(20)]
  if(str(b,0)==='RIFF'&&str(b,8)==='WEBP'){
    const chunk=str(b,12)
    if(chunk==='VP8X'&&b.length>=30)return [le3(b,24)+1,le3(b,27)+1]
    if(chunk==='VP8L'&&b[20]===47&&b.length>=25)return [(v.getUint32(21,true)&16383)+1,((v.getUint32(21,true)>>>14)&16383)+1]
    if(chunk==='VP8 '&&b.length>=30&&le3(b,23)===0x2a019d)return [v.getUint16(26,true)&16383,v.getUint16(28,true)&16383]
  }
  if(be(b,0)===0xffd8){
    let p=2
    while(p+9<b.length&&b[p]===255){
      while(b[p]===255)p++
      const tag=b[p++],len=be(b,p)
      if(tag>=192&&tag<=207&&![196,200,204].includes(tag))return [be(b,p+5),be(b,p+3)]
      if(len<2||tag===218||tag===217)break
      p+=len
    }
  }
  return []
}
export const safeArea=(w,h)=>w>0&&h>0&&w<=32768&&h<=32768&&w*h<=50000000
// Chromium may add a standard ICC profile when exporting the clean canvas.
export function strippedWebP(b){
  const v=new DataView(b.buffer,b.byteOffset,b.byteLength),parts=[b.subarray(0,12)]
  let i=12,size=12
  while(i+8<=b.length){
    const name=str(b,i),n=v.getUint32(i+4,true),end=i+8+n+(n%2)
    if(end>b.length)throw Error()
    if(['VP8X','ALPH','VP8 ','VP8L'].includes(name)){
      const block=b.slice(i,end)
      if(name==='VP8X')block[8]&=16
      parts.push(block);size+=block.length
    }
    i=end
  }
  const out=new Uint8Array(size);let pos=0
  for(const part of parts){out.set(part,pos);pos+=part.length}
  new DataView(out.buffer).setUint32(4,size-8,true)
  return out
}

export const wallMaxBytes=20*1024*1024
export const wallMaxEdge=6144
const pngTypes=new Set(['IHDR','PLTE','tRNS','IDAT','IEND'])
// Keep only standalone raster chunks from a clean canvas. Each chunk has its
// own CRC, so dropping a metadata chunk does not invalidate the image data.
export function strippedPNG(b,strict=false){
  if(b.length<33||String.fromCharCode(...b.subarray(0,8))!=='\x89PNG\r\n\x1a\n')throw Error()
  const v=new DataView(b.buffer,b.byteOffset,b.byteLength),parts=[b.subarray(0,8)]
  let i=8,hasData=false,ended=false,size=8
  while(i+12<=b.length&&!ended){
    const n=v.getUint32(i),name=str(b,i+4),end=i+n+12
    if(end>b.length||i===8&&(name!=='IHDR'||n!==13)||i!==8&&name==='IHDR')throw Error()
    if(name==='IDAT')hasData=true
    if(name==='IEND'){if(n!==0)throw Error();ended=true}
    if(pngTypes.has(name)){
      parts.push(b.subarray(i,end));size+=end-i
    }else if(strict)throw Error()
    i=end
  }
  if(!hasData||!ended||i!==b.length)throw Error()
  if(strict)return b
  const out=new Uint8Array(size);let pos=0
  for(const part of parts){out.set(part,pos);pos+=part.length}
  return out
}