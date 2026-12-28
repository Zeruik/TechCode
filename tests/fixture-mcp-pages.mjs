import fs from 'node:fs'
import readline from 'node:readline'
const answer=process.argv[2]
const cursor='opaque :/🧪 ?'
const schema={type:'object',properties:{},additionalProperties:false}
const tool=name=>({name,description:'Isolated read-only test tool',inputSchema:schema})
const respond=(id,result)=>console.log(JSON.stringify({jsonrpc:'2.0',id,result}))
const lines=readline.createInterface({input:process.stdin,terminal:false})
lines.on('line',line=>{
  const msg=JSON.parse(line), {id,method,params}=msg
  if(id===undefined)return
  if(method==='initialize')return respond(id,{protocolVersion:params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:'pages-fixture',version:'1.0.0'}})
  if(method==='tools/list'){
    fs.appendFileSync('mcp-pages-audit.log',(params?.cursor===undefined?'one':params.cursor===cursor?'two':'wrong')+'\n')
    if(params?.cursor===undefined)return respond(id,{tools:[tool('firstPage')],nextCursor:cursor})
    if(params.cursor===cursor)return respond(id,{tools:[tool('secondPage')],nextCursor:cursor})
  }else if(method==='tools/call'&&params?.name==='secondPage'){
    fs.appendFileSync('mcp-pages-audit.log','call\n')
    if(process.argv[3]==='disconnect')process.exit(0)
    return respond(id,{content:[{type:'text',text:answer}]})
  }
  console.log(JSON.stringify({jsonrpc:'2.0',id,error:{code:-32602,message:'Invalid test request'}}))
})
