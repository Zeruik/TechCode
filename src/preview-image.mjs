// The phone picker and the Office preview have different bounds. Read the
// frame dimensions before asking Chromium to allocate the decoded image.
export function jpegFrame(bytes){
  if(!Buffer.isBuffer(bytes)||bytes.length<20||bytes.readUInt16BE(0)!==0xffd8||
    bytes.readUInt16BE(bytes.length-2)!==0xffd9)return
  let frame
  for(let i=2;i+4<bytes.length;){
    if(bytes[i++]!==0xff)return
    while(bytes[i]===0xff)i++
    if(i+3>=bytes.length)return
    const type=bytes[i++],length=bytes.readUInt16BE(i)
    if(length<2||i+length>=bytes.length-2)return
    if(type===0xda)return length>=8&&length===6+2*bytes[i+2]?frame:undefined
    if(type===0xc0||type===0xc2){
      if(frame||length<11||bytes[i+2]!==8||length!==8+3*bytes[i+7])return
      const height=bytes.readUInt16BE(i+3),width=bytes.readUInt16BE(i+5)
      if(!height||!width)return
      frame={width,height}
    }else if(![0xc4,0xdb,0xdd,0xfe].includes(type)&&(type<0xe0||type>0xef))return
    i+=length
  }
}

const png=Buffer.from('89504e470d0a1a0a0000000d49484452','hex')
const fits=({width:w,height:h})=>w>0&&h>0&&w<=6000&&h<=6000&&w*h<=12000000
// Call only for visible, unmasked page objects. Emit a bounded JPEG preview,
// without the original metadata. The original never goes into this response.
export function slideThumbnail(bytes,nativeImage,detail=false){
  if(!Buffer.isBuffer(bytes)||bytes.length<33||bytes.length>6*1024*1024)return
  const frame=bytes.subarray(0,16).equals(png)
    ?{width:bytes.readUInt32BE(16),height:bytes.readUInt32BE(20)}
    :jpegFrame(bytes)
  if(!frame||!fits(frame))return
  try{
    const img=nativeImage.createFromBuffer(bytes)
    if(img.isEmpty())return
    const size=img.getSize()
    if(!fits(size))return
    const {width,height}=size
    // A single reviewed picture has the page budget to itself. Never add
    // eight large thumbnails to a page or return the original JPEG.
    const sizes=detail?[[512,360,80],[352,248,75],[128,92,67]]:[[128,92,67]]
    for(const [w,h,q] of sizes){
      const scale=Math.min(1,w/width,h/height)
      const data=img.resize({width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale))}).toJPEG(q)
      if(data.length&&data.length<=(detail?65536:9200))return 'data:image/jpeg;base64,'+data.toString('base64')
    }
  }catch{/* Keep the object addressable when the image cannot be decoded. */}
}
