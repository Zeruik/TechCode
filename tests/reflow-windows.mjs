// Interactive opt-in. Exercise the shipping bridge with a disposable WinForms
// window. Both the title and OS process must match. Do not log the desktop.
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {pathToFileURL} from 'node:url'
import {Computer,bridge} from '../src/desktop.mjs'
import {launchControlFixture} from './controls-windows.mjs'

const changes=['state','swap','move','screen','ambiguous','duplicate','covered','popup','replace','rename','disabled','title','reopen','check','uncheck','satisfied','staleCheck']
const scope={chat:null,mode:'review',access:'auto',model:'test',provider:'local',project:'fixture'}
export async function reflowWindows(host,selected=changes){
  const f=await launchControlFixture()
  const outcomes=[]
  try{
    for(const change of selected){
      if(outcomes.length)await f.reopen()
      let delivered=0,receipts=0,loss=false,why,stage='setup'
      const keys=new Map()
      const client=new Computer({register:(name,cb)=>{keys.set(name,cb);return true},unregister:name=>keys.delete(name)},()=>{},()=>{},lost=>{
        const helper=bridge(()=>{loss=true;lost()})
        return {stop:helper.stop,run:async(cmd,stamp)=>{
          if(cmd.op==='activate')delivered++
          const result=await helper.run(cmd,stamp)
          if(cmd.op!=='list')return result
          assert.ok(Array.isArray(result))
          return result.filter(row=>row.process===f.pid&&row.label===f.label)
        }}
      })
      try{
        const rows=await client.list()
        assert.equal(rows.length,1)
        const displays=await client.monitors()
        if(change==='screen'&&displays.length<2){console.log('SKIP second display absent');continue}
        await client.standby(scope,()=>true)
        const link=client.link
        const checkbox=['check','uncheck','satisfied','staleCheck'].includes(change)
        const name=checkbox?'Include':'Increment'
        if(['satisfied','uncheck'].includes(change))await f.change('state-changed')
        const prompt='在「'+f.label+'」'+(checkbox?change==='uncheck'?'取消勾选':'勾选':'点击')+'「'+name+'」'
        await client.bindDesktop(link,prompt,()=>true,false,host?.getNativeWindowHandle().readUInt32LE(0).toString())
        assert.deepEqual(link.named?.buttons,[name])
        client.attach(link,{id:'sample',turns:[{id:'turn'}]})
        const ctx={...scope,id:'turn',chatId:'sample',allowNamed:()=>true,signal:new AbortController().signal}
        const act=args=>client.control(ctx,args,async(_question,_type,automatic)=>{assert.ok(automatic);return true})
        await act({op:'inspect'})
        const control=[...link.controls.values()].find(item=>item.name===name)
        assert.ok(control&&control.enabled&&control.actionable,'Target must be actionable before the change')
        assert.equal((await f.state()).clicks,0)
        stage='changed'
        if(change==='reopen')await f.reopen()
        else if(change==='staleCheck')await f.change('state-changed')
        else if(!checkbox)await f.change(change)
        await wait(145)
        stage='action'
        try{if(!link.consumed.size)await act({op:'activate',ref:control.ref})}
        catch(e){why=e.message}
        receipts=link.named.receipts?.length||0
        stage='readback'
        await wait(140)
        const {clicks,rejected,ticked}=await f.state()
        if(checkbox){
          assert.equal(clicks,0)
          assert.equal(ticked,change!=='uncheck')
          assert.equal(receipts,change==='staleCheck'?0:1)
          assert.equal(delivered,change==='satisfied'?0:1)
        }
        outcomes.push({change,clicks,ticked,rejected,receipts,delivered,loss,why})
        console.log(JSON.stringify(outcomes.at(-1)))
        assert.ok(delivered<=1)
        assert.ok(clicks<=1)
        assert.equal(rejected,0)
      }catch(e){
        console.error(change,stage,e.message);throw e
      }finally{client.stop();assert.equal(keys.size,0)}
    }
  }finally{await f.close()}
  for(const row of outcomes){
    if(['check','uncheck','satisfied','staleCheck'].includes(row.change))continue
    const allowed=['state','swap','move','screen'].includes(row.change)
    assert.equal(row.clicks,Number(allowed),'physical count '+row.change)
    assert.equal(row.receipts,row.clicks,'receipt count '+row.change)
    if(!allowed)assert.ok(row.why,'unexplained rejection: '+row.change)
  }
  return outcomes
}
if(import.meta.url===pathToFileURL(process.argv[1]).href){
  if(process.platform==='win32'){
    const requested=process.argv.slice(2)
    assert.ok(requested.every(c=>changes.includes(c)))
    await reflowWindows(undefined,requested.length?requested:changes)
  }else console.log('SKIP requires an interactive Windows desktop')
}
