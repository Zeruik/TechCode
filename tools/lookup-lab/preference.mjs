// Standalone experiment. Only a user-selected presentation preference is
// stored. No customer text, prompt, tool grant or model is accepted here.
import {DatabaseSync} from 'node:sqlite'
import {randomUUID} from 'node:crypto'

const layouts=new Map([
  ['completed-first',['已完成','下一步']],
  ['next-first',['下一步','已完成']]
])
const title='仅用于本项目的内部日报'
const allowed=t=>t?.document==='daily'&&t?.audience==='team'&&t?.allowMemory===true&&t?.customFormat===false
function check(ok){if(!ok)throw Error('Preview changed or outside the authorized scope')}
function cards(layout){
  const labels=layouts.get(layout)
  check(labels)
  return Object.freeze([
    {state:'apply',title:'内部日报',text:labels.map(key=>key+'：…').join('\n')},
    {state:'skip',title:'同一件事写给客户',text:'不使用内部栏目，保留收件人的格式。'},
    {state:'withdraw',title:'撤回后再写日报',text:'不再提供这条格式。已经生成的文件不会改变。'}
  ].map(Object.freeze))
}

export class TrialBook {
  #db
  #identity
  #preview
  #read
  constructor(file,readAuthority){
    this.#read=readAuthority
    this.#identity=this.#scope()
    this.#db=new DatabaseSync(file)
    this.#db.exec('PRAGMA trusted_schema=OFF; PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS rules (scope TEXT PRIMARY KEY, revision TEXT NOT NULL, layout TEXT);')
  }
  #scope(){
    const {project,epoch,permitted}=this.#read()
    check(permitted===true&&[project,epoch].every(x=>typeof x==='string'&&/^[a-z0-9-]{1,64}$/.test(x)))
    return project+':'+epoch
  }
  current(){
    check(this.#scope()===this.#identity)
    const row=this.#db.prepare('SELECT revision,layout FROM rules WHERE scope=?').get(this.#identity)
    if(!row)return {revision:null,layout:null}
    check(typeof row.revision==='string'&&row.revision.length===36&&(row.layout===null||layouts.has(row.layout)))
    return {revision:row.revision,layout:row.layout}
  }
  preview(layout){
    this.#preview=undefined
    const previous=this.current()
    const sample=Object.freeze({title,layout,cards:cards(layout),replaces:previous.layout,revision:previous.revision})
    this.#preview=sample
    return sample
  }
  #save(previous,layout){
    const id=randomUUID()
    check(this.#scope()===this.#identity)
    const result=previous===null?
      this.#db.prepare('INSERT OR IGNORE INTO rules VALUES (?,?,?)').run(this.#identity,id,layout):
      this.#db.prepare('UPDATE rules SET revision=?,layout=? WHERE scope=? AND revision=?').run(id,layout,this.#identity,previous)
    check(result.changes===1)
    return id
  }
  confirm(sample){
    check(sample&&sample===this.#preview)
    this.#preview=undefined
    return this.#save(sample.revision,sample.layout)
  }
  withdraw(revision){
    this.#preview=undefined
    check(revision&&revision===this.current().revision&&this.current().layout)
    return this.#save(revision,null)
  }
  resolve(task){
    const {layout,revision}=this.current()
    if(!layout||!allowed(task))return null
    return Object.freeze({reason:title,revision,labels:[...layouts.get(layout)],
      format:'仅两行，每行用下列栏目名与全角冒号开头，按给定顺序输出，不另加标题或空行。\n'+cards(layout)[0].text})
  }
  close(){this.#preview=undefined;this.#db.close()}
}
