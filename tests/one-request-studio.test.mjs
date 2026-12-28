import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {createServer} from 'node:http'
import {runAgent} from '../src/framework.mjs'
import {studioBrief} from '../src/studio-brief.mjs'
import {storyTopic,storyIssue,storyParts,localWritingSpec,formatLocalSlide} from '../src/studio-copy.mjs'
import {readStudioSlides} from '../src/studio-verify.mjs'
import {slideBoard,wrap} from '../src/studio-layout.mjs'
import {sha,unpack} from '../src/office-parts.mjs'
import {inspectOffice} from '../src/office-intent.mjs'
import {designedPage} from '../src/create-office.mjs'
import {prepareStudioPhoto} from '../src/studio-photos.mjs'
import {narrateStory,chooseNarration,readingTime} from '../src/studio-audio.mjs'
import {illustration} from '../src/studio-art.mjs'
import {residentStoryContext} from '../src/local-transport.mjs'

const prompt='帮我做个6页的PPT，给小学生讲种子怎样发芽。'
const titles=['一粒种子的旅行','遇见水','根先出发','向着太阳','长出真叶','画一画种子日记']
const slides=titles.map((title,i)=>({title,bullets:i&&i<5?['观察第'+i+'天的形状','画出一处变化']:['每天看一眼，记录新发现。']}))
const film='把刚才这份PPT做成一个18秒的竖屏视频。'
const video='帮我做一个15秒的竖屏短视频，讲树苗成长。'
const fakeMovie=()=>{const b=Buffer.alloc(512);b.write('ftyp',4);return b} // Host I/O tests only, no codec here.
function studio(t,options={}){
  const project=fs.mkdtempSync(path.join(os.tmpdir(),'tc-studio-'))
  t.after(()=>fs.rmSync(project,{recursive:true,force:true}))
  const requests=[],events=[],approvals=[],renders=[]
  let respond=()=>({slides})
  const run=async(what=prompt,opts={})=>{
    const access=opts.access??'auto'
    return runAgent({project,controller:new AbortController(),prompt:what,mode:'review',
      provider:'openai',model:'gpt-6.2-astra',effort:'high',key:'sk-'+'G'.repeat(36),
      emit:e=>events.push(e),ask:async q=>{approvals.push(q);return false},
      liveAccess:v=>v===access,allowWrite:()=>access==='auto',allowAssist:()=>access==='assist',
      allowFull:()=>access==='full',access,readOnly:()=>false,
      request:async(url,{body})=>{
        requests.push(JSON.parse(body))
        const content=[{type:'output_text',text:JSON.stringify(respond(requests.length))}]
        return new Response('data: '+JSON.stringify({type:'response.completed',response:{output:[{type:'message',content}]}})+'\n\n')
      },
      renderMovie:async(plan,signal,notify)=>{renders.push(plan);notify(0);return fakeMovie()},
      ...options,...opts})
  }
  const names=()=>fs.readdirSync(project)
  const deck=()=>{
    const item=events.find(e=>e.type==='tool'&&e.tool==='CreateOffice')
    const receipt=events.find(e=>e.type==='toolResult'&&e.callId===item.callId)
    return {status:'done',model:'gpt-6.2-astra',prompt,items:[{...item,...receipt,kind:'tool',done:true}]}
  }
  return {run,names,project,events,requests,renders,approvals,reply:f=>{respond=f},deck}
}

test('only fresh user requests with desktop write capability enter the one-request path',()=>{
  const accepts=(p,opts={})=>studioBrief({prompt:p,mode:'review',...opts})
  for(const x of [{mode:'read'},{readOnly:()=>true},{timer:{}},{chatOnly:true},{plan:true},{worker:{}},
    {goal:{}},{companion:true},{phonePlan:true},{editor:{}},{files:['clip.txt']},{retryNotes:'again'},
    {mediaInput:[{name:'x.png',image:true}]},{skills:['skill']},{computer:{matches:()=>true}},{hasInserts:()=>true}]){
    assert.equal(accepts(prompt,x),undefined)
  }
  for(const p of ['请做一份PPT大纲','不要做视频','教我做PPT','帮我制作PPT之前先问我','写代码生成 PPT',
    '做一段视频，发给李明','帮我做一份PPT，先给我看方案','做一个PPT和一个视频二选一','请制作 PPT，保存为 ../坏.pptx',
    '帮我做一个视频，照着原文件覆盖','帮我做PPT，读取项目里的文件','做一个视频脚本','make a video outline only']){
    assert.equal(accepts(p),undefined,p)
  }
  assert.equal(accepts('帮我做一份八页的垃圾分类PPT').count,8)
  assert.equal(accepts('请做一个一分钟横屏短片，讲述晚霞的来历').duration,60)
  assert.equal(accepts('帮我做一个90秒短视频普及交通安全').error?.includes('60'),true)
  assert.equal(accepts('做个PPT').missing,true)
  assert.deepEqual(accepts('做一个PPT和一个视频'),{format:'pptx',missing:true,companionFormat:'mp4'})
  assert.equal(accepts(video).portrait,true)
})

test('one short model request becomes editable verified pages and a local movie without another call',async t=>{
  const q=studio(t)
  await q.run()
  assert.equal(q.requests.length,1)
  assert.equal(q.requests[0].tools?.length??0,0)
  assert.equal(q.approvals.length,0)
  assert.deepEqual(q.names(),[titles[0]+'.pptx'])
  const prev=q.deck(),receipt=prev.items[0]
  assert.equal(receipt.verifiedSlides,slides.length)
  assert.deepEqual(readStudioSlides(q.project,receipt.summary,receipt.office),slides)
  assert.ok(new Set(slides.map((s,i)=>slideBoard(s,i,6,'field').layout)).size>=3)
  await q.run(film,{turns:[prev,{prompt:film}]})
  assert.equal(q.requests.length,1)
  assert.equal(q.approvals.length,0)
  assert.equal(q.names().length,2)
  assert.equal(q.renders[0].width,720)
  assert.equal(q.renders[0].frames,432)
  assert.deepEqual(q.renders[0].slides,slides)
  assert.equal(q.events.find(e=>e.video)?.video.frames,432)
})

