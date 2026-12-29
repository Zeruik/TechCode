// An ordinary desktop scheduler in a separate process. All service and model
// endpoints in the harness are synthetic, private to this test directory.
import {join} from 'node:path'
import {Store} from '../src/store.mjs'
import {Scheduler} from '../src/jobs.mjs'
import {environment} from '../src/actions.mjs'
import {discover,selectExtensions} from '../src/extensions.mjs'
import {ExtensionReview,trustKey} from '../src/extension-review.mjs'
import {reconcilePlugin,stopPluginWait} from '../src/mcp-host.mjs'

export function host(root,{request,effort,profile='data'}={}){
  const project=join(root,'project')
  const store=new Store(join(root,profile),project)
  const scan=()=>discover(project,[],join(root,'home'))
  const review=new ExtensionReview()
  const permitted=row=>review.permitted(store.prefs,row)
  const events=[],asks=[]
  const scheduler=new Scheduler(store,e=>{
    if(e.type!=='turn'||!e.pending.length)return
    for(const q of e.pending){
      if(asks.includes(q.callId))continue
      asks.push(q.callId)
      queueMicrotask(()=>scheduler.permission(e.chatId,e.turn.id,q.callId,
        /^mcp__tc[a-f0-9]{8}__renderOne$/.test(q.tool)&&asks.length===1))
    }
  },request)
  scheduler.runtime={discover:scan,skillOptions:(_,row)=>({permitted:permitted(row)}),skillCatalog:()=>[]}
  const conversation=()=>store.get(store.prefs.chat)
  function select(model,localService){
    store.select('local',model)
    store.change({mode:'review',access:'ask',localService,extTrust:[trustKey(store.prefs,scan()[0].id)]})
  }
  async function launch(prompt,withPlugin=true){
    const list=scan()
    const attachments=selectExtensions(list,withPlugin?[list[0].id]:[],'review')
    const chat=store.begin(prompt,[],{access:store.prefs.access,extensions:attachments.extensions,effort})
    scheduler.enqueue(chat,'',attachments)
    const job=scheduler.get(chat.id).job
    await job.done
    return conversation()
  }
  const check=async(action='get',options={})=>{
    const chat=conversation(),t=chat.turns.find(t=>t.items.some(i=>i.mcpTask))
    const item=t.items.find(i=>i.mcpTask)
    const a={action,chat:chat.id,turn:t.id,call:item.id,revision:item.mcpTask.revision,waitId:options.waitId}
    if(action==='stopWaiting')return stopPluginWait(store,a)
    const changed=await reconcilePlugin({store,scan,a,permitted,current:()=>!scheduler.get(chat.id),
      confirm:async data=>{events.push(data.action);return true},answer:async()=>false,env:environment(),
      signal:AbortSignal.timeout(15000),...options})
    return changed
  }
  const summary=()=>{
    const chat=conversation(),turn=chat.turns[0],item=turn.items.find(i=>i.mcpTask)
    const mark=item?.mcpTask
    return {status:turn.status,unknown:!!turn.runNeedsReview,state:mark?.status,identified:mark?.identified,
      checked:mark?.checked,lookupFailed:mark?.lookupFailed,receipt:mark?.receipt,cancel:mark?.cancel,update:mark?.update,response:item?.text,
      operation:item?.id,turns:chat.turns.length,queue:chat.followups?.length||0,paused:!!chat.paused,
      latest:chat.turns.at(-1).status,requests:asks.length,approvals:events,error:turn.error}
  }
  return {store,scheduler,scan,conversation,select,launch,check,summary,events,asks,close:()=>store.ledger?.close()}
}
