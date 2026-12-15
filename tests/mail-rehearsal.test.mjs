import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {MailRehearsal} from '../tools/rehearse-mail.mjs'

const scope={device:'unit-1',tab:'1',session:'peer-1',draft:'lesson-007',revision:3,grant:'fresh'}
const form={to:['lab@example.invalid'],cc:[],bcc:[],subject:'受控实验',body:'正文标记44',files:[{name:'样本.txt',bytes:Buffer.from('abc')}]}
const changed={...form,to:['other@example.invalid']}
function using(t){
  const dir=mkdtempSync(join(tmpdir(),'form-')),path=join(dir,'receipts.db'),box=join(dir,'outbox.db')
  const opened=[]
  t.after(()=>{for(const sim of opened)sim.close();rmSync(dir,{recursive:true,force:true})})
  const start=()=>{const app=new MailRehearsal(path,box);opened.push(app);return app}
  return {start,stop:app=>{app.close();opened.splice(opened.indexOf(app),1)},open:()=>new DatabaseSync(box),path,box}
}
function ready(app,who=scope){
  const view=app.review(who,form,form,100)
  app.approve(who,view,form,101)
  return view
}
test('synthetic addresses only, request is checked independently and no authority from review alone',t=>{
  const app=using(t).start()
  assert.throws(()=>app.review(scope,{...form,to:['lab@somewhere.test']},form),/envelope/)
  assert.throws(()=>app.review(scope,form,changed),/match/)
  const view=app.review(scope,form,form,100)
  assert.throws(()=>app.exercise(scope,view,form,'',105),/stale/)
  assert.throws(()=>app.approve(scope,view,form,106),/stale/)
  assert.deepEqual(app.lookup(scope),{state:'draft'})
})
test('changes to displayed values, hidden recipient, attachment bytes and owner invalidate consent',t=>{
  const app=using(t).start()
  for(const delta of [changed,{bcc:['blind@example.invalid']},{cc:['cc@example.invalid']},{subject:form.subject+' '},{body:'正文标记43'},
    {files:[{name:'样本.txt',bytes:Buffer.from('abd')}]},{files:[]}]){
    const view=ready(app)
    assert.throws(()=>app.exercise(scope,view,{...form,...delta},'',102),/changed/)
    assert.throws(()=>app.exercise(scope,view,form,'',103),/stale/)
  }
  for(const delta of [{tab:'other'},{grant:'next'},{revision:5},{device:'unit-2'},{session:'again'},{draft:'lesson-008'}]){
    const view=ready(app)
    assert.throws(()=>app.exercise({...scope,...delta},view,form,'',102),/changed/)
  }
  const stale=ready(app)
  assert.throws(()=>app.exercise(scope,stale,form,'',60100),/stale/)
  const revoked=ready(app)
  app.invalidate()
  assert.throws(()=>app.exercise(scope,revoked,form,'',102),/stale/)
  const redrawn=app.review(scope,form,form)
  redrawn.form.to[0]='other@example.invalid'
  assert.throws(()=>app.approve(scope,redrawn,form),/changed/)
  assert.equal(form.to[0],'lab@example.invalid')
  assert.equal(app.lookup(scope).state,'draft')
})
test('draft claim survives two sessions and a different peer cannot retrieve another receipt',t=>{
  const f=using(t),a=f.start(),b=f.start(),other={...scope,device:'unit-2',session:'peer-2',grant:'extra'}
  const av=ready(a),bv=ready(b,other)
  const result=a.exercise(scope,av,form,'',102)
  assert.equal(result.state,'verified')
  assert.equal(b.exercise(other,bv,form,'',103).state,'conflict')
  assert.deepEqual(b.lookup(other),{state:'conflict'})
  assert.deepEqual(a.lookup(scope),result)
  const box=f.open()
  try{assert.equal(box.prepare('SELECT count(*) n FROM simulated').get().n,1)}finally{box.close()}
})
for(const fault of ['before','after']){
  test('offline '+fault+' simulated write only reconciles on reopen, never resubmits',t=>{
    const f=using(t),a=f.start(),view=ready(a)
    assert.throws(()=>a.exercise(scope,view,form,fault,104),/offline|lost/)
    f.stop(a)
    const b=f.start(),result=b.lookup(scope)
    assert.equal(result.state,fault==='after'?'verified':'unknown')
    for(let n=0;n<20;n++)assert.deepEqual(b.lookup(scope),result)
    assert.throws(()=>b.review(scope,form,form),/previous/)
    assert.throws(()=>b.exercise(scope,view,form,'',109),/stale/)
    f.stop(b)
    const box=f.open()
    try{assert.equal(box.prepare('SELECT count(*) n FROM simulated').get().n,fault==='after'?1:0)}finally{box.close()}
    for(const path of [f.path,f.box,f.path+'.mail-claims'])for(const s of [...form.to,form.subject,form.body,form.files[0].name])assert(!readFileSync(path).includes(s))
  })
}
test('wrong outbox entry never validates even with a matching draft',t=>{
  const f=using(t),a=f.start(),view=ready(a)
  assert.throws(()=>a.exercise(scope,view,form,'after',104),/lost/)
  const box=f.open()
  try{box.exec("UPDATE simulated SET fingerprint='wrong'")}finally{box.close()}
  assert.equal(a.lookup(scope).state,'unknown')
})

test('rehearsal claims do not extend or invalidate the desktop task index',t=>{
  const f=using(t),app=f.start()
  const receipt=app.exercise(scope,ready(app),form,'',102)
  f.stop(app)
  const db=new DatabaseSync(f.path,{readOnly:true})
  try{
    const extra=db.prepare("SELECT name FROM sqlite_schema WHERE name IN ('simulated','attempts')").all()
    assert.deepEqual(extra,[])
  }finally{db.close()}
  assert.deepEqual(f.start().lookup(scope),receipt)
})