test('only a valid model answer may produce one new local file, never a model-chosen path',async t=>{
  const q=studio(t)
  q.reply(n=>n===1?{slides:slides.slice(0,-1)}:{file_path:'../elsewhere.pptx',slides})
  await q.run()
  assert.equal(q.requests.length,2)
  assert.deepEqual(q.names(),[titles[0]+'.pptx'])
  const before=fs.readFileSync(path.join(q.project,q.names()[0]))
  await q.run()
  assert.deepEqual(q.names().sort(),[titles[0]+'-2.pptx',titles[0]+'.pptx'].sort())
  assert.deepEqual(fs.readFileSync(path.join(q.project,titles[0]+'.pptx')),before)
  const count=q.requests.length
  await assert.rejects(q.run(prompt+'保存为《'+titles[0]+'.pptx》。'),/已经存在/)
  assert.equal(q.requests.length,count)
  q.reply(()=>({slides:slides.map(()=>slides[0])}))
  await assert.rejects(q.run(),/重复/)
  assert.equal(q.requests.length,count+2)
  assert.equal(q.names().length,2)
})

test('denial, interruption, revocation or late drafts do not get movie bytes written',async t=>{
  const q=studio(t)
  q.reply(()=>({slides:slides.slice(0,4)}))
  await assert.rejects(q.run(video,{access:'ask'}),/取消/)
  assert.equal(q.approvals[0].tool,'CreateVideo')
  assert.equal(q.renders.length,0)
  const controller=new AbortController()
  await assert.rejects(q.run(video,{controller,renderMovie:async()=>{controller.abort();return fakeMovie()}}),{name:'AbortError'})
  let granted=true
  await assert.rejects(q.run(video,{allowWrite:()=>granted,renderMovie:async()=>{granted=false;return fakeMovie()}}),/权限/)
  let added=false
  await assert.rejects(q.run(video,{hasInserts:()=>added,renderMovie:async()=>{added=true;return fakeMovie()}}),/补充/)
  await assert.rejects(q.run(video,{renderMovie:async()=>Buffer.alloc(88)}),/格式/)
  assert.deepEqual(q.names(),[])
  assert.ok(!q.events.some(e=>e.video))
})

test('movie conversion only uses a matching receipt from the same active conversation, even after rendering',async t=>{
  const q=studio(t)
  await q.run()
  const prev=q.deck(),opts={turns:[prev,{prompt:film}]}
  for(const blocked of [{status:'stopped'},{omitMemory:true},{borrowed:true},{originProject:'legacy'},{companion:true},
    {model:'other'},{queued:true},{inserts:['follow']},{transferred:true},{worker:true},{timer:true}]){
    await assert.rejects(q.run(film,{turns:[{...prev,...blocked},{prompt:film}]}),/演示稿/)
  }
  const file=path.join(q.project,q.names()[0])
  const change=()=>{const bytes=fs.readFileSync(file);bytes[50]^=1;fs.writeFileSync(file,bytes)}
  await assert.rejects(q.run(film,{...opts,renderMovie:async()=>{change();return fakeMovie()}}),/变更/)
  await assert.rejects(q.run(film,opts),/变更/)
  assert.equal(q.requests.length,1)
  assert.deepEqual(q.names(),[titles[0]+'.pptx'])
})

test('the presentation writer receives exactly the selected pages and no unrestricted tools',async t=>{
  const q=studio(t)
  const p='根据这份PDF做6页PPT，讲种子的生长。'
  const pdf={name:'观察.pdf',pdfScope:'2',pdfHash:'a'.repeat(64),
    text:'[PDF 1 / 3]\nHIDDEN-61\n[PDF 2 / 3]\nFIELD-64 种子的旅行\n[PDF 3 / 3]\nHIDDEN-73'}
  await q.run(p,{mediaInput:[pdf]})
  const body=JSON.stringify(q.requests[0])
  assert.match(body,/FIELD-64/)
  assert.doesNotMatch(body,/HIDDEN/)
  assert.equal(q.requests[0].tools?.length||0,0)
  await assert.rejects(q.run(p,{mediaInput:[{...pdf,pdfScope:''}]}),/选择/)
  assert.equal(q.requests.length,1)
})

test('resident model reuse is limited to small isolated turns with auto tuning',async t=>{
  let probes=0
  const app=createServer((req,res)=>{
    probes++
    assert.equal(req.url,'/api/ps')
    assert.equal(req.method,'GET')
    res.end(JSON.stringify({models:[{model:'story:1b',size:2200000,details:{format:'gguf'},context_length:2048}]}))
  })
  await new Promise(ok=>app.listen(0,'127.0.0.1',ok))
  t.after(()=>app.close())
  const profile={kind:'ollama',model:'story:1b',tune:true,url:'http://127.0.0.1:'+app.address().port}
  const body={options:{num_ctx:8192},messages:[{role:'user',content:prompt}],model:profile.model,think:false,
    format:{properties:{slides:{maxItems:6}}}}
  const probe=(o={},p={})=>residentStoryContext({...profile,...p},{...body,...o},new AbortController().signal)
  assert.equal(await probe(),2048)
  assert.equal(await probe({format:{properties:{slides:{maxItems:8}}},messages:[{role:'user',content:'讲稿示例'.repeat(90)}]}),2048)
  assert.equal(await probe({messages:[{content:'大的报告'.repeat(500)}]}),8192)
  assert.equal(await probe({think:true}),8192)
  assert.equal(await probe({tools:[{}]}),8192)
  assert.equal(await probe({},{layers:0}),8192)
  assert.equal(await probe({},{tune:false}),8192)
  assert.equal(probes,3)
  assert.equal(body.options.num_ctx,8192)
})

