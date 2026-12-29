// Local Atlas simulator. Only the server owns the batches and task identity.
import {provider} from './fixture-plugin-service.mjs'
import {makeOffice} from '../src/create-office.mjs'
import {join} from 'node:path'
import {writeFileSync,readFileSync,existsSync} from 'node:fs'
import assert from 'node:assert/strict'

const [directory,port,mode]=process.argv.slice(2)
const f=await provider({after:fn=>process.once('disconnect',fn)},{directory,port:Number(port)})
const checkpoint=join(directory,'identity.json'),target=join(directory,'project','report.docx')
const batch=i=>join(directory,'part-'+i+'.json')
const rows=i=>Array.from({length:10},(_,j)=>'合成记录 '+(i*10+j+1))
function advance(count){
  const parts=[]
  for(let i=0;i<count;i++){
    if(!existsSync(batch(i))){
      f.record('batch-'+i)
      writeFileSync(batch(i),JSON.stringify(rows(i)),{flag:'wx'})
    }
    const data=JSON.parse(readFileSync(batch(i)))
    assert.deepEqual(data,rows(i))
    parts.push(...data)
  }
  if(count===60&&!existsSync(target)){
    const {bytes}=makeOffice({file_path:'report.docx',paragraphs:parts})
    f.record('attempt')
    writeFileSync(target,bytes,{flag:'wx'})
    f.record('written')
  }
}
if(!Number(port)){
  f.onStart=({reply,state})=>{
    writeFileSync(checkpoint,JSON.stringify({task:f.task,created:f.created}),{flag:'wx'})
    advance(mode.endsWith('after-write')?60:17)
    reply({resultType:'task',...state()})
  }
  f.onGet=()=>{f.record('disconnect');process.exit(73)}
}else if(!mode.startsWith('lost')){
  Object.assign(f,JSON.parse(readFileSync(checkpoint)))
  if(mode==='expired-after-write'){
    // The producer still recognizes the ID, but no longer serves its result.
    f.onGet=({reject})=>{
      f.record('handle-expired')
      reject(-32602,'Atlas synthetic task handle expired')
    }
  }else if(mode==='recycled')f.created=new Date().toISOString()
  else advance(60) // Service resumes independently. Status queries are read-only.
  f.end=true
}
process.send(f.port)
