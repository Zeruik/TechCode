import {logic} from './logic-runtime.mjs'
import {redact} from './providers.mjs'
const utf=raw=>new TextDecoder().decode(raw)
function xml(raw){
  const s=raw?utf(raw):'<none/>'
  if(/<!DOCTYPE|<!ENTITY/i.test(s)||s.length>12500000)throw Error('文件超出预览范围。')
  const d=new DOMParser().parseFromString(s,'application/xml')
  if(d.querySelector('parsererror'))throw Error('文档格式不正确。')
  return d.documentElement
}
const all=(el,tag)=>Array.from(el?.getElementsByTagNameNS('*',tag)||[])
const sub=(el,tag)=>Array.from(el?.children||[]).find(e=>e.localName===tag)
const field=(el,key)=>sub(el,key)?.getAttribute('w:val')
const text=n=>redact(all(n,'t').map(t=>t.textContent).join(''))
const rels=raw=>new Map(all(xml(raw),'Relationship').filter(r=>r.getAttribute('TargetMode')!=='External').map(r=>[r.getAttribute('Id'),r.getAttribute('Target')]))
function base64(bytes){
  let encoded=''
  for(let i=0;i<bytes.length;i+=24576)encoded+=btoa(String.fromCharCode(...bytes.subarray(i,i+24576)))
  return encoded
}
function image(raw,type){
  if(!raw||raw.length>15000000)return
  return 'data:image/'+type+';base64,'+base64(raw)
}
// SVG is rasterised by the browser in an <img>, but the source can still point
// at external resources. Strip scripts, foreign content and non-inline links
// before building a data URL; the preview renderer never parses SVG as HTML.
function svgPicture(raw){
  if(!raw||raw.length>2*1024*1024)throw Error('SVG 文件过大，最大 2 MB。')
  const source=utf(raw)
  if(/<!DOCTYPE|<!ENTITY/i.test(source))throw Error('SVG 含有不支持的声明。')
  const doc=new DOMParser().parseFromString(source,'image/svg+xml')
  if(doc.querySelector('parsererror')||doc.documentElement?.localName!=='svg')throw Error('SVG 格式不正确。')
  doc.querySelectorAll('script,foreignObject,iframe,object,embed,audio,video').forEach(el=>el.remove())
  for(const el of doc.querySelectorAll('*')){
    for(const attr of [...el.attributes]){
      const name=attr.name.toLowerCase()
      if(name.startsWith('on')){el.removeAttribute(attr.name);continue}
      if(name==='href'||name==='xlink:href'){
        const value=attr.value.trim()
        if(!/^#|^data:image\/(?:png|jpe?g|webp|gif);base64,/i.test(value))el.removeAttribute(attr.name)
        continue
      }
      if(name==='style'&&/url\(\s*['"]?(?!data:|#)/i.test(attr.value))el.removeAttribute(attr.name)
    }
  }
  for(const style of doc.querySelectorAll('style')){
    if(/@import|url\(\s*['"]?(?!data:|#)/i.test(style.textContent||''))style.remove()
  }
  for(const el of doc.querySelectorAll('image,use')){
    if(!el.getAttribute('href')&&!el.getAttribute('xlink:href'))el.remove()
  }
  const text=new XMLSerializer().serializeToString(doc.documentElement)
  return 'data:image/svg+xml;base64,'+base64(new TextEncoder().encode(text))
}
const size=(v,def,max=64)=>+v>0?Math.min(+v,max):def

function docx(data){
  const body=sub(xml(data['word/document.xml']),'body')
  if(!body)throw Error('未找到 Word 正文。')
  const links=rels(data['word/_rels/document.xml.rels'])
  const styles=new Map(all(xml(data['word/styles.xml']),'style').map(s=>[s.getAttribute('w:styleId'),s]))
  let total=0,images=0
  function format(r){
    if(!r)return {}
    const s={},color=field(r,'color'),font=field(r,'sz')
    if(/^[a-f\d]{6}$/i.test(color))s.color='#'+color
    if(font)s.fontSize=size(font*2/3,16)
    if(sub(r,'b'))s.fontWeight=field(r,'b')==='0'?400:700
    if(sub(r,'i'))s.fontStyle='italic'
    if(sub(r,'u'))s.textDecoration='underline'
    return s
  }
  function para(el,k){
    const props=sub(el,'pPr'),sty=styles.get(field(props,'pStyle')),align=field(props,'jc')||field(sub(sty,'pPr'),'jc')
    const spacing=sub(props,'spacing')
    const style={...format(sub(sty,'rPr')),textAlign:({left:'left',right:'right',center:'center',both:'justify'})[align],
      textIndent:size(sub(props,'ind')?.getAttribute('w:firstLine')/15,0,128),marginTop:size(spacing?.getAttribute('w:before')/15,0,96),marginBottom:size(spacing?.getAttribute('w:after')/15,5,96)}
    return <p key={k} style={style}>{sub(props,'numPr')&&'•　'}{all(el,'r').slice(0,900).map((r,i)=>{
      if(++total>18000)return null
      const nodes=Array.from(r.children)
      return <span key={i} style={format(sub(r,'rPr'))}>{nodes.map((n,j)=>{
        if(n.localName==='t')return redact(n.textContent)
        if(n.localName==='tab')return '\t'
        if(n.localName==='br')return <br key={j}/>
        if(n.localName==='drawing'&&++images<=60){
          const key=links.get(all(n,'blip')[0]?.getAttribute('r:embed'))||''
          const raw=data['word/'+key]
          if(raw&&/^media\//.test(key)){
            const src=image(raw,/png$/i.test(key)?'png':'jpeg')
            if(src)return <img key={j} src={src} width={size(all(n,'extent')[0]?.getAttribute('cx')/9525,460,606)} alt="插图"/>
          }
        }
      })}</span>
    })}</p>
  }
  function table(el,key){
    return <table key={key}><tbody>{Array.from(el.children).filter(n=>n.localName==='tr').slice(0,350).map((r,i)=><tr key={i}>{Array.from(r.children).filter(t=>t.localName==='tc').slice(0,70).map((c,k)=><td key={k} colSpan={size(field(sub(c,'tcPr'),'gridSpan'),1)}>{all(c,'p').slice(0,70).map(para)}</td>)}</tr>)}</tbody></table>
  }
  const blocks=[];let pos=0
  for(const el of body.children){
    if(++pos>5000||total>18000){blocks.push(<p key="end">后续内容已省略</p>);break}
    if(sub(sub(el,'pPr'),'pageBreakBefore'))blocks.push(null)
    if(el.localName==='p')blocks.push(para(el,pos))
    if(el.localName==='tbl')blocks.push(table(el,pos))
    if(all(el,'br').some(b=>b.getAttribute('w:type')==='page'))blocks.push(null)
  }
  return {blocks,note:'Word · 简化排版，分页与原件可能不同'}
}
export function column(n){
  let label=''
  for(n++;n;n=Math.floor((n-1)/26))label=String.fromCharCode(65+(n-1)%26)+label
  return label
}
function xlsx(data){
  const links=rels(data['xl/_rels/workbook.xml.rels'])
  const strings=all(xml(data['xl/sharedStrings.xml']),'si').map(text)
  const wb=xml(data['xl/workbook.xml']),d1904=sub(wb,'workbookPr')?.getAttribute('date1904')==='1'
  const xfs=sub(xml(data['xl/styles.xml']),'cellXfs')
  const sheets=all(wb,'sheet').filter(n=>!['hidden','veryHidden'].includes(n.getAttribute('state'))).slice(0,100).map(el=>{
    const name=redact(el.getAttribute('name')),file=links.get(el.getAttribute('r:id'))||''
    return {name,get(){
      const raw=data[file.startsWith('/')?file.slice(1):'xl/'+file]
      const rows=[]
      let count=0
      for(const row of all(xml(raw),'row')){
        if(rows.length>=500||count>16000)break
        const cells=[]
        for(const c of all(row,'c')){
          const col=c.getAttribute('r')?.match(/^[A-Z]+/)?.[0]
          const ix=col?Array.from(col).reduce((n,t)=>n*26+t.charCodeAt(0)-64,0)-1:cells.length
          if(ix>=100)continue
          count++
          const v=sub(c,'v')?.textContent||'',t=c.getAttribute('t'),f=sub(c,'f')?.textContent
          const fmt=+xfs?.children[+c.getAttribute('s')]?.getAttribute('numFmtId')
          let value=t==='s'?strings[+v]||'':t==='inlineStr'?text(c):t==='b'?v==='1'?'TRUE':'FALSE':v|| (f?'='+f:'')
          if((!t||t==='n')&&v&&+v>60&&+v<2900000&&[14,15,16,17,22].includes(fmt))value=new Date((+v-(d1904?24107:25569))*86400000).toISOString().slice(0,fmt===22?16:10).replace('T',' ')
          cells[ix]=redact(value).slice(0,3000)
        }
        rows.push([row.getAttribute('r')||rows.length+1,cells])
      }
      return rows
    }}
  })
  return {sheets,note:'Excel · 显示缓存值，不计算公式或载入外部数据'}
}
function csv(input,sep){
  const rows=[];let cells=[],text='',quote=false
  for(let i=0;i<=input.length;i++){
    const c=input[i]
    if(!c&&!quote&&!cells.length&&!text&&input[i-1]==='\n')break
    if(c==='"'){
      if(quote&&input[i+1]==='"'){text+='"';i++}else quote=!quote
    }else if(!c||!quote&&(c===sep||c==='\n')){
      if(cells.length<100)cells.push(redact(text.replace(/\r$/,'')).slice(0,3000))
      text=''
      if(c!==sep){rows.push([rows.length+1,cells]);cells=[];if(rows.length>=500)break}
    }else text+=c
  }
  return rows
}
function tableSample(input){
  // Give a delimiter rule a bounded logical header, not delimiters inside values.
  const sample=input.slice(0,2048)
  let quote=false,out=''
  for(let i=0;i<sample.length;i++){
    const c=sample[i]
    if(c==='"'){
      if(quote&&sample[i+1]==='"'){i++;continue}
      quote=!quote
      out+='"'
    }else if(!quote){
      if(c==='\r'||c==='\n')return out
      out+=c
    }
  }
  return quote?'':out
}
export function decode(ext,bytes,interactive=false){
  if(/^(png|jpg|jpeg|webp|gif)$/.test(ext))return {picture:image(bytes,ext==='jpg'?'jpeg':ext),note:'图片'}
  const videoType={mp4:'video/mp4',webm:'video/webm',ogv:'video/ogg',mov:'video/quicktime'}[ext]
  if(typeof videoType==='string')return {video:new Blob([bytes],{type:videoType}),note:'视频'}
  if(ext==='svg')return {svg:svgPicture(bytes),note:'SVG · 静态预览，脚本与外部资源已移除'}
  if(ext==='csv'||ext==='tsv')return {sheets:[{name:ext.toUpperCase(),get:()=>{
    const text=utf(bytes)
    const sep=interactive?logic('table',tableSample(text),ext):(ext==='tsv'?'\t':',')
    return csv(text,sep)
  }}],note:'表格 · UTF-8'}
  if(ext==='md')return {markdown:redact(utf(bytes).slice(0,200000)),note:'Markdown · 最多显示 20 万字符'}
  if(ext==='pdf')return {bytes,note:'PDF · 只读'}
  return new Promise((resolve,reject)=>{
    const worker=new Worker('./worker-office.js')
    const timer=setTimeout(()=>{worker.terminate();reject(Error('预览超时。'))},12000)
    worker.onmessage=({data:{error,data,legacy}})=>{
      worker.terminate();clearTimeout(timer)
      try{
        if(error)throw Error('文件过大、加密或格式不支持。')
        if(ext==='docx')resolve(docx(data))
        else if(ext==='doc')resolve({blocks:redact(legacy).split('\r').slice(0,5000).map((v,i)=><p key={i}>{v}</p>),note:'Word 97–2003 · 正文预览'})
        else if(ext==='xlsx')resolve(xlsx(data))
        else if(ext==='pptx'){
          const manifest=data['ppt/presentation.xml']
          const relationships=data['ppt/_rels/presentation.xml.rels']||data['ppt/presentation.xml.rels']
          if(!manifest||!relationships)throw Error('幻灯片目录不完整。')
          const targets=rels(relationships)
          const keys=all(xml(manifest),'sldId').slice(0,240).map(el=>{
            const id=el.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id')||el.getAttribute('r:id')
            const target=targets.get(id)||''
            const name=target.startsWith('/ppt/')?target.slice(1):'ppt/'+target
            if(!/^ppt\/slides\/[^/\\]+\.xml$/i.test(name)||!data[name])throw Error('幻灯片目录不完整。')
            return name
          })
          const slides=keys.map((key,index)=>{
            const shapes=[],byObject=new Map()
            for(const para of all(xml(data[key]),'p')){
              const line=text(para)
              if(!line)continue
              let owner=para.parentElement
              while(owner?.parentElement&&!['sp','graphicFrame','cxnSp'].includes(owner.localName))owner=owner.parentElement
              let shape=byObject.get(owner)
              if(!shape){
                const info=all(owner,'cNvPr')[0],placeholder=all(owner,'ph')[0]
                shape={id:info?.getAttribute('id'),name:info?.getAttribute('name')||'',role:placeholder?.getAttribute('type')||'',lines:[]}
                shapes.push(shape);byObject.set(owner,shape)
              }
              shape.lines.push(line)
            }
            return {page:index+1,key,shapes}
          })
          resolve({slides,blocks:slides.flatMap(({key,page,shapes})=>[null,<div key={key}><b>{page} / {slides.length}</b>{shapes.map((shape,j)=><div key={shape.id||j}>{shape.lines.map((line,k)=><p key={k}>{line}</p>)}</div>)}</div>]),note:'幻灯片 · 文字预览'})
        }else throw Error('此格式无法预览。')
      }catch(e){reject(e)}
    }
    worker.postMessage({ext,bytes})
  })
}