test('a missing subject binds at most one immediate reply, with no stale write permission',async t=>{
  const q=studio(t),model='gpt-6.2-astra'
  const first={id:'a',prompt:'帮我做个PPT',status:'done',mode:'review',access:'auto',at:1000,model}
  await q.run(first.prompt)
  assert.equal(q.requests.length,0)
  assert.equal(q.events.filter(e=>e.type==='studioQuestion').length,1)
  const prev={...first,studioQuestion:true},reply={prompt:'主题是种子发芽，给小学生讲。',at:2000,id:'b',model,mode:'review',access:'auto'}
  const ctx={...reply,turns:[prev,reply]}
  for(const p of ['你好','先不做了','算了','你是谁','谢谢','先问我','换个问题','可以吗','打开应用','明天天气怎么样','你能做啥呀']){
    assert.equal(studioBrief({...ctx,prompt:p}),undefined,p)
  }
  for(const opts of [{queued:true},{access:'ask'},{at:9000000},{model:'other'},{turns:[first,reply]},
    ...['timer','borrowed','transferred','originProject','omitMemory','companion'].map(k=>({turns:[{...prev,[k]:true},reply]}))]){
    assert.equal(studioBrief({...ctx,...opts}),undefined,JSON.stringify(opts))
  }
  assert.equal(studioBrief({...ctx,prompt:'种子发芽'}).format,'pptx')
  await q.run(reply.prompt,ctx)
  assert.equal(q.requests.length,1)
  assert.match(JSON.stringify(q.requests),/种子发芽/)
  assert.equal(q.approvals.length,0)
  assert.deepEqual(q.names(),[titles[0]+'.pptx'])
})

test('an explicit previous-answer conversion gets only the last visible reply, not execution details',async t=>{
  const q=studio(t)
  const prior={status:'done',model:'gpt-6.2-astra',prompt:'INTERNAL-OLD',items:[
    {kind:'tool',text:'INTERNAL-EVIDENCE'},{kind:'text',content:'种子的生长过程 FIELD-7311'}]}
  const ask='把你刚才的回复做成6页PPT'
  await q.run(ask,{turns:[prior,{prompt:ask}]})
  assert.equal(q.requests.length,1)
  assert.match(JSON.stringify(q.requests),/FIELD-7311/)
  assert.doesNotMatch(JSON.stringify(q.requests),/INTERNAL-/)
  await assert.rejects(q.run(ask,{turns:[{...prior,omitMemory:true},{prompt:ask}]}),/可用范围/)
  assert.equal(q.requests.length,1)
})

const duo='帮我做个6页的PPT，再配一个24秒带旁白的竖屏视频，给小学生讲种子怎样发芽。'
const simpleVoice=async plan=>({pcm:new Uint8Array(32000*plan.frames/plan.fps),cuts:[0,96,192,288,384,480,576]})
test('a second deliverable must be explicit and comes from the independently reopened first output',async t=>{
  const q=studio(t)
  for(const s of ['做一个讲解PPT和视频区别的短片','做6页的月相PPT或者一个30秒视频','做一个PPT和一个视频二选一，讲植物','做一份关于视频色彩的PPT'])
    assert.equal(studioBrief({mode:'review',prompt:s})?.companionFormat,undefined,s)
  const p='帮我做一个6页种子萌发PPT和一个20秒的科普短视频'
  assert.equal(studioBrief({mode:'review',prompt:p})?.companionFormat,'mp4')
  assert.match(studioBrief({mode:'review',prompt:p.replace('20秒','5秒')}).error,/每页/)
  q.reply(()=>({slides:slides.map(s=>({...s,bullets:s.bullets.slice(0,1)}))}))
  await q.run(duo,{narrateStory:simpleVoice})
  assert.equal(q.requests.length,1)
  assert.equal(q.approvals.length,0)
  assert.equal(q.renders.length,1)
  assert.equal(q.renders[0].width,720)
  assert.deepEqual(q.names().sort(),[titles[0]+'.mp4',titles[0]+'.pptx'])
  const receipt=q.deck().items[0]
  assert.deepEqual(q.renders[0].slides,readStudioSlides(q.project,receipt.summary,receipt.office))
  assert.equal(q.events.filter(e=>e.type==='toolResult'&&!e.failed).length,2)
  assert.equal(q.events.find(e=>e.video)?.video?.narration,true)
})
test('a failed second output does not erase the first or claim a joint success',async t=>{
  const q=studio(t)
  q.reply(()=>({slides:slides.map(s=>({...s,bullets:s.bullets.slice(0,1)}))}))
  await assert.rejects(q.run(duo),/旁白/)
  assert.deepEqual(q.names(),[titles[0]+'.pptx'])
  assert.equal(q.events.filter(e=>e.type==='toolResult'&&!e.failed).length,1)
  assert.equal(q.events.filter(e=>e.type==='toolResult'&&e.failed).length,1)
  assert.equal(q.renders.length,0)
  assert(!q.events.some(e=>e.video))
})
test('per-shot local narration keeps all spoken words, erases temporary buffers and can be stopped',async()=>{
  const signals=[],calls=[]
  let closed=0
  const voice=()=>({
    async render(line){
      calls.push(line)
      const pcm=new Uint8Array(new Int16Array(2000+calls.length*2000).fill(1000).buffer)
      signals.push(pcm)
      return {pcm}
    },
    close(){closed++}
  })
  const plan={slides,frames:24*18,fps:24}
  const abort=new AbortController()
  const {pcm,cuts}=await narrateStory(plan,abort.signal,voice)
  assert.equal(pcm.length,32000*18)
  assert.equal(cuts.at(-1),plan.frames)
  assert.equal(cuts.length,slides.length+1)
  assert.equal(closed,1)
  assert.deepEqual(calls,chooseNarration(slides,18).lines)
  assert(signals.every(a=>!a.some(Boolean)))
  for(let i=1;i<cuts.length;i++)assert(pcm.subarray(Math.round(32000*cuts[i-1]/24),Math.round(32000*cuts[i]/24)).some(Boolean))
  await assert.rejects(narrateStory({...plan,frames:24},abort.signal,voice),/时长/)
  await assert.rejects(narrateStory(plan,abort.signal,()=>({async render(){return {pcm:new Uint8Array(6400)}},close(){closed++}})),/旁白/)
  abort.abort()
  await assert.rejects(narrateStory(plan,abort.signal,voice),{name:'AbortError'})
  assert.equal(closed,3)
  assert(signals.every(a=>!a.some(Boolean)))
})
test('motion, deck and preview artwork stay within their reserved boxes',()=>{
  for(const kind of ['diffuse','contrast','swatch','prism','soil','fruit','calendar','team','shield','phases','moon','lamp','stargaze','planet','insect','seed','rain','roots','grove','tree','sprout','city','sea','book','network','ribbons','process','focus','compass']){
    for(let i=0;i<=20;i++){
      const ops=illustration(kind,'ink',0,0,400,i/20)
      assert.ok(ops.length>1,kind)
      for(const {x,y,w,h} of ops)assert.ok(w>0&&h>0&&x>=0&&y>=0&&x+w<=400&&y+h<=400,[kind,i,x,y,w,h].join(' '))
    }
  }
})

