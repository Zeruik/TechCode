// An offline sizing fixture. This hash encoder is a deliberately weak control,
// not an embedding model or a lookup path for production documents.
import {createHash} from 'node:crypto'

const topics=[
  ['演示文稿','幻灯片','slides'],['退出码','返回码','exit status'],['缓存','快取','cache'],
  ['电子表格','工作簿','spreadsheet'],['归档','存档','archive'],['连接','连线','connection'],
  ['回滚','还原','rollback'],['审批','核准','approval'],['录音','录制声音','recording'],
  ['噪声','噪音','noise'],['检查点','恢复点','checkpoint'],['目录','文件夹','folder']
]
const labels=['溪桥','暮云','野渡','雪岭','山麓','清茶','小径','晚霞','渔火','海湾']
const date=i=>new Date(Date.UTC(2026,0,i+1)).toISOString().slice(0,10)
export function material(size){
  if(!Number.isSafeInteger(size)||size<200)throw Error('Invalid fixture size')
  const rows=[],gold=[]
  const add=(body,anchor)=>{
    const n=rows.length
    rows.push({project:'blue',root:n%2?'one':'two',allowed:true,document:'doc-'+n,chunk:'1',version:'r1',anchor,body})
  }
  for(const [index,[word,same,english]] of topics.entries()){
    for(let n=0;n<labels.length;n++){
      const tag=labels[n],anchor='memo-'+index+'-'+n
      add(word+' '+tag+' 记录',anchor)
      const selector=(n+index)%3
      gold.push({group:['literal','alternate','cross-language'][selector],
        query:[word,same,english][selector]+' '+tag,anchor})
    }
  }
  for(let n=0;n<20;n++){
    const serial='FW'+(7840+n)
    add(serial+' build report','build-'+n)
    gold.push({group:'id',query:serial,anchor:'build-'+n})
    add('测量日期 '+date(n),'day-'+n)
    gold.push({group:'date',query:date(n),anchor:'day-'+n})
    gold.push({group:'unanswerable',query:'FW'+(8647+n),anchor:null})
    gold.push({group:'unanswerable',query:'未收录湖泊 '+date(n+30),anchor:null})
  }
  for(let n=rows.length;n<size;n++){
    const word=topics[n%topics.length][0]
    add(word+' 对照样本 branch '+(n*5+1)+' '+date(n+90),'distractor-'+n)
  }
  return {rows,gold}
}

// Independent of the index. A fixed dictionary and feature hashing (including
// collisions) give controlled same-dimensional revisions. Neither encoder
// receives the answers. Do not interpret this as a real model quality result.
export function control(revision='v1'){
  const vocab=new Map(topics.slice(0,9).flatMap(([word,...other])=>[word,...other].map(s=>[s,word])))
  const dim=64
  return Object.freeze({
    encoder:'synthetic-hash',revision,prepare:'nfkc-1',chunker:'line-1',dim,distance:'cosine',normalize:'l2',
    encode(text){
      const words=text.normalize('NFKC').toLowerCase().replace('exit status','exit_status').split(/\s+/u)
      const vector=new Float32Array(dim)
      for(const term of words){
        const feature=vocab.get(term.replace('_',' '))||term
        const bytes=createHash('sha256').update(revision+'|'+feature).digest()
        vector[bytes[0]%dim]+=1
        vector[bytes[1]%dim]+=0.5
      }
      return vector
    }
  })
}
