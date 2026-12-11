import {logic} from './logic-runtime.mjs'
import MarkdownIt from 'markdown-it'
import hljs from 'highlight.js/lib/common'
import katex from 'katex'
import {tr} from './i18n.mjs'

const md=new MarkdownIt({html:false,breaks:true,linkify:false})
const escape=md.utils.escapeHtml
// Chinese prose often omits whitespace between a bold label and the next word.
md.inline.ruler.before('emphasis','cjkBoldLabel',(state,silent)=>{
  if(!state.src.startsWith('**',state.pos))return false
  const match=/^\*\*([^\s*\\`_[\]<>][^*\\`_[\]<>\n]{0,200}?[：，。！？；」』）])\*\*(?=[\p{Script=Han}])/u.exec(state.src.slice(state.pos,state.pos+210))
  if(!match)return false
  if(!silent){
    state.push('strong_open','strong',1)
    state.push('text','',0).content=match[1]
    state.push('strong_close','strong',-1)
  }
  state.pos+=match[0].length
  return true
})
function math(tex,displayMode,env){
  if(tex.length>4000||++env.formulas>120||/\\(?:[gx]?def|(?:re)?newcommand|let|global|includegraphics|href|html|url)/i.test(tex))
    return escape(tex)
  try{return katex.renderToString(tex,{output:'mathml',displayMode,trust:false,maxExpand:100,maxSize:8,strict:'ignore'})}
  catch{return escape(tex)}
}
md.inline.ruler.before('escape','mathInline',(state,silent)=>{
  const {pos:p,src}=state
  const paren=src.startsWith('\\(',p)
  if(!paren&&(src[p]!=='$'||src[p-1]==='$'||/[\s$]/.test(src[p+1])))return false
  const start=p+(paren?2:1),end=paren?'\\)':'$'
  const tail=src.slice(start,Math.min(state.posMax,start+4002)),i=tail.indexOf(end)
  if(i<=0||tail.slice(0,i).includes('\n')||!paren&&(/[\s\\]/.test(tail[i-1])||/\d/.test(tail[i+1])))return false
  if(!silent)state.push('mathInline','',0).content=tail.slice(0,i)
  state.pos=start+i+end.length
  return true
})
md.renderer.rules.mathInline=(ts,i,o,env)=>'<span class="inlineMath" title="'+escape(ts[i].content)+'">'+math(ts[i].content,false,env)+'</span>'
md.block.ruler.before('fence','mathBlock',(state,start,stop,silent)=>{
  const pos=state.bMarks[start]+state.tShift[start],mark=state.src.slice(pos,pos+2)
  if(mark!=='$$'&&mark!=='\\[')return false
  const end=mark==='$$'?mark:'\\]'
  for(let j=start;j<Math.min(start+160,stop)&&state.eMarks[j]-pos<=4004;j++){
    const line=state.src.slice(j===start?pos+2:state.bMarks[j],state.eMarks[j]).trimEnd()
    if(!line.endsWith(end))continue
    if(silent)return true
    const token=state.push('fence','code',0)
    token.info='math'
    token.content=state.getLines(start,j+1,state.blkIndent,false).trim().slice(2,-2).trim()
    token.map=[start,j+1];state.line=j+1
    return true
  }
  return false
},{alt:['paragraph','reference','blockquote','list']})
md.renderer.rules.code_block=md.renderer.rules.fence=(tokens,i,options,env)=>{
  const {content,info}=tokens[i]
  const lang=(info||'').trim().split(/\s+/)[0].slice(0,48).toLowerCase()
  const formula=lang==='math'||lang==='latex'&&!content.includes('\\documentclass')
  let code=escape(content)
  const syntax=logic('code',lang)
  if(!formula&&lang&&hljs.getLanguage(syntax)&&content.length<20000)try{code=hljs.highlight(content,{language:syntax,ignoreIllegals:true}).value}catch{}
  const label=escape(formula?tr('公式'):lang||tr('代码'))
  const copy=escape(formula?tr('复制公式'):tr('复制代码'))
  return '<div class="snippet"><div><button aria-expanded="true" title="'+escape(tr('折叠'))+'">▾</button><span class="snippetName">'+label+'</span><button data-copy="'+copy+'">'+copy+'</button></div>'+
    (formula?'<section class="mathSource"><code hidden>'+code+'</code>'+math(content,true,env)+'</section>':'<pre><code>'+code+'</code></pre>')+'</div>\n'
}
const local=s=>s.length<=500&&/\.(docx?|xlsx|pptx|md|csv|tsv|pdf|png|jpe?g|webp|gif|svg|mp4|webm|ogv|mov)$/i.test(s)
  &&!/(^[/\\]{2}|(^|[/\\])\.\.([/\\]|$)|[:<>|\x00-\x1f])/.test(s.replace(/^[A-Za-z]:[/\\]/,''))
const span=href=>'<span '+(local(href)?'role="button" tabindex="0" class="docRef" ':'')+'title="'+escape(href)+'">'
// No remote images, embeds or active external URLs.
md.renderer.rules.image=(tok,i)=>escape(tok[i].content||tr('图片'))
md.renderer.rules.link_open=(tok,i)=>{
  let href=tok[i].attrGet('href')||''
  try{href=decodeURIComponent(href)}catch{}
  return span(href)
}
md.renderer.rules.link_close=()=>'</span>'
md.renderer.rules.code_inline=(tok,i)=>{
  const s=tok[i].content,code='<code>'+escape(s)+'</code>'
  return local(s)?span(s)+code+'</span>':code
}
export const renderMarkdown=s=>md.render(s,{formulas:0})