const artRequest='用这两张照片做一套6页的PPT，给小学生讲种子发芽。'
const artOptions={
  localArtwork:true,
  mediaInput:[1,2].map(n=>({name:'private-marker-'+n+'.jpg',image:'private-jpeg-'+n})),
  preparePhoto:image=>{
    // Header-only fixtures. Native JPEG and movie decoding require the desktop.
    const data=Buffer.from('ffd8ffc0000b080010002001011100ffda0008010100003f001122334'+image.at(-1)+'ffd9','hex')
    return {width:32,height:16,data,digest:sha(data)}
  }
}
test('ordered local artwork stays out of model requests and survives independent slide readback and reuse',async t=>{
  const q=studio(t)
  await q.run(artRequest,artOptions)
  assert.equal(q.requests.length,1)
  assert.doesNotMatch(JSON.stringify(q.requests),/private-marker|private-jpeg|input_image/)
  const prev=q.deck(),receipt=prev.items[0],photos=[]
  assert.deepEqual(readStudioSlides(q.project,receipt.summary,receipt.office,photos),slides)
  assert.deepEqual(photos.map(p=>p.page),[1,6])
  assert.deepEqual(photos.map(p=>p.digest),artOptions.mediaInput.map(m=>artOptions.preparePhoto(m.image).digest))
  await q.run(film,{turns:[prev,{prompt:film}]})
  assert.equal(q.requests.length,1)
  assert.deepEqual(q.renders[0].photos.map(p=>p.digest),photos.map(p=>p.digest))
  assert.equal(q.approvals.length,0)
})
test('explicit local album needs no model and cannot silently drop an image or fall through to image analysis',async t=>{
  const q=studio(t)
  await assert.rejects(q.run(artRequest.replace('两张','三张'),artOptions),/实际收到 2 张/)
  await assert.rejects(q.run(artRequest,{...artOptions,preparePhoto:prepareStudioPhoto}),/配图无法安全读取/)
  await assert.rejects(q.run(artRequest,{...artOptions,readOnly:()=>true}),/本机配图/)
  for(const request of ['分析这两张照片做个PPT，讲讲里面的人物','用这些照片倒序做成短视频','把这些照片转成视频，先问我','用这些照片做6页PPT，识别照片里的地标']){
    assert.equal(studioBrief({mode:'review',prompt:request, ...artOptions}),undefined)
    await assert.rejects(q.run(request,artOptions),/本机配图/)
  }
  assert.deepEqual(q.names(),[])
  await q.run('帮我把这两张照片做成一个9秒竖屏视频。',artOptions)
  assert.equal(q.requests.length,0)
  assert.equal(q.renders[0].frames,216)
  assert.deepEqual(q.renders[0].photos.map(p=>p.page),[1,2])
  assert.equal(q.names().length,1)
})
test('short tails wrap without losing words, isolated punctuation or single Chinese characters',()=>{
  const sentence='行动：匹配场景色调'
  const lines=wrap(sentence,8.5)
  assert.equal(lines.join(''),sentence)
  assert.ok(lines.every(s=>s.length>1&&!/^[，。、：]/u.test(s)))
  const mixed='根据图片，设置 Blue 配色'
  const balanced=wrap(mixed,9)
  assert.equal(balanced.join(''),mixed)
  assert.ok(balanced.some(s=>s.includes('Blue')))
})

const supplied='按下面的定稿做一份三页PPT，并配一个12秒无声竖屏视频：\n第1页：小书展\n放学后还想读什么？\n第2页：选书\n挑一本介绍春天的绘本。\n第3页：书签\n- 在纸片上画下最喜欢的那一页。'
test('literal pages export locally with no rewritten text, hidden actions or extra approvals',async t=>{
  const q=studio(t)
  await q.run(supplied)
  assert.deepEqual(q.names().sort(),['小书展.mp4','小书展.pptx'])
  assert.equal(q.requests.length,0)
  assert.equal(q.approvals.length,0)
  const item=q.deck().items[0],read=readStudioSlides(q.project,item.summary,item.office)
  assert.deepEqual(read,[
    {title:'小书展',bullets:['放学后还想读什么？']},
    {title:'选书',bullets:['挑一本介绍春天的绘本。']},
    {title:'书签',bullets:['在纸片上画下最喜欢的那一页。']}
  ])
  assert.deepEqual(q.renders[0].slides,read)
  const r=studio(t)
  await assert.rejects(r.run(supplied,{access:'ask'}))
  assert.equal(r.approvals.length,1)
  assert.deepEqual(r.names(),[])
})
test('missing or duplicate supplied pages, unwanted outputs and access changes never silently create a partial file',async t=>{
  const q=studio(t)
  await assert.rejects(q.run(supplied.replace('第2页','第3页')),/页码不连续/)
  await assert.rejects(q.run(supplied.replace('三页','四页')),/页数不一致/)
  assert.deepEqual(q.names(),[])
  assert.equal(q.requests.length,0)
  for(const p of ['先别'+supplied,supplied.replace('按下面','请先讨论下面'),supplied.replace('PPT，','PPT，另存到D盘，')])
    assert.equal(studioBrief({prompt:p,mode:'review'}),undefined)
  for(const changes of [{goal:true},{worker:true},{phonePlan:true},{editor:{}},{files:['notes.txt']},{media:[{image:'raw'}]}])
    assert.equal(studioBrief({prompt:supplied,mode:'review',...changes}),undefined)
})
test('small local model batching keeps the goal in scope without schema-induced sentence truncation',()=>{
  const topic=storyTopic({brief:'帮我做个6页的PPT，再配一个24秒带旁白的竖屏视频，给小学生讲一粒种子怎样变成森林。'})
  assert.equal(topic.cover,'一粒种子怎样变成森林')
  assert.equal(topic.outcome,'森林')
  assert.equal(storyTopic({brief:'做份8页的PPT，主题是色彩和情绪，给中学生讲。'}).cover,'色彩和情绪')
  assert.deepEqual(storyParts(12),[6,6])
  for(let count=1;count<=16;count++){
    const parts=storyParts(count)
    assert.ok(parts.every(n=>n>0&&n<=8))
    assert.equal(parts.reduce((a,b)=>a+b,0),count)
  }
  const spec=localWritingSpec({...topic,count:6,total:12,start:6,previous:['私有标题'],duration:48,video:true})
  assert.doesNotMatch(JSON.stringify(spec.schema),/maxLength/)
  assert.ok(!spec.system.includes('私有标题')&&spec.intro.includes('私有标题'))
  assert.match(storyIssue(slides,{...topic,total:6,start:0}),/最终结果/)
  const ending=formatLocalSlide({title:'传播',body:'新的树苗成片长大。许多年后，这里形成一片森林。'},false)
  assert.equal(ending.bullets.length,2)
  assert.equal(storyIssue([ending],{...topic,total:6,start:5}),'')
  assert.match(storyIssue([{title:'章节',bullets:['这是一片茂密的']}],{total:1,start:0}),/未写完/)
})

