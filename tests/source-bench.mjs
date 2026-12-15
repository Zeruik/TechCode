// Synthetic local-only source lookup. node tests/source-bench.mjs
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {LocalLookup} from '../src/local-lookup.mjs'
const files=[
  ['访谈摘录.md','本轮讨论把噪声影响降到最低。\n追踪编号为青鸾十七。'],
  ['产品备忘.md','演示文稿的背景色已改为暖白。'],
  ['Export-43.md','The indexed value for TRIAL SEA is 301.'],
  ['更新恢复.md','测试还原过程中用到的回滚方式。'],
  ['测试箱.md','Reference design for a new execution checkpoint.'],
  ['指引.md','流程返回码为三，查看输出错误。'],
  ['小组.txt','The adapter works with a local model.'],
  ['notes.txt','声音与标签位置，三日试用无异常。'],
  ['英语缩写.txt','The HAPPYAPPTSATURDAY prototype is no longer used.'],
  ['扩展.md','℡'.repeat(142)+'\n实测栏\n湿地白鹭'],
  ['source.txt','The final result is a spreadsheet.'],
  ['非目标.md','subcachepool and rollbacking are identifiers.']
]
const queries=[
  ['中文','青鸾十七',[0]],['英文','trial sea',[2]],['文件名','export-43',[2]],
  ['近义','PPT',[1]],['近义','rollback',[3]],['跨语','检查点',[4]],['近义','退出码',[5]],
  ['跨语','本机模型',[6]],['跨语','电子表格',[10]],['扩展字符','湿地白鹭',[9]],
  ['未收录','降噪',[0]],['无答案','雪山卓玛',[]],['无答案','缓存',[]],
  ['无答案','STATION NINE',[]],['无答案','*.pptx',[]]
]
const fingerprint=createHash('sha256').update(JSON.stringify({files,queries})).digest('hex')
const base=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'tc-sources-')))
fs.mkdirSync('qa',{recursive:true})
const folder=fs.mkdtempSync('qa/bench-')
console.log('Source lookup',folder,fingerprint)
const where=path.join(folder,'results.csv')
const header='size,bytes,round,kind,id,mode,time_ms,result_count,relevant_hits,expected_count,unexpected_count,partial,process_peak_kib\n'
fs.writeFileSync(where,header)
try{
  for(const size of [16,128,1024]){
    const project=path.join(base,String(size))
    fs.mkdirSync(project)
    let bytes=0
    for(let i=0;i<size;i++){
      const [name,text]=files[i]||['样本-'+String(i).padStart(4,'0')+'.md',('现场采样前保持标准间隔，观测点按照记录卡排序。Observation note '+i+'\n').repeat(18)]
      const data=Buffer.from(text)
      bytes+=data.length
      fs.writeFileSync(path.join(project,name),data)
    }
    const store={prefs:{project,projects:[project]},change(change){Object.assign(this.prefs,change)}}
    let active
    for(let round=0;round<2;round++){
      const finder=new LocalLookup(store)
      const view=finder.open({project}),roots=view.roots.map(r=>r.id)
      if(round)assert.equal(view.projectId,active)
      active=view.projectId
      for(const [i,[kind,query,desired]] of queries.entries()){
        for(const related of round?[true,false]:[false,true]){
          const start=performance.now()
          const r=await finder.search({id:view.id,query,roots,related})
          const elapsed=performance.now()-start
          const expected=desired.map(k=>files[k][0])
          const ok=r.rows.filter(row=>expected.includes(row.name)).length
          if(i===9)assert.equal(r.rows[0].line,3)
          const counts=[r.rows.length,ok,expected.length,r.rows.length-ok,+r.partial]
          fs.appendFileSync(where,[size,bytes,round,kind,i,related?'dictionary':'literal',elapsed.toFixed(1),...counts,process.resourceUsage().maxRSS].join(',')+'\n')
        }
      }
      finder.close(view.id)
      await assert.rejects(finder.search({id:view.id,roots,query:'sample'}))
      console.log('Complete',size,round,'Peak KiB',process.resourceUsage().maxRSS)
    }
  }
  fs.writeFileSync(path.join(folder,'dataset.json'),JSON.stringify({fingerprint,queries,files,os:os.release(),arch:process.arch,node:process.version}))
}finally{
  assert.equal(path.dirname(fs.realpathSync(base)),fs.realpathSync(os.tmpdir()))
  fs.rmSync(base,{recursive:true,force:true,maxRetries:3})
}
