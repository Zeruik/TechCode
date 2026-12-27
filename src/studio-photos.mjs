import {jpegFrame} from './preview-image.mjs'
import {sha} from './office-parts.mjs'

const invalid=()=>Error('有一张配图无法安全读取。请重新选择清晰的 JPG 或 PNG，文件未生成。')
const safe=frame=>frame&&frame.width>0&&frame.height>0&&frame.width<=6000&&frame.height<=6000&&frame.width*frame.height<=12000000

// Use only a supplied desktop attachment. No model-selected path, implicit
// file read, external image request or original EXIF is used in the output.
export function prepareStudioPhoto(image,nativeImage){
  if(typeof image!=='string'||!image.length||image.length>10*1024*1024)throw invalid()
  const source=Buffer.from(image,'base64')
  if(!safe(jpegFrame(source)))throw invalid()
  let data
  try{
    const pic=nativeImage.createFromBuffer(source)
    const size=pic.getSize()
    if(pic.isEmpty()||!safe(size))throw invalid()
    const scale=Math.min(1,1600/Math.max(size.width,size.height),Math.sqrt(1500000/(size.width*size.height)))
    const photo=scale===1?pic:pic.resize({width:Math.max(1,Math.round(size.width*scale)),height:Math.max(1,Math.round(size.height*scale)),quality:'best'})
    data=photo.toJPEG(92)
  }catch{throw invalid()}
  const frame=jpegFrame(data)
  if(!safe(frame)||data.length>2*1024*1024||frame.width*frame.height>1510000)throw invalid()
  return {...frame,data,digest:sha(data)}
}
export function placePhotos(c,brief){
  if(!brief.photos)return []
  const input=c.mediaInput.filter(m=>m.image)
  if(!c.preparePhoto||input.length!==brief.photos||input.length>brief.count)throw invalid()
  let size=0
  return input.map(({image},i)=>{
    c.signal.throwIfAborted()
    const photo=c.preparePhoto(image)
    if((size+=photo.data.length)>8*1024*1024)throw Error('配图过大，请减少图片数量。')
    const page=input.length===1?1:1+Math.round(i*(brief.count-1)/(input.length-1))
    return {...photo,page}
  })
}
export function photoNote(photos){
  return photos?.length?'\n\n本机配图（按选择顺序）\n'+photos.map((p,i)=>
    '图 '+(i+1)+' → 第 '+p.page+' 页 · '+p.width+' × '+p.height+' · '+p.digest.slice(0,12)).join('\n'):''
}