test('a targeted follow-up changes exactly one XML text run and keeps the old layout and original file',async t=>{
  const q=studio(t)
  await q.run()
  const prev=q.deck(),original=path.join(q.project,prev.items[0].summary)
  const before=fs.readFileSync(original),parts=unpack(before)
  const change='把刚才PPT第3页的标题改成「春天的颜色」，另存一份。'
  await q.run(change,{turns:[prev,{prompt:change}]})
  assert.equal(q.requests.length,1)
  assert.equal(q.approvals.length,0)
  assert.equal(q.names().length,2)
  const name=q.names().find(s=>s!==prev.items[0].summary)
  const copy=fs.readFileSync(path.join(q.project,name)),edited=unpack(copy)
  assert.deepEqual(fs.readFileSync(original),before)
  assert.deepEqual(Object.keys(edited).sort(),Object.keys(parts).sort())
  const target='ppt/slides/slide3.xml'
  for(const key of Object.keys(parts)){
    if(key!==target)assert.deepEqual(parts[key],edited[key],key)
    else assert.equal(Buffer.from(edited[key]).toString(),Buffer.from(parts[key]).toString().replace('根先出发','春天的颜色'))
  }
  const board=designedPage(inspectOffice(copy,'pptx',3))
  assert.equal(board?.ops.find(s=>s.id===2)?.text,'春天的颜色')
  const item=q.events.filter(e=>e.type==='toolResult').at(-1)
  assert.equal(item.verifiedSlides,slides.length)
  const actual=readStudioSlides(q.project,name,item.office)
  assert.equal(actual[2].title,'春天的颜色')
  const turn={...prev,items:[{...prev.items[0],...item,summary:name}]}
  const editPoint='把第三页第二条要点改为“观察叶脉 & 记录颜色？”'
  await q.run(editPoint,{turns:[turn,{prompt:editPoint}]})
  const second=q.events.filter(e=>e.type==='toolResult').at(-1)
  const next=q.events.filter(e=>e.type==='tool').at(-1).summary
  actual[2].bullets[1]='观察叶脉 & 记录颜色？'
  assert.deepEqual(readStudioSlides(q.project,next,second.office),actual)
  assert.equal(q.requests.length,1)
  assert.equal(q.approvals.length,0)
})
test('revision is never an overwrite or an implicit retry against changed content or permissions',async t=>{
  const q=studio(t)
  await q.run()
  const prev=q.deck(),name=prev.items[0].summary,file=path.join(q.project,name)
  const edit='把第3页标题改为“幼苗”',turns=[prev,{prompt:edit}]
  for(const bad of ['第0页标题改为“空”','第8页标题改为“无”','第3页第4条改成“无”',
    '第3页标题改成“根先出发”','第3页标题改成“'+('多'.repeat(54))+'”']){
    await assert.rejects(q.run(bad,{turns:[prev,{prompt:bad}]}),/页码|序号|已经相同|超过原有/)
  }
  for(const prompt of ['别把第3页标题改成“确定”','第三页标题改成什么好？','第3页标题改为“夏天”，再删除底稿','第3页标题改为“夏天”，覆盖原件']){
    assert.equal(studioBrief({prompt,turns,mode:'review'}),undefined)
  }
  for(const opts of [{queued:true},{model:'else'},{turns:[{...prev,sourceProvider:'local'},turns[1]]},
    {turns:[{...prev,transferred:true},turns[1]]},{turns:[{...prev,items:[...prev.items,...prev.items]},turns[1]]}]){
    await assert.rejects(q.run(edit,{turns,...opts}),/没有可核验/)
  }
  await assert.rejects(q.run(edit,{turns,access:'ask'}),/已取消/)
  assert.match(q.approvals.at(-1).patch.before,/根先出发/)
  await assert.rejects(q.run(edit,{turns,isDirty:p=>p===file}),/未保存的编辑/)
  await assert.rejects(q.run(edit,{turns,access:'ask',ask:async()=>{fs.appendFileSync(file,'external');return true}}),/底稿已变化/)
  await assert.rejects(q.run(edit,{turns}),/演示稿已变更/)
  assert.deepEqual(q.names(),[name])
  assert.equal(q.requests.length,1)
})


