// Only compile UI literals. User text and identifiers are left untouched.
import {parse} from '@babel/parser'
import fs from 'node:fs'
import path from 'node:path'
const han=/\p{Script=Han}/u
const prop=/^(aria-label|label|aria-description|placeholder|title|alt)$/
export function localize(code,file,{collect,expressions}={}){
  const edits=new Map(),jsx=file.endsWith('.jsx'),native=['main.mjs','companion.mjs'].includes(file)
  function display(n,attribute=false){
    if(!n)return
    if(n.type==='StringLiteral'&&han.test(n.value)){
      const call='__t('+JSON.stringify(n.value)+')'
      edits.set(n,[attribute?'{'+call+'}':call,n.value])
    }else if(n.type==='JSXText'&&han.test(n.value)){
      const v=n.value.replace(/^\s*\n\s*|\s*\n\s*$/g,'').replace(/\s*\n\s*/g,' ')
      edits.set(n,['{__t('+JSON.stringify(v)+')}',v])
    }else if(n.type==='JSXExpressionContainer')display(n.expression)
    else if(n.type==='ConditionalExpression'){display(n.consequent);display(n.alternate)}
    else if(n.type==='LogicalExpression'){if(n.operator!=='&&')display(n.left);display(n.right)}
    else if(n.type==='BinaryExpression'&&n.operator==='+'){display(n.left);display(n.right)}
    else if(n.type==='ArrayExpression')n.elements.forEach(v=>display(v))
    else if(/^(Identifier|MemberExpression|OptionalMemberExpression|CallExpression)$/.test(n.type)){
      const expr=code.slice(n.start,n.end)
      expressions?.add(expr)
      if(/^(?:modes|effortLabels|agentStatus|jobName|petLabels|paletteNames|statusText|voiceLabels)\[/.test(expr)||/^toolName\(/.test(expr)||uiNames[file]?.includes(expr))
        edits.set(n,['__t('+expr+(expr.startsWith('effortLabels[')?",'reasoning'":'')+')',null])
    }
  }
  function walk(n){
    if(!n?.type)return
    if(n.type==='JSXElement'||n.type==='JSXFragment')n.children.forEach(v=>display(v))
    if(n.type==='JSXAttribute'&&prop.test(n.name.name))display(n.value,true)
    if(n.type==='ObjectProperty'&&native&&/^(title|message|detail|label|buttons|buttonLabel)$/.test(n.key.name)&&!n.shorthand)display(n.value)
    if(n.type==='CallExpression'&&jsx){
      if(n.callee.name==='menuAction')display(n.arguments[1])
      if(n.callee.name==='notify')display(n.arguments[0])
    }
    if(collect&&['StringLiteral','JSXText'].includes(n.type)&&han.test(n.value))collect(n.value.trim(),false)
    for(const [k,v] of Object.entries(n)){
      if(k==='comments'||k==='loc'||k==='extra')continue
      if(Array.isArray(v))v.forEach(walk)
      else if(v?.type)walk(v)
    }
  }
  walk(parse(code,{sourceType:'module',plugins:['jsx']}))
  for(const [n,[value,raw]] of [...edits].sort(([a],[b])=>b.start-a.start)){
    if(raw)collect?.(raw.trim(),true)
    code=code.slice(0,n.start)+value+code.slice(n.end)
  }
  return "import {tr as __t} from './i18n.mjs'\n"+code
}
// Only computed presentation labels belong here. Never translate transcript, file
// contents, skill instructions, field values, identifiers or option values.
const uiNames={
  'app.jsx':['label','details','level[2]','title','t','status(s,provider)','status(s,id)','providers[id].title'],
  'studio.jsx':['label','source','n','l','a','b','name','t','k','v','rules[r.rule]','filter','providers[p].title'],
  'settings.jsx':['label','name','providers[k].title','status(s,k)','p.title','p.profile','msg.text','info.error'],
  'ide.jsx':['side','label','name','title','t.source'],
  'browser.jsx':['name','e.name'],
  'pet.jsx':['desc','status'],
  'quick.jsx':['modes.read','pool.reason'],
  'workshop.jsx':['kind(v)','kind(skill)'],
  'workspace.jsx':['j.reason','kinds[k]','row.reason','e.reason'],
}
export const localizePlugin={name:'interface-text',setup(build){
  build.onLoad({filter:/[\\/]src[\\/]([^\\/]+\.jsx|(main|companion)\.mjs)$/},({path:f})=>
    ({contents:localize(fs.readFileSync(f,'utf8'),path.basename(f)),loader:'jsx'}))
}}
