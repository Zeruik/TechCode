import path from 'node:path'
import {put,read} from './store.mjs'
export function dateKey(d=new Date()){
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
}
export class Metrics{
  constructor(dir){
    this.file=path.join(dir,'usage.json')
    this.rows=read(this.file,[])
  }
  add(u){
    const day=dateKey(),role=u.worker?'worker':'lead'
    let row=this.rows.findLast(x=>x.date===day&&x.role===role&&x.model===u.model&&x.provider===u.provider)
    if(!row){row={date:day,role,model:u.model,provider:u.provider,input:0,output:0,cached:0,reasoning:0,calls:0,unknown:0};this.rows.push(row)}
    row.calls++
    if(u.input==null||u.output==null)row.unknown++
    for(const key of ['input','output','reasoning','cached'])if(Number.isSafeInteger(u[key])&&u[key]>0)row[key]+=u[key]
    put(this.file,this.rows)
  }
}