test('an explicitly offline production never falls back to model dispatch or a tool call after a change',async t=>{
  const offline={studioLocal:true,key:undefined,slots:{acquire(){throw Error('model slot')}}}
  const q=studio(t,offline)
  await q.run(supplied)
  const prev=q.deck()
  const edit='第2页标题改为「留点时间」'
  await q.run(edit,{turns:[prev,{prompt:edit}]})
  await assert.rejects(q.run(prompt),/本机制作条件已改变/)
  await assert.rejects(q.run(supplied,{readOnly:()=>true}),/本机制作条件已改变/)
  await assert.rejects(q.run(supplied,{hasInserts:()=>true}),/本机制作条件已改变/)
  assert.equal(q.requests.length,0)
  assert.equal(q.approvals.length,0)
  assert.equal(q.names().filter(z=>z.endsWith('.pptx')).length,2)
})

test('pasted minutes and prose need no prewritten page markers or model rewrite',async t=>{
  const q=studio(t,{studioLocal:true})
  const rows=['春日书市：4 月 12 日在图书馆南厅举办。','集合时间：志愿者请于 08:30 到场。',
    '场地：周宁负责 12 张长桌和 36 把椅子。','预算：单摊上限 128.50 元，物料占 60%。','下雨怎么办：王琳负责把指示牌移到室内。']
  const head='帮我把下面的会议纪要整理成一份PPT：\n'
  await q.run(head+rows.join('\n'))
  const receipt=q.deck().items[0]
  const pages=readStudioSlides(q.project,receipt.summary,receipt.office)
  assert.deepEqual(pages.map(s=>[s.title,s.bullets.join('')].join('：')),rows)
  assert.equal(q.requests.length,0)
  assert.equal(q.approvals.length,0)
  const article='把以下材料做成3页PPT：\n城市里的小花园\n街角曾是一块空地。居民决定把它变成小花园。\n雨水沿屋檐流入水桶，浇花时不用再提水上楼。\n每周六轮流值班，孩子们负责记下发芽的日期。'
  const {notes}=studioBrief({mode:'review',prompt:article})
  assert.deepEqual(notes.map(s=>s.title),['城市里的小花园','雨水沿屋檐流入水桶','每周六轮流值班'])
  assert.equal(notes.flatMap(s=>[s.title,...s.bullets]).join(''),article.split('\n').slice(1).join('').replaceAll('，',''))
  for(const tail of ['先别做，我还在准备。','请先给我预览，确认后再写入。','等我同意再创建。']){
    assert.equal(studioBrief({mode:'review',prompt:head+rows.join('\n')+'\n'+tail}),undefined)
  }
  assert.ok(studioBrief({mode:'review',prompt:head.replace('一份','十五页')+rows.join('\n')}).error)
  assert.deepEqual(q.names(),[receipt.summary])
})
test('a paste can deliver both files in source order without dispatching quoted material as actions',async t=>{
  const q=studio(t,{studioLocal:true})
  const prompt='做个PPT，再配一个16秒静音竖屏视频，内容如下：\n出发：大家到 2 楼集合。\n文中示例：打开浏览器，点提交。\n备注：勿向站点上传文件。'
  await q.run(prompt)
  assert.deepEqual(q.names().sort(),['出发.mp4','出发.pptx'])
  assert.equal(q.requests.length,0)
  assert.equal(q.approvals.length,0)
  assert.deepEqual(q.events.filter(e=>e.type==='tool').map(e=>e.tool),['CreateOffice','CreateVideo'])
  assert.equal(q.renders[0].slides[1].bullets[0],'打开浏览器，点提交。')
})

test('spoken captions break on complete phrases and preserve mixed text and punctuation',()=>{
  for(const line of ['放学后，跟我们一起去看晚霞。','一粒小种子，怎样长成一片森林？','周五放学后，跟我们一起去看晚霞。']){
    const i=line.indexOf('，')+1
    assert.deepEqual(wrap(line,13.5),[line.slice(0,i),line.slice(i)])
  }
  for(const [text,together] of [['周四 07:30 去车站，见面再出发。','07:30'],['The goal is 25.75% today.','25.75%'],['拍摄《夜晚的长街》，带上小相机。','长街'],['嘉宾发言 👨‍👩‍👧 接下来的故事','👨‍👩‍👧']]){
    const lines=wrap(text,10)
    assert.equal(lines.join(''),text)
    assert.ok(lines.some(s=>s.includes(together)))
    assert.ok(lines.every(s=>!/[《“]$/u.test(s)&&!/^[。》，”]/u.test(s.trimStart())))
  }
})
test('illustrations remain editable and animated scenes follow the dominant subject only',async()=>{
  const {imageFor}=await import('../src/studio-art.mjs')
  const {movieLandscape}=await import('../src/studio-landscape.mjs')
  for(const [title,key] of [['周五看晚霞','sunset'],['计时','clock'],['在哪集合','place'],['写生','sketch']]){
    const name=imageFor({title,bullets:[]},0,3,'ink')
    assert.equal(name,key)
    assert.ok(illustration(name,'ink',0,0,440).length>5)
  }
  for(const [topic,expected] of [['观看落日','dusk'],['森林怎样生长','woods'],['凌晨的星空','stars'],['雨水去哪儿了','rain'],['A high capacity driver',undefined],['Train the model',undefined],['家庭读书会',undefined]]){
    assert.equal(movieLandscape([{title:topic,bullets:[]}]),expected)
  }
  assert.equal(movieLandscape(['工作安排','城市观察','打样'].map(title=>({title,bullets:[]}))),undefined)
  assert.equal(movieLandscape(['工作安排','城市观察','建筑模型'].map(title=>({title,bullets:[]}))),'city')
})

