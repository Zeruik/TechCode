import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {runAgent} from '../src/framework.mjs'
const reply=text=>[{type:'message',content:[{type:'output_text',text}]}]
const call=(name,args,k)=>[{type:'function_call',name,call_id:'fixture-'+k,arguments:JSON.stringify(args)}]
test('without full access child can read an explicitly linked ordinary external reference, never write it or read an unlinked source',async()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'tc-linked-'))
 const project=path.join(tmp,'project'),other=path.join(tmp,'linked'),unlinked=path.join(tmp,'unlinked')
 for(const dir of [project,other,unlinked])fs.mkdirSync(dir)
 const allowed=path.join(other,'input.md'),outside=path.join(unlinked,'input.md')
 fs.writeFileSync(allowed,'LINKED_REFERENCE_VALUE');fs.writeFileSync(outside,'UNLINKED_REFERENCE_VALUE')
 fs.writeFileSync(path.join(other,'.env'),'PROTECTED_REFERENCE_VALUE')
 try{
  const events=[];let lead=0,step=0,approvals=0;
  await runAgent({project,folders:[other],controller:new AbortController(),prompt:'/分工 先派一个验证员读取关联文件。',mode:'review',provider:'openai',model:'gpt-6.2-astra',effort:'high',key:'sk-'+'H'.repeat(36),
    team:{enabled:true,provider:'openai',model:'gpt-6.1-sol',effort:'medium',limit:2},allowExpanded:()=>true,allowFull:()=>false,
    emit:e=>events.push(e),ask:()=>{approvals++;return true},
    request:async(_url,{body})=>{
      const sent=JSON.parse(body);let output;
      if(sent.model==='gpt-6.1-sol'){
        if(++step===1)output=call('Read',{file_path:allowed},'read')
        else if(step===2){assert.match(body,/LINKED_REFERENCE_VALUE/);output=call('Write',{file_path:allowed,content:'changed'},'write')}
        else if(step===3)output=call('Read',{file_path:outside},'outside')
        else if(step===4)output=call('Read',{file_path:path.join(other,'.env')},'protected')
        else {assert(!JSON.stringify(sent).includes('UNLINKED_REFERENCE_VALUE'));assert(!JSON.stringify(sent).includes('PROTECTED_REFERENCE_VALUE'));output=reply('确认已读取授权关联文件。')}
      }else if(++lead===1)output=call('Delegate',{tasks:[{name:'目录验证员',task:'读取关联文件以供核对。',files:[allowed]}]},'delegate')
      else output=reply('已核对授权范围，并汇总实际读取结果。'.repeat(10))
      return new Response('data: '+JSON.stringify({type:'response.completed',response:{output}})+'\n\n')
    }})
  assert.equal(step,5);assert.equal(approvals,0);assert.equal(fs.readFileSync(allowed,'utf8'),'LINKED_REFERENCE_VALUE')
  assert(events.some(e=>e.type==='worker'&&e.worker.status==='done'))
  assert.equal(events.filter(e=>e.type==='toolResult'&&e.worker&&e.failed).length,3)
 }finally{fs.rmSync(tmp,{force:true,recursive:true})}
})

test('full access lets a child discover and edit a delegated file outside the project, with live revocation',async()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'tc-worker-'))
 const project=path.join(tmp,'project'),other=path.join(tmp,'refs'),file=path.join(other,'note.rtf')
 fs.mkdirSync(project);fs.mkdirSync(other);fs.writeFileSync(file,'BEFORE')
 const decoy=path.join(project,'note.rtf');fs.writeFileSync(decoy,'KEEP')
 let lead=0,step=0,granted=true
 const events=[]
 try{
  await runAgent({project,controller:new AbortController(),prompt:'/分工 找到并更新所分派文件。',mode:'review',provider:'openai',model:'gpt-6.2-astra',effort:'high',key:'sk-'+'X'.repeat(36),
   team:{enabled:true,provider:'openai',model:'gpt-6.1-sol',effort:'medium',limit:2},allowFull:()=>granted,allowExpanded:()=>granted,
   emit:e=>events.push(e),ask:()=>{throw Error('unexpected approval')},
   request:async(_url,{body})=>{
    const sent=JSON.parse(body);let output
    if(sent.model==='gpt-6.1-sol'){
     step++
     if(step===1)output=call('Glob',{path:other,pattern:'**/*.rtf'},'search')
     else if(step===2){assert.match(body,/note\.rtf/);output=call('Edit',{file_path:file,old_string:'BEFORE',new_string:'AFTER'},'edit')}
     else if(step===3){assert.equal(fs.readFileSync(file,'utf8'),'AFTER');granted=false;output=call('Edit',{file_path:file,old_string:'AFTER',new_string:'REVOKED'},'revoked')}
     else output=reply('文件已完成指定修改。')
    }else if(++lead===1)output=call('Delegate',{tasks:[{name:'校对员',task:'核对并修改分派的文件。',writeFiles:[file]}]},'assign')
    else output=reply('已汇总写入和权限复核结果。'.repeat(20))
    return new Response('data: '+JSON.stringify({type:'response.completed',response:{output}})+'\n\n')
   }})
  assert.equal(step,4);assert.equal(fs.readFileSync(file,'utf8'),'AFTER');assert.equal(fs.readFileSync(decoy,'utf8'),'KEEP')
  assert(events.some(e=>e.type==='toolResult'&&e.worker&&e.failed));assert(events.some(e=>e.type==='worker'&&e.worker.status==='done'))
 }finally{fs.rmSync(tmp,{force:true,recursive:true})}
})
