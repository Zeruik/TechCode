// Opt-in real Windows GUI. Only the generated fixture can be bound.
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {bridge,Computer} from '../src/desktop.mjs'
import {launchControlFixture} from './controls-windows.mjs'

if(process.platform==='win32'){
  const fixture=await launchControlFixture()
  const scope={chat:null,mode:'review',access:'full',model:'test',provider:'local',project:'fixture'}
  const ctx={...scope,id:'turn',chatId:'sample',allowFull:()=>true,signal:new AbortController().signal}
  try{
    for(const change of ['state','swap','rename','replace','title','popup','move','covered','disabled']){
      if(change!=='state')await fixture.reopen()
      const client=new Computer({register:()=>true,unregister(){}},()=>{},()=>{},lost=>{
        const helper=bridge(lost)
        return {stop:helper.stop,run:async (args,stamp)=>{
          const data=await helper.run(args,stamp)
          if(args.op!=='list')return data
          return data.filter(row=>row.process===fixture.pid&&row.label===fixture.label)
        }}
      })
      try{
        const rows=await client.list()
        assert.equal(rows.length,1)
        await client.select({id:rows[0].id,auto:true},scope,()=>true)
        const link=client.link
        client.attach(link,{id:'sample',turns:[{id:'turn'}]})
        const act=args=>client.control(ctx,args,async(q,t,auto)=>{assert.ok(auto);return true})
        const image=await act({op:'see'})
        assert.ok(image.jpeg)
        const {width,height}=link.frame
        await fixture.change(change)
        await wait(110)
        const input={op:'click',x:Math.round(width*83/320),y:Math.round(height*56/190)}
        if(change==='state')await act(input)
        else await assert.rejects(act(input),/变化|遮挡|已失效|改变/)
        await wait(105)
        const {clicks,rejected}=await fixture.state()
        assert.equal(clicks,Number(change==='state'),change)
        assert.equal(rejected,0,change+' hit the decoy')
        console.log(change,'target',clicks,'decoy',rejected)
      }finally{client.stop()}
    }
  }finally{await fixture.close()}
}else console.log('SKIP interactive Windows desktop required')
