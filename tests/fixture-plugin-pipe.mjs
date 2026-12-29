import {createInterface} from 'node:readline'
import {appendFileSync,readFileSync,writeFileSync,existsSync} from 'node:fs'
import {randomUUID} from 'node:crypto'

// Restartable server. Its audit and output outlive the individual stdio pipe.
const file='synthetic-job.json'
const ext='io.modelcontextprotocol/tasks',version='2026-07-28'
const generation=randomUUID()
const respond=(id,result)=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',id,result:{resultType:'complete',...result}})+'\n')
if(!existsSync('.isolated-stdio-case'))throw Error('Fixture requires a temporary project')
const audit=method=>appendFileSync('pipe-events.jsonl',JSON.stringify({method,generation})+'\n')
for await(const line of createInterface({input:process.stdin,terminal:false})){
  const {method,id,params}=JSON.parse(line)
  if(id===undefined)continue
  if(params._meta['io.modelcontextprotocol/protocolVersion']!==version||
    !params._meta['io.modelcontextprotocol/clientCapabilities'].extensions[ext])throw Error('Missing negotiation')
  audit(method)
  if(method==='server/discover')respond(id,{supportedVersions:[version],capabilities:{tools:{},extensions:{[ext]:{}}},
    _meta:{'io.modelcontextprotocol/serverInfo':{name:'fixture',version:'1'}}})
  else if(method==='tools/list')respond(id,{tools:[{name:'renderOne',description:'生成测试编号',inputSchema:{type:'object',properties:{}}}]})
  else if(method==='tools/call'){
    const createdAt=new Date().toISOString()
    const task={resultType:'task',taskId:randomUUID(),createdAt,lastUpdatedAt:createdAt,status:'working',ttlMs:null,pollIntervalMs:0}
    writeFileSync(file,JSON.stringify({task,generation}),{flag:'wx'})
    audit('write')
    writeFileSync('note.txt','SINGLE-WRITE-42',{flag:'wx'})
    respond(id,task)
  }else if(method==='tasks/get'){
    const record=JSON.parse(readFileSync(file))
    if(record.generation===generation)process.exit(73)
    if(params.taskId!==record.task.taskId)throw Error('Mismatched identity')
    const text=readFileSync('note.txt','utf8')
    respond(id,{...record.task,resultType:'complete',status:'completed',result:{content:[{type:'text',text}]}})
  }else throw Error('Unexpected method')
}
