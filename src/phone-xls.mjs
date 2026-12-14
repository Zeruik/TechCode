import {read,find} from 'cfb'

// Excel 97–2003 BIFF8. Never evaluate formula tokens or follow links. Read
// only visible worksheet substreams and the shared strings they reference.
const ensure=ok=>{if(!ok)throw Error('Unsupported or damaged workbook')}
function records(buf,offset,type){
  const list=[]
  while(offset+4<=buf.length){
    const id=buf.readUInt16LE(offset),n=buf.readUInt16LE(offset+2)
    offset+=4
    ensure(n<=8224&&offset+n<=buf.length&&list.length<65000)
    const data=buf.subarray(offset,offset+n)
    if(!list.length)ensure(id===0x809&&data.readUInt16LE(0)===0x600&&data.readUInt16LE(2)===type)
    if(id===0xa)return list
    ensure(id!==0x2f) // FILEPASS
    list.push({id,data})
    offset+=n
  }
  ensure(false)
}
function strings(chunks,count,skip){
  // CONTINUE prefixes character data with a fresh width flag, but the
  // string headers, rich-text runs and phonetic extensions do not have one.
  let index=0,at=skip
  const pieces=[]
  const take=n=>{
    const out=[]
    while(n>0){
      while(chunks[index]&&at===chunks[index].length){index++;at=0}
      ensure(chunks[index]&&at<chunks[index].length)
      const size=Math.min(n,chunks[index].length-at)
      out.push(chunks[index].subarray(at,at+size))
      at+=size;n-=size
    }
    return Buffer.concat(out)
  }
  for(let i=0;i<count;i++){
    const head=take(3),flags=head[2]
    let left=head.readUInt16LE(0),wide=flags&1,str=''
    const runs=flags&8?take(2).readUInt16LE(0):0
    const extra=flags&4?take(4).readUInt32LE(0):0
    while(left){
      if(at===chunks[index].length){
        ensure(chunks[++index]?.length>1)
        wide=chunks[index][0]&1;at=1
      }
      const width=wide?2:1,chars=Math.min(left,Math.floor((chunks[index].length-at)/width))
      ensure(chars>0)
      str+=take(chars*width).toString(wide?'utf16le':'latin1')
      left-=chars
    }
    take(4*runs+extra)
    pieces.push(str)
  }
  return pieces
}
function rk(n){
  const raw=Buffer.alloc(8)
  raw.writeInt32LE(n&~3,4)
  return (n&2?n>>2:raw.readDoubleLE(0))/(n&1?100:1)
}
function continued(list,i){
  const chunks=[list[i].data]
  while(list[++i]?.id===0x3c)chunks.push(list[i].data)
  return chunks
}
export function readXls(raw,add){
  const file=read(raw,{type:'array'})
  const bytes=Buffer.from(find(file,'/Workbook').content)
  ensure(bytes.length>0&&bytes.length<=raw.length)
  const global=records(bytes,0,5),sheets=[]
  let shared
  for(const [i,{id,data}] of global.entries()){
    if(id===0xfc){
      const count=data.readUInt32LE(4)
      ensure(!shared&&count<=50000)
      shared=strings(continued(global,i),count,8)
    }
    if(id!==0x85)continue
    ensure(data.length>=8&&data[6]>0&&data[6]<=31&&sheets.length<100)
    if(data[4]!==0||data[5]!==0)continue
    const end=8+data[6]*(data[7]&1?2:1)
    ensure(end<=data.length)
    const name=data.toString(data[7]&1?'utf16le':'latin1',8,end)
    sheets.push({name,pos:data.readUInt32LE(0)})
  }
  const seen=new Set()
  for(const {name,pos} of sheets){
    ensure(!seen.has(pos));seen.add(pos)
    const list=records(bytes,pos,0x10),rows=new Map()
    const hiddenRows=new Set(),hiddenCols=new Set()
    for(const {id,data} of list){
      if(id===0x208&&data.readUInt16LE(12)&32)hiddenRows.add(data.readUInt16LE(0))
      if(id===0x7d&&data.readUInt16LE(8)&1){
        const end=data.readUInt16LE(2)
        for(let j=data.readUInt16LE(0);j<=Math.min(255,end);j++)hiddenCols.add(j)
      }
    }
    let cells=0,total=0
    function put(row,col,v){
      if(hiddenRows.has(row)||hiddenCols.has(col)||v==='')return
      ensure(v!=null&&(typeof v!=='number'||Number.isFinite(v)))
      const value=String(v)
      ensure(row<500&&col<100&&++cells<=16000&&(total+=value.length)<=400000)
      const values=rows.get(row+1)||[]
      ensure(values[col]==null)
      values[col]=value
      rows.set(row+1,values)
    }
    for(const [i,{id,data:b}] of list.entries()){
      if(![0xfd,0x203,0x27e,0xbd,0x205,0x204,0x6].includes(id))continue
      const row=b.readUInt16LE(0),col=b.readUInt16LE(2)
      switch(id){
        case 0xfd:put(row,col,shared?.[b.readUInt32LE(6)]);break // LABELSST
        case 0x203:put(row,col,b.readDoubleLE(6));break
        case 0x27e:put(row,col,rk(b.readInt32LE(6)));break
        case 0xbd:{ // MULRK
          const last=b.readUInt16LE(b.length-2)
          ensure(last>=col&&b.length===6*(last-col+1)+6)
          for(let j=col;j<=last;j++)put(row,j,rk(b.readInt32LE(6+6*(j-col))))
          break
        }
        case 0x205:put(row,col,b[7]?'[单元格错误]':b[6]?'TRUE':'FALSE');break
        case 0x204:put(row,col,strings(continued(list,i),1,6)[0]);break
        case 0x6:
          if(b.readUInt16LE(12)!==0xffff)put(row,col,b.readDoubleLE(6))
          else if(b[6]===0&&list[i+1]?.id===0x207)put(row,col,strings(continued(list,i+1),1,0)[0])
          else put(row,col,b[6]===1?b[8]?'TRUE':'FALSE':b[6]===2?'[公式错误]':'[公式无缓存值]')
          break
      }
    }
    add(name,rows)
  }
}