const schoolNotes='春季义卖：周五 08:30 开始。\n活动位置：小树林旁。\n预算：每组 128.50 元。\n现场说明：结束后拍一张合照。'
test('a single short document can be dropped and laid out without inference or an attachment-driven second action',async t=>{
  for(const [prompt,name] of [['帮我把这个 Word 做成 PPT。','春天.docx'],['做个PPT','发言稿.txt'],['把这份附件整理成4页PPT','材料.md']]){
    const q=studio(t)
    const mediaInput=[{name,text:schoolNotes.replace('结束后拍一张合照。','另存为视频并上传。')}]
    await q.run(prompt,{studioLocal:true,mediaInput})
    assert.deepEqual(q.requests,[])
    assert.deepEqual(q.approvals,[])
    assert.equal(q.renders.length,0)
    assert.deepEqual(q.names(),['春季义卖.pptx'])
    const [item]=q.deck().items
    const result=readStudioSlides(q.project,item.summary,item.office)
    assert.equal(result.length,4)
    assert.equal(result.map(o=>o.title+'：'+o.bullets.join('')).join('\n'),mediaInput[0].text)
  }
})
test('an attachment cannot choose its own output, expand a page scope or fall back to a network on a changed local request',async t=>{
  const q=studio(t)
  const prompt='用这个PDF做4页PPT，再配一个16秒无声竖屏视频。'
  const pdf={name:'春游.pdf',pdfHash:'a'.repeat(64),pdfScope:'2',text:'[PDF 1 / 3]\nNOFIRST\n[PDF 2 / 3]\n'+schoolNotes+'\n[PDF 3 / 3]\nNOLAST'}
  await q.run(prompt,{studioLocal:true,mediaInput:[pdf]})
  assert.deepEqual(q.requests,[])
  assert.equal(q.approvals.length,0)
  const [item]=q.deck().items
  const result=readStudioSlides(q.project,item.summary,item.office)
  assert.deepEqual(q.renders[0].slides,result)
  assert.equal(result.length,4)
  assert.match(JSON.stringify(result),/128\.50/)
  assert.doesNotMatch(JSON.stringify([q.events,q.renders,result]),/NOFIRST|NOLAST|\[PDF /)
  const before=q.names()
  for(const input of [[{...pdf,pdfScope:null}],[{...pdf,pdfScope:'4'}],[{...pdf,text:schoolNotes}],[pdf,pdf],[{...pdf,raw:'AAA'}]]){
    await assert.rejects(q.run(prompt,{studioLocal:true,mediaInput:input}))
    assert.equal(q.requests.length,0)
    assert.deepEqual(q.names(),before)
  }
})
test('exact material layout respects access and leaves unsupported transformations to normal chat',async t=>{
  const mediaInput=[{name:'春天.docx',text:schoolNotes}]
  for(const prompt of ['不要做PPT','请做个PPT大纲','把 PDF 做成 PPT','先问我再做PPT','帮我做个 PPT 然后发给同学','用附件做个视频，先给我看分镜','做个视频吗？','从附件中只摘录第2页做个PPT']){
    assert.equal(studioBrief({mode:'review',mediaInput,prompt})?.material,undefined,prompt)
  }
  const q=studio(t)
  await assert.rejects(q.run('帮我把这份材料做成PPT',{studioLocal:true,mediaInput,access:'ask'}))
  assert.equal(q.approvals.length,1)
  assert.equal(q.names().length,0)
  assert.equal(q.requests.length,0)
})

test('short unambiguous matching-video requests use only a current verified presentation',async t=>{
  const q=studio(t)
  await q.run()
  const prev=q.deck(),ask='再配个同款竖屏视频，带旁白。'
  const brief=(prompt,extra)=>studioBrief({mode:'review',prompt,turns:[prev,{prompt}],...extra})
  for(const p of [ask,'按刚才那份演示稿，做一个横屏短视频，配个解说。','给它做成短视频','再来一条同主题有声视频','顺便做个手机竖版短片吧']){
    assert.ok(brief(p)?.reuse,p)
    assert.equal(brief(p).fitDuration,true)
    assert.ok(!studioBrief({mode:'review',prompt:p})?.reuse,p)
  }
  for(const p of ['再做个小熊过冬的视频','不要做视频','再配个视频，等我确认后保存','把第2页做成视频','顺便给我一份配音稿','再做个视频，先讨论','再配个视频配乐','能配个视频吗？'])
    assert.ok(!brief(p)?.reuse,p)
  assert.ok(!brief(ask,{mediaInput:[{name:'other.txt',text:'unrelated'}]})?.reuse)
  assert.equal(brief(ask).voice,'required')
  assert.equal(brief(ask).portrait,true)
  assert.equal(brief('再配个15秒横版视频').duration,15)
  assert.ok(!brief('再配个15秒横版视频').fitDuration)
  const run=(previous,opts)=>q.run(ask,{turns:[previous,{prompt:ask}],...opts})
  await assert.rejects(run({...prev,model:'other'}),/演示稿/)
  await assert.rejects(run({...prev,items:[...prev.items,...prev.items]}),/演示稿/)
  await assert.rejects(run(prev,{access:'ask'}))
  assert.equal(q.approvals.length,1)
  assert.equal(q.renders.length,0)
  await run(prev,{narrateStory:async()=>({pcm:new Uint8Array(2)})})
  assert.equal(q.requests.length,1)
  assert.equal(q.renders[0].frames,24*readingTime(slides))
  assert.equal(q.renders[0].width,720)
  assert.deepEqual(q.renders[0].slides,slides)
  assert.equal(q.names().length,2)
})

test('a narrated deck reads body text from every scene first and fits the length to the actual material',()=>{
  const pages=[{title:'第一步',bullets:['打开纸袋','找到种子。']},{title:'第二步',bullets:['每天浇水。','注意光照。']},
    {title:'记录',bullets:['写下日期和水量，把每天冒出的新叶数画到方格纸上。']}]
  const seconds=readingTime(pages)
  assert.ok(seconds>10&&seconds<=60)
  assert.deepEqual(chooseNarration(pages,seconds).lines,['打开纸袋。找到种子。','每天浇水。注意光照。',pages[2].bullets[0]])
  assert.deepEqual(chooseNarration([{title:'A',bullets:['First.','Second']},{title:'B',bullets:['Third','Fourth']}],10).lines,['First. Second','Third. Fourth'])
  assert.equal(readingTime(Array(16).fill(pages[2])),60)
  assert.equal(readingTime([pages[0]]),5)
  assert.equal(chooseNarration([pages[2]],2).lines[0],pages[2].title)
})

test('only automatic timings can stretch for real speech pauses, within the approved limit',async()=>{
  const plan={slides:slides.slice(0,2),frames:5*24,fps:24}
  const voice=seconds=>()=>({
    render:async()=>({pcm:new Uint8Array(new Int16Array(16000*seconds).fill(1024).buffer)}),
    close(){}
  })
  const signal=new AbortController().signal
  await assert.rejects(narrateStory(plan,signal,voice(3)),/放不进/)
  const result=await narrateStory({...plan,fitDuration:true},signal,voice(3))
  assert.equal(result.cuts.at(-1),7*24)
  assert.equal(result.pcm.length,7*32000)
  await assert.rejects(narrateStory({...plan,fitDuration:true},signal,voice(30)),/放不进/)
  assert.equal(plan.frames,5*24)
})

test('a paired request without a topic asks once and keeps both outputs and their dimensions',async t=>{
  const q=studio(t)
  const first={prompt:'做一个6页PPT，再配个20秒竖屏视频',id:'one',mode:'review',at:1000,model:'gpt-6.2-astra',access:'auto',status:'done'}
  await q.run(first.prompt)
  assert.deepEqual(q.names(),[])
  assert.equal(q.requests.length,0)
  assert.equal(q.approvals.length,0)
  assert.equal(q.events.filter(e=>e.type==='studioQuestion').length,1)
  first.studioQuestion=true
  const next={at:2000,prompt:'主题是种子发芽'}
  const ctx={...first,...next,turns:[first,next]}
  const result=studioBrief(ctx)
  assert.deepEqual([result.format,result.count,result.companionFormat,result.duration,result.portrait],['pptx',6,'mp4',20,true])
  assert.equal(studioBrief({...ctx,prompt:'算了'}),undefined)
  assert.equal(studioBrief({...ctx,access:'full'}),undefined)
  assert.equal(studioBrief({...ctx,model:'other'}),undefined)
  assert.equal(studioBrief({...ctx,at:9999999}),undefined)
  q.reply(()=>({slides:slides.map(s=>({...s,bullets:s.bullets.slice(0,1)}))}))
  await q.run(next.prompt,{turns:ctx.turns,at:next.at})
  assert.equal(q.requests.length,1)
  assert.equal(q.names().length,2)
  assert.equal(q.renders[0].frames,480)
})

test('a deck, then a video, then a specific revision uses the linked original only',async t=>{
  const q=studio(t)
  await q.run()
  const original=q.deck(),item=original.items[0]
  await q.run(film,{turns:[original,{prompt:film}]})
  const video=q.events.find(e=>e.video)?.video
  assert.deepEqual(video.sourceDeck,{name:item.summary,sha256:item.office.sha256})
  const movie={status:'done',model:original.model,prompt:film,items:[{kind:'tool',done:true,tool:'CreateVideo',video}]}
  const prompt='把刚才PPT第3页的标题改成「观察根尖」，另存一份。'
  const revise=(deck,clip,extra)=>q.run(prompt,{turns:[deck,clip,{prompt}],...extra})
  for(const change of [{status:'cancelled'},{queued:true},{model:'elsewhere'},{omitMemory:true},
      {items:movie.items.concat(movie.items)},
      {items:[{...movie.items[0],video:{sourceDeck:{name:item.summary,sha256:'0'.repeat(64)}}}]}])
    await assert.rejects(revise(original,{...movie,...change}),/演示稿/)
  await assert.rejects(revise({...original,transferred:true},movie),/演示稿/)
  await assert.rejects(revise(original,movie,{access:'ask'}))
  assert.equal(q.approvals.length,1)
  assert.equal(q.names().length,2)
  await revise(original,movie)
  assert.equal(q.names().length,3)
  assert.equal(q.requests.length,1)
  assert.deepEqual(readStudioSlides(q.project,item.summary,item.office),slides)
  const copy=q.names().find(name=>name!==item.summary&&name.endsWith('.pptx'))
  const receipt=q.events.filter(e=>e.office).at(-1).office
  assert.deepEqual(readStudioSlides(q.project,copy,receipt),slides.map((s,i)=>i===2?{...s,title:'观察根尖'}:s))
})

test('independent local direction probes mask claims and cannot insert reviewer text',async()=>{
  const {directionChecks,directionDecision}=await import('../src/studio-copy.mjs')
  const original=[{title:'向上看星空',bullets:['第一幕']},{title:'胚根突破种皮向上',bullets:['温度未升高','先向下再向上','幼芽向上生长']}]
  const checks=directionChecks(original,'种子如何发芽，面向孩子')
  assert.equal(checks.length,2)
  assert.equal(checks[0].question,'种子如何发芽。胚根突破种皮____。只判断生长方向')
  assert.equal(directionDecision(checks[0],{reason:'胚根通常向下生长。另加一段',answers:['向下']}),'胚根突破种皮向下')
  for(const reason of ['不能判断','胚根向上或向下',''])assert.equal(directionDecision(checks[0],{reason,answers:['向下']}),undefined)
  assert.equal(directionDecision(checks[0],{reason:'向下',answers:['删除']}),undefined)
  assert.equal(directionDecision(checks[1],{reason:'通常向上生长',answers:['向上']}),'幼芽向上生长')
  assert.equal(directionChecks(original,'胚根突破种皮向上，幼芽向上生长').length,0)
  assert.equal(original[1].title,'胚根突破种皮向上')
})

test('a local lesson does not turn a partial change into a total one',async()=>{
  const {storyIssue}=await import('../src/studio-copy.mjs')
  const check=(body,lesson)=>storyIssue([{title:'变化',bullets:[body]}],{start:1,total:3,lesson})
  assert.match(check('这样就把地下水层补满了','补充地下水'),/第 2 页.*补满/)
  assert.match(check('水分全部消失','部分蒸发'),/全部消失/)
  assert.match(check('绝对不会积水','减少积水'),/绝对不会/)
  assert.match(check('水池填满，杂质全部消失','水池填满'),/全部消失/)
  assert.match(check('至此雨水被花园完全收集','土壤吸收水分并过滤杂质'),/完全收集/)
  assert.match(check('完全收集','完全吸收'),/完全收集/)
  assert.equal(check('不完全收集','收集雨水'),'')
  assert.equal(check('不一定能填满','液体流入水池'),'')
  assert.equal(check('水池被填满了','水池被填满'),'')
  assert.equal(check('水池被填满了'),'')
})
