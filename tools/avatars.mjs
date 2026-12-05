import sharp from 'sharp'
const {data,info:{width:w,height:h}}=await sharp('assets/team.png').ensureAlpha().raw().toBuffer({resolveWithObject:true})
const tags=new Int32Array(w*h)
function region(start,tag,filter,visit){
  const q=[start];tags[start]=tag
  for(let i=0;i<q.length;i++){
    const a=q[i],x=a%w,y=Math.floor(a/w)
    visit?.(x,y)
    for(const b of [x?a-1:-1,x+1<w?a+1:-1,a-w,a+w]){
      if(b>=0&&b<w*h&&!tags[b]&&filter(b*4)){q.push(b);tags[b]=tag}
    }
  }
  return q.length
}
region(0,-1,i=>Math.min(data[i],data[i+1],data[i+2])>=198)
const cells=[]
let tag=0
for(let k=0;k<tags.length;k++)if(!tags[k]){
  let l=w,r=0,t=h,b=0
  const area=region(k,++tag,()=>true,(x,y)=>{l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y)})
  if(area>10000)cells.push({l,r,t,b,tag,idx:4*Math.floor(2*(b+t)/h)+Math.floor(2*(l+r)/w)+1})
}
if(cells.length!==16||new Set(cells.map(a=>a.idx)).size!==16)throw Error('Check sprite borders')
for(const {l,r,t,b,tag,idx} of cells){
  const width=r-l+1,height=b-t+1,buf=Buffer.alloc(width*height*4)
  for(let y=t;y<=b;y++)for(let x=l;x<=r;x++){
    const k=y*w+x
    if(tags[k]===tag)buf.writeUInt32LE(data.readUInt32LE(k*4),4*((y-t)*width+x-l))
  }
  await sharp(buf,{raw:{width,height,channels:4}}).resize(160,160,{fit:'contain',background:'#0000'}).webp({quality:94}).toFile('assets/agent-'+idx+'.webp')
}
