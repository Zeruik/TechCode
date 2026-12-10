import fs from 'node:fs'
import {randomBytes} from 'node:crypto'
import {inside} from './paths.mjs'
import {privateID} from './wallpapers.mjs'
import {dimensions,safeArea,strippedPNG,wallMaxBytes,wallMaxEdge} from './wall-image.mjs'

// Only serve the current sanitized image. No arbitrary file URLs or paths from preferences.
const filename=id=>'local-wall-'+id+'.webp'

function validate(input){
  if(!(input instanceof Uint8Array)||input.byteLength>wallMaxBytes||input.byteLength<20)throw Error('图片格式或大小不支持。')
  const bytes=Buffer.from(input.buffer,input.byteOffset,input.byteLength)
  const size=dimensions(bytes)
  if(!safeArea(...size)||Math.max(...size)>wallMaxEdge)throw Error('图片格式或大小不支持。')
  if(bytes[0]===137){
    strippedPNG(bytes,true)
    return {bytes,type:'image/png'}
  }
  if(bytes.toString('ascii',0,4)!=='RIFF'||bytes.toString('ascii',8,12)!=='WEBP'||
     bytes.readUInt32LE(4)+8!==bytes.length)throw Error('图片格式或大小不支持。')
  let i=12,image=false
  while(i+8<=bytes.length){
    const chunk=bytes.toString('ascii',i,i+4),n=bytes.readUInt32LE(i+4)
    if(!['VP8X','ALPH','VP8 ','VP8L'].includes(chunk))throw Error('图片格式或大小不支持。')
    if(chunk==='VP8 '||chunk==='VP8L'){if(image)throw Error();image=true}
    i+=8+n+(n%2)
  }
  if(!image||i!==bytes.length)throw Error('图片格式或大小不支持。')
  return {bytes,type:'image/webp'}
}
export function privatePicture(dir,id,name){
  try{
    if(!privateID(id)||name!==filename(id))throw Error()
    const file=inside(dir,name)
    if(fs.statSync(file).size>wallMaxBytes)throw Error()
    const image=validate(fs.readFileSync(file))
    return new Response(image.bytes,{headers:{'Content-Type':image.type,'X-Content-Type-Options':'nosniff','Cache-Control':'no-store'}})
  }catch{return new Response(null,{status:404})}
}
export function changePicture(dir,store,bytes){
  const prior=store.prefs.privateWall
  const old=privateID(prior)&&inside(dir,filename(prior),true)
  if(bytes===null){
    if(old&&fs.existsSync(old))fs.unlinkSync(old)
    store.change({privateWall:null,...(store.prefs.wallpaper==='private'?{wallpaper:'off'}:{})})
    return
  }
  const id=randomBytes(16).toString('hex'),file=inside(dir,filename(id),true)
  fs.writeFileSync(file,validate(bytes).bytes,{flag:'wx',mode:0o600})
  try{store.change({privateWall:id,wallpaper:'private'})}
  catch(e){fs.unlinkSync(file);throw e}
  if(old&&fs.existsSync(old))fs.unlinkSync(old)
}
