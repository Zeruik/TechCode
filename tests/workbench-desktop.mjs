// Business flows in the packaged desktop app, using mock responses and disposable data.
import {zipSync,strToU8} from 'fflate'
import cfb from 'cfb'
import path from 'node:path'
import fs from 'node:fs'
import assert from 'node:assert/strict'
function documents(dir){
  const pack=(name,entries)=>fs.writeFileSync(path.join(dir,name),zipSync(Object.fromEntries(Object.entries(entries).map(([k,t])=>[k,strToU8(t)]))))
  const para=(s,n)=>'<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:sz w:val="'+n+'"/><w:color w:val="AD1733"/></w:rPr><w:t>'+s+'</w:t></w:r></w:p>'
  pack('方案.docx',{'word/document.xml':'<w:document xmlns:w="urn:word"><w:body>'+para('城市公园导览系统',56)+para('设计方案与验收清单',32)+'<w:p/><w:p/>'+para('第一阶段　信息布局',24)+'<w:tbl><w:tr><w:tc>'+para('路线',28)+'</w:tc><w:tc>'+para('景点',28)+'</w:tc></w:tr></w:tbl></w:body></w:document>'})
  pack('数据.xlsx',{
    'xl/workbook.xml':'<workbook xmlns:r="urn:r"><sheets><sheet name="记录" r:id="s1"/><sheet name="汇总" r:id="s2"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':'<Relationships><Relationship Id="s1" Target="worksheets/s1.xml"/><Relationship Id="s2" Target="/xl/worksheets/s2.xml"/></Relationships>',
    'xl/sharedStrings.xml':'<sst><si><t>金额</t></si></sst>',
    'xl/worksheets/s1.xml':'<worksheet><row r="1"><c r="B1" t="s"><v>0</v></c></row></worksheet>',
    'xl/worksheets/s2.xml':'<worksheet><row r="2"><c r="A2"><f>1+1</f><v>2</v></c></row></worksheet>'
  })
  const raw=cfb.utils.cfb_new(),d=Buffer.alloc(600),t=Buffer.alloc(40)
  d.writeUInt16LE(0xa5ec);d.writeUInt32LE(4,76);Buffer.from('早期格式','utf16le').copy(d,550)
  t[0]=2;t.writeUInt32LE(16,1);t.writeUInt32LE(4,9);t.writeUInt32LE(550,15)
  cfb.utils.cfb_add(raw,'WordDocument',d);cfb.utils.cfb_add(raw,'0Table',t)
  fs.writeFileSync(path.join(dir,'旧版.doc'),cfb.write(raw))
  fs.writeFileSync(path.join(dir,'索引.csv'),'标题,数据\n"中文,字段",12')
  fs.writeFileSync(path.join(dir,'示例.pdf'),'%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 1/Kids [3 0 R]>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 300]/Contents 4 0 R>>endobj\n4 0 obj<</Length 23>>stream\n1 0 0 rg 0 0 300 300 re f\nendstream\nendobj\ntrailer<</Root 1 0 R/Size 5>>\n%%EOF')
}
export async function workflowTests({project,base,w,win,e,state,send,click,btn,snap,rpc,mock,wait,sent}){
  const close=()=>click('关闭')
  documents(project)
  const ts=path.join(project,'routes.ts')
  const lines=[
    'export interface Route {',
    '  name: string',
    '  distance: number',
    '  accessible: boolean',
    '}',
    '',
    'export const routes: Route[] = [',
    '  { name: "水岸步道", distance: 2.4, accessible: true },',
    '  { name: "植物园", distance: 1.6, accessible: true },',
    '  { name: "观景台", distance: 3.8, accessible: false },',
    ']',
    '',
    '// 优先推荐较短的无障碍路线',
    'export function recommend(km: number): Route[] {',
    '  return routes',
    '    .filter(r => r.accessible && r.distance <= km)',
    '    .sort((a, b) => a.distance - b.distance)',
    '}',
    '',
    'console.log(recommend(3))'
  ]
  fs.writeFileSync(ts,lines.join('\n'))
  fs.writeFileSync(path.join(project,'check.ts'),'const route: number = "植物园"\n')
  await w.locator('.projectLink.active').getByRole('button',{name:'在项目中新建对话'}).click()
  await click('代码模式')
  await w.locator('.codeTree button').filter({hasText:'check.ts'}).click()
  await w.waitForFunction(()=>window.techEditor?.editor.getModelMarkers({}).some(m=>m.code==='2322'||m.code===2322),null,{timeout:20000})
  await click('关闭 check.ts')
  await w.locator('.codeTree button').filter({hasText:'routes.ts'}).click()
  await w.locator('.view-lines').waitFor()
  await w.keyboard.press('Control+Shift+p')
  await w.locator('.palette input').fill('>主题')
  await w.keyboard.press('Enter')
  await w.waitForFunction(()=>document.querySelector('.shell').dataset.skin==='dark')
  await click('底部面板');await w.waitForTimeout(2500);await snap('workbench-dark')
  await click('查看菜单');await click('切换深浅主题')
  await snap('workbench-light')
  await click('底部面板')
  await click('对话模式')
  await click('设置');await click('金白')
  await wait(v=>v.palette==='gold');await click('红白');await wait(v=>v.palette==='red');await close()
  console.log('TypeScript worker diagnostics, palette, IDE and accent themes OK')
  await click('帮助与版权')
  assert.match(await w.locator('.aboutBody').innerText(),/TechABJ/)
  await snap('help');await close()
  await click('项目文件与改动')
  await click('方案.docx')
  await w.getByText('城市公园导览系统',{exact:true}).waitFor()
  assert.match(await w.locator('.paper table').innerText(),/景点/)
  await click('展开预览');await w.getByLabel('预览缩放').selectOption('0.75');await snap('paper');await click('还原预览')
  for(const [name,expect] of [['旧版.doc','早期格式'],['索引.csv','中文,字段'],['数据.xlsx','金额']]){
    await click('回到文件目录');await click(name)
    await w.getByText(expect,{exact:true}).waitFor()
  }
  await click('汇总')
  assert.equal(await w.locator('.sheetBody td').innerText(),'2')
  await click('回到文件目录');await click('示例.pdf')
  await w.waitForFunction(()=>document.querySelector('.paperWell canvas')?.getContext('2d').getImageData(10,10,1,1).data[0]===255)
  await click('收起预览')
  console.log('DOCX body and table, Word text pieces, quoted CSV, XLSX sheets and PDF rendering OK')
  await w.locator('.projectLink.active').getByRole('button',{name:'在项目中新建对话'}).click()
  await mock({lead:[['Write',{file_path:'hero.css',content:'.hero { color: red; }\n'.repeat(180)}]]})
  await send('生成主题样式')
  await wait(v=>v.pending.length)
  await snap('approval')
  async function visible(){
    const result=await w.evaluate(()=>{
      const c=document.querySelector('.approval').getBoundingClientRect()
      return [...document.querySelectorAll('.approval .actionrow button')].every(b=>{
        const r=b.getBoundingClientRect()
        return r.bottom<=Math.min(innerHeight,c.bottom)&&r.top>=c.top&&r.right<=c.right&&r.height>10
      })
    })
    assert(result,'Approval actions are clipped')
  }
  await visible()
  await win.evaluate(v=>v.setSize(795,596));await w.waitForTimeout(220);await visible()
  await click('代码模式')
  await visible();await snap('approval-small');await click('对话模式')
  await win.evaluate(v=>v.setSize(1320,861));await w.waitForTimeout(220)
  await click('允许一次');await wait(v=>!v.pool.length)
  console.log('Long patch action bar, desktop and small IDE OK')
  await click('验收与复用');await click('验收通过')
  await w.getByLabel('技能名称').fill('style-review')
  await w.getByLabel('适用场景').fill('审阅样式')
  await click('保存技能')
  await wait(v=>v.current.turns.at(-1).workflow==='style-review')
  assert(fs.existsSync(path.join(base,'Skills/style-review/SKILL.md')))
  const id=(await state()).chat
  await click('从这轮创建对话分支')
  const fork=await wait(v=>v.chat!==id&&v.current?.fork)
  await w.locator('.convo.current .mainLink').filter({hasText:'分支'}).click({button:'right'})
  await click('移至其他项目')
  await w.getByLabel('项目名称').fill('示例应用')
  await click('创建并加入')
  const grouped=await wait(v=>v.chat===fork.chat&&v.project.endsWith('示例应用'))
  assert.equal(grouped.history.find(c=>c.id===id).project,project)
  assert(fs.existsSync(path.join(project,'hero.css')))
  await click('记忆与上下文')
  await w.locator('.formText').fill('检查所有图片的替代说明')
  await click('保存');await close()
  await w.locator('.projectLink.active').getByRole('button',{name:'在项目中新建对话'}).click()
  await click('引用其他对话');await w.getByLabel('来源对话').selectOption(id)
  await w.locator('.quotes input').first().check()
  assert.doesNotMatch(await w.getByLabel('引用预览').inputValue(),/color: red/)
  await click('加入草稿')
  const draft=await w.getByLabel('输入任务').inputValue()
  assert.match(draft,/生成主题样式/)
  await send('/plan 设计首页\n'+draft)
  await wait(v=>v.current?.turns.at(-1).status==='done')
  const lead=(await sent('lead')).at(-1)
  assert.match(JSON.stringify(lead),/检查所有图片的替代说明/)
  assert.match(lead.instructions,/红色主题/)
  assert(!lead.tools.some(t=>['Write','Bash','Browser','Schedule'].includes(t.name)))
  await click('按方案继续…')
  await mock({lead:[['Remember',{scope:'project',text:'每次验收请报告未覆盖项'}]]})
  await send('记住这条项目约定')
  await wait(v=>v.pending[0]?.tool==='Remember');await click('允许一次')
  await wait(v=>v.current?.turns.at(-1).status==='done'&&v.memories[v.project].includes('未覆盖项'))
  console.log('User-accepted skill, conversation fork and project move, shared memory, selective sharing, read-only plan and red preference OK')
  const before=(await state()).timers.length
  const when=new Date(Date.now()+2*3600000).toLocaleString('sv-SE').slice(0,16).replace(' ','T')
  const args={time:when,target:'current',title:'每日核对',prompt:'检查首页',rule:'day'}
  for(const answer of ['拒绝','允许一次']){
    await mock({lead:[['Schedule',args]]})
    await send('安排每日核对')
    await wait(v=>v.pending[0]?.tool==='Schedule')
    assert.equal((await state()).timers.length,before)
    await click(answer);await wait(v=>v.current?.turns.at(-1)?.status==='done')
  }
  const v=await state(),row=v.timers.at(-1)
  assert.equal(v.timers.length,before+1);assert.equal(row.config.chat,v.chat);assert.equal(row.config.policy.writes,false)
  await click('定时任务');await click('编辑')
  assert.equal(await w.getByLabel('目标对话').inputValue(),v.chat)
  await w.getByLabel('任务模型').selectOption('gpt-6.1-sol')
  await w.locator('[name=effort]').selectOption('medium')
  await snap('plan')
  await click('保存并启用');await click('立即运行')
  const run=await wait(s=>s.timers.at(-1).history[0]?.status==='done')
  assert.equal(run.current.turns.length,v.current.turns.length+1)
  assert.equal(run.current.turns.at(-1).model,'gpt-6.1-sol')
  assert.equal(run.chat,v.chat);assert.equal(run.current.title,v.current.title)
  assert(!(await sent('worker')).at(-1).tools.some(t=>t.name==='Schedule'))
  await close();await snap('project')
  console.log('Rejected/accepted in-chat schedule, model selection and same-chat scheduled follow-up OK')
}
