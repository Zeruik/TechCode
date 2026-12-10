import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import {privatePicture,changePicture} from '../src/private-wall.mjs'
import {dimensions,safeArea} from '../src/wall-image.mjs'
import {surfaceLevel,privateID,artStyle} from '../src/wallpapers.mjs'

test('custom wallpapers only serve the current normalized WebP in the private profile',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'techcode-wall-')),store={prefs:{},change(v){Object.assign(this.prefs,v)}}
  try{
    const raster=()=>sharp({create:{width:56,height:40,channels:4,background:'#af408080'}})
    const image=await raster().webp().toBuffer()
    for(const format of ['jpeg','png','webp'])assert.deepEqual(dimensions(await raster()[format]().toBuffer()),[56,40])
    assert(!safeArea(50000,40000))
    changePicture(dir,store,image)
    const {privateWall:id,wallpaper}=store.prefs
    assert(privateID(id));assert.equal(wallpaper,'private')
    const name='local-wall-'+id+'.webp'
    assert.equal(privatePicture(dir,id,'../'+name).status,404)
    assert.equal(privatePicture(dir,'missing',name).status,404)
    assert.deepEqual(Buffer.from(await privatePicture(dir,id,name).arrayBuffer()),image)
    const tagged=await raster().withExif({IFD0:{Copyright:'private fixture'}}).webp().toBuffer()
    assert.throws(()=>changePicture(dir,store,tagged))
    assert.throws(()=>changePicture(dir,store,image.subarray(0,20)))
    assert.throws(()=>changePicture(dir,store,new Uint8Array(20971521)))
    assert.equal(store.prefs.privateWall,id)
    changePicture(dir,store,image)
    assert.notEqual(store.prefs.privateWall,id)
    assert(!fs.existsSync(path.join(dir,name)))
    changePicture(dir,store,null)
    assert.deepEqual(fs.readdirSync(dir),[])
    assert.equal(store.prefs.wallpaper,'off')
    assert.equal(artStyle('private',false,'invalid')['--wall-art'],undefined)
    assert.equal(surfaceLevel('left',null),60);assert.equal(surfaceLevel('cards',1),80)
    assert.equal(surfaceLevel('right',50),50)
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
})

test('clean PNG wallpapers are served as PNG and reject metadata without replacing the existing picture',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'techcode-wall-png-')),store={prefs:{},change(v){Object.assign(this.prefs,v)}}
  try{
    const raster=()=>sharp({create:{width:120,height:84,channels:3,background:'#af4080'}})
    const original=await raster().png().toBuffer()
    const tagged=await raster().withExif({IFD0:{Copyright:'private fixture'}}).png().toBuffer()
    const {strippedPNG}=await import('../src/wall-image.mjs')
    const sanitized=strippedPNG(original)
    changePicture(dir,store,sanitized)
    const {privateWall:id}=store.prefs,name='local-wall-'+id+'.webp'
    const response=privatePicture(dir,id,name)
    assert.equal(response.headers.get('content-type'),'image/png')
    assert.deepEqual(Buffer.from(await response.arrayBuffer()),Buffer.from(sanitized))
    assert.throws(()=>changePicture(dir,store,tagged))
    assert.throws(()=>changePicture(dir,store,sanitized.subarray(0,-12)))
    assert.equal(store.prefs.privateWall,id)
    changePicture(dir,store,null)
    assert.deepEqual(fs.readdirSync(dir),[])
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
})