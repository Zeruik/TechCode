// Run after node companion/build.mjs. Pass the personal HTTPS origin to
// verify deployment without a session or pairing request.
import {Miniflare} from 'miniflare'
import {chromium,webkit,devices} from 'playwright-core'
import {strict as assert} from 'node:assert'
import sharp from 'sharp'
import fs from 'node:fs'

const remote=process.argv[2]
if(remote)assert.match(remote,/^https:\/\/techcode-link-[0-9a-f]{12}\.[\w-]+\.workers\.dev$/)
const mf=remote?null:new Miniflare({modules:true,scriptPath:process.env.COMPLETE_BUNDLE?'companion/.cloudflare/output/v1/workers/default/bundle/index.js':'build/companion/worker.mjs',
  compatibilityDate:'2026-05-01',durableObjects:{LINKS:{className:'Link',useSQLite:true}},bindings:{HOST_PUBLIC_ID:'0'.repeat(64)},host:'127.0.0.1'})
const origin=remote||(await mf.ready).origin
fs.mkdirSync('qa',{recursive:true})
async function smoke(ios){
  const browser=await (ios?webkit.launch():chromium.launch({channel:'msedge'}))
  try{
    const p=await browser.newPage({...devices[ios?'iPhone 13':'Pixel 7'],deviceScaleFactor:1,locale:'zh-CN',colorScheme:ios?'light':'dark'})
    const label=(remote?'live-':'test-')+(ios?'iphone':'android')
    const errors=[]
    p.on('pageerror',e=>errors.push(e.message))
    p.on('request',r=>{if(!r.url().startsWith(origin+'/')||r.url().includes('#'))errors.push('unexpected request origin or fragment')})
    p.on('websocket',()=>errors.push('unexpected pairing request'))
    p.setDefaultTimeout(17000)
    const response=await p.goto(origin)
    assert.equal(response.status(),200)
    assert.equal(response.headers()['referrer-policy'],'no-referrer')
    const get=async path=>{
      const r=await p.request.get(origin+path)
      assert.equal(r.status(),200,path)
      return r
    }
    const mfURL=await p.locator('link[rel=manifest]').getAttribute('href')
    const manifest=await (await get(mfURL)).json()
    assert.equal(manifest.start_url,'/')
    assert.equal(manifest.scope,'/')
    assert.equal(manifest.display,'standalone')
    assert(manifest.icons.some(i=>i.sizes==='192x192'))
    assert(manifest.icons.some(i=>i.sizes==='512x512'&&i.purpose==='maskable'))
    const apple=await p.locator('link[rel=apple-touch-icon]').getAttribute('href')
    for(const icon of [...manifest.icons,{src:apple,sizes:'180x180'}]){
      const {width,height}=await sharp(await (await get(icon.src)).body()).metadata()
      assert.equal(width+'x'+height,icon.sizes)
    }
    assert((await (await get('/notice')).text()).includes('Apache License'))
    await p.locator('#install').click()
    await p.locator('#installGuide[open]').waitFor()
    await p.locator('#installGuide [data-close]').click()
    await p.locator('#paste').click()
    await p.locator('#pairLink').fill('https://invalid.example/#phone.invalid')
    await p.locator('#pairConfirm').click()
    await p.locator('#error').filter({hasText:'当前站点'}).waitFor()
    await p.reload()
    await p.locator('#choose').waitFor()
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    await p.screenshot({path:'qa/'+label+'-entry.png'})
    assert.deepEqual(errors,[])
    if(!ios){
      await p.waitForFunction(()=>!!navigator.serviceWorker?.controller)
      assert.deepEqual(await p.evaluate(()=>caches.keys()),[])
      await p.context().setOffline(true)
      await p.reload({waitUntil:'domcontentloaded'})
      await p.getByText('手机暂时离线').waitFor()
      assert.equal(await p.locator('#pairLink').count(),0)
      await p.context().setOffline(false)
      await p.locator('a[href="/"]').click()
      await p.locator('#choose').waitFor()
    }
    console.log(label,'manifest, icons, pairing guards and layout OK',ios?'':'offline and recovery OK')
  }finally{await browser.close()}
}
try{await smoke(true);await smoke(false)}finally{await mf?.dispose()}
