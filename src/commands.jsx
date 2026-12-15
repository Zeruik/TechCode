import {useState,useLayoutEffect,useRef} from 'react'
import {Blocks,Target,Infinity as InfinityIcon,BookOpen,Users,Puzzle,Clipboard,Globe,CalendarClock,Paperclip,FileText} from 'lucide-react'
import {tr,language} from './i18n.mjs'
export function Commands({area,draft,D,focus,modal,act,skills,word,tools}){
  const box=useRef(),[pick,P]=useState(0),[dismissed,H]=useState(false)
  const q=draft.slice(1).toLowerCase()
  const items=[
    ['goal','目标','目标模式',Target,()=>modal({type:'goal'})],
    ['persistent','持续','持续模式',InfinityIcon,()=>modal({type:'goal',preferred:'persistent'})],
    ['plan','计划','本轮只读规划',BookOpen,()=>D('/plan ')],
    ['team','分工','先分工',Users,()=>D(language()==='zh-CN'?'/分工 ':'/team ')],
    ['skill','技能','插件与技能',Puzzle,()=>modal({type:'ext'})],
    ['file','文件','引用本机文件',Paperclip,()=>act('attach')],
    ...(word?[['分章写Word','word','分章写 Word · 标题 | 段号范围 | 每段最少汉字数',FileText,
      ()=>D('/分章写Word 湖岸观察.docx\n上游水源 | 1-12 | 15\n湿地保护 | 13-24 | 15')]]:[]),
    ['capture','抓取','粘贴其他应用的文字',Clipboard,async()=>{const text=await act('pasteText');if(text)D(v=>v+text)}],
    ['research','联网','联网搜索',Globe,()=>D(language()==='zh-CN'?'/联网 ':'/research ')],
    ['web','浏览器','浏览器',Globe,()=>act('browser')],
    ['schedule','定时','定时任务',CalendarClock,()=>modal({type:'timed'})],
    ...(tools?[['tools','快应用','快应用',Blocks,()=>act('localTools')]]:[]),
    ...skills.slice(0,100).map(r=>[r.name,'',r.name,Puzzle,()=>modal({type:'ext',name:r.name}),true])
  ].filter(([key,zh,name])=>key.toLowerCase().startsWith(q)||zh.toLowerCase().startsWith(q)||tr(name).toLowerCase().includes(q)).slice(0,14)
  function choose(i){D('');focus();items[i][4]()}
  useLayoutEffect(()=>{P(0);H(false)},[draft])
  useLayoutEffect(()=>{
    const list=box.current,node=area.current
    if(!list||!node)return
    function size(){
      list.style.maxHeight=Math.max(74,Math.min(294,list.parentElement.getBoundingClientRect().top-node.closest('.stage').getBoundingClientRect().top-12))+'px'
      const row=list.children[pick]
      if(row)list.scrollTop=Math.max(row.offsetTop+row.offsetHeight-list.clientHeight,Math.min(row.offsetTop,list.scrollTop))
    }
    function press(e){
      if(e.isComposing||e.keyCode===229||e.shiftKey||e.ctrlKey||!['ArrowUp','ArrowDown','Escape','Enter','Tab'].includes(e.key))return
      e.preventDefault();e.stopPropagation()
      if(e.key==='Escape')H(true)
      else if(e.key==='Enter'||e.key==='Tab')choose(Math.min(pick,items.length-1))
      else P((pick+items.length+(e.key==='ArrowDown'?1:-1))%items.length)
    }
    function outside(e){if(!list.contains(e.target)&&e.target!==node)H(true)}
    size()
    node.addEventListener('keydown',press)
    addEventListener('resize',size)
    addEventListener('pointerdown',outside)
    return ()=>{node.removeEventListener('keydown',press);removeEventListener('resize',size);removeEventListener('pointerdown',outside)}
  })
  if(dismissed||!items.length)return null
  return <div className="slashHost"><div role="listbox" className="slashList" ref={box}>
    {items.map(([key,zh,name,Icon,,skill],i)=><button role="option" aria-selected={pick===i} key={i} onClick={()=>choose(i)}>
      <Icon size={15}/><span className="truncate">{skill?name:tr(name)}</span>{!skill&&<small>/{key}</small>}
    </button>)}
  </div></div>
}
