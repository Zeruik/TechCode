import assert from 'node:assert/strict'
import test from 'node:test'
import sharp from 'sharp'
import {boundedPhoto} from '../src/mobile-attachments.mjs'
import {slideThumbnail} from '../src/preview-image.mjs'

const image=(width,height)=>sharp({create:{width,height,channels:3,background:'#c53823'}})
function fakeImage(){
  const calls=[]
  const mock={createFromBuffer(){
    calls.push('decode')
    return {isEmpty:()=>false,getSize:()=>({width:1586,height:992}),
      resize:size=>{calls.push(size);return {toJPEG:()=>Buffer.from([255,216,255,217])}}}
  }}
  return {mock,calls}
}
const pickerPhoto=await image(1536,72).jpeg().toBuffer()
for(const progressive of [false,true]){
  test('an embedded 1586 × 992 JPEG can be reviewed without changing Android photo limits '+progressive,async()=>{
    const bytes=await image(1586,992).jpeg({progressive}).toBuffer()
    const {calls,mock}=fakeImage()
    assert.throws(()=>boundedPhoto(bytes),/Invalid phone attachment/)
    assert.match(slideThumbnail(bytes,mock),/^data:image\/jpeg;base64,/)
    assert.deepEqual(calls,['decode',{width:128,height:80}])
    assert.doesNotThrow(()=>boundedPhoto(pickerPhoto))
  })
}
test('reject an excessive decoded area, other JPEG frames and truncated data before calling a native decoder',async()=>{
  const small=await image(180,120).jpeg().toBuffer()
  const frame=small.indexOf(Buffer.from([255,192]))
  assert.ok(frame>0)
  const attack=(w,h,sof=192)=>{
    const x=Buffer.from(small)
    x[frame+1]=sof
    x.writeUInt16BE(w,frame+7);x.writeUInt16BE(h,frame+5)
    return x
  }
  const png=await image(10,10).png().toBuffer()
  const magic=Buffer.from(png);magic[7]=0
  png.writeUInt32BE(5000,16);png.writeUInt32BE(3000,20)
  const {mock,calls}=fakeImage()
  for(const b of [attack(6001,1),attack(6000,2001),attack(4000,0),attack(625,300,195),
    Buffer.concat([small.subarray(0,frame+19),small.subarray(frame)]),small.subarray(0,-2),png,magic,Buffer.alloc(7000000)]){
    assert.equal(slideThumbnail(b,mock),undefined)
    assert.throws(()=>boundedPhoto(b))
  }
  assert.equal(calls.length,0)
})
test('a pinned review gets one sharper image with a hard byte limit and a smaller fallback',()=>{
  const attempts=[]
  const service={createFromBuffer:()=>({isEmpty:()=>false,getSize:()=>({width:1586,height:992}),
    resize:({width,height})=>({toJPEG:quality=>{
      attempts.push([width,height,quality])
      return Buffer.alloc(width>400?65537:49000)
    }})})}
  const preview=slideThumbnail(pickerPhoto,service,true)
  assert.deepEqual(attempts,[[512,320,80],[352,220,75]])
  assert.equal(Buffer.from(preview.split(',')[1],'base64').length,49000)
  attempts.length=0
  assert.equal(slideThumbnail(pickerPhoto,service),undefined)
  assert.deepEqual(attempts,[[128,80,67]])
})
test('omit oversized encoded output and failed native decodes',()=>{
  assert.equal(slideThumbnail(pickerPhoto,{createFromBuffer(){throw Error()}}),undefined)
  assert.equal(slideThumbnail(pickerPhoto,{createFromBuffer:()=>({isEmpty:()=>false,getSize:()=>({width:1536,height:72}),
    resize:()=>({toJPEG:()=>Buffer.alloc(9201)})})}),undefined)
})
