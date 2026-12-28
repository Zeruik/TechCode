import {budgets,estimate} from './context.mjs'
import {namedMcp} from './mcp-focus.mjs'

// Choose full schemas, never a rewritten or permissive substitute. A selection
// changes discovery for the next request only and cannot call the tool itself.
const groups=[
  [/定时|每天|每周|提醒|schedule|daily|every day/iu,['Schedule']],
  [/天气|气温|联网|新闻|检索|网页搜索|搜索引擎|weather|search the web/iu,['Search']],
  [/浏览器|浏览页|网页|网址|标签页|https?:|browser/iu,['Browser','Search']],
  [/窗口|屏幕|控件|鼠标|desktop|computer/iu,['Computer','Environment']],
  [/插件|技能|skill|\bmcp\b/iu,['Discover','UseSkill']],
  [/分工|协作|委派|子\s*agent|delegate|\/team/iu,['Delegate']],
  [/文档|幻灯片|演示文稿|表格|\b(?:pptx?|docx?|xlsx?|word|excel|powerpoint)\b/iu,['CreateOffice','Read']],
  [/改|替换|修复|修改|编辑|update|\bedit\b|replace/iu,['Read','Edit','Grep']],
  [/生成|写入|新建|创建|另存|保存|write|save|create/iu,['Write','Read']],
  [/查找|目录|找到|列表|搜索|文件夹|项目|list|\bfind\b/iu,['Glob','Grep','Read']],
  [/读取|阅读|读一下|内容|文件|read|inspect/iu,['Read','Glob','Grep']],
  [/检查环境|配置|程序|应用|系统|version|environment/iu,['Environment']],
  [/命令|终端|测试|构建|编译|shell|terminal|test|build/iu,['Bash','Read']],
  [/记住|记忆|remember/iu,['Remember']]
]
export function localMenu(c,declarations,messages,system,expected){
  if(c.provider!=='local'||c.chatOnly||c.textTeam||c.worker||c.timer||!declarations.length)return
  const {loop}=budgets(c.window.size,c.window.maxInput)
  if(estimate(system)+estimate(messages)+estimate(declarations)+Math.min(640,loop*.12)<=loop)return
  const byName=new Map(declarations.map(t=>[t.name,t]))
  const limit=Math.min(2900,Math.floor(loop*.33))
  const add=(list,name,force=false)=>{
    const tool=byName.get(name)
    if(tool&&!list.includes(tool)&&(force||estimate([...list,tool])<=limit))list.push(tool)
  }
  const build=(prompt,selected)=>{
    const list=[]
    add(list,selected,true)
    if(c.goal)add(list,'GoalStatus',true)
    if(!selected)add(list,expected,true)
    // A qualified service and tool name should not require an extra selector turn.
    if(!selected&&!expected)add(list,namedMcp({...c,prompt},declarations)?.name)
    for(const name of byName.keys())if(prompt.includes(name))add(list,name)
    if(c.skills?.length)add(list,'UseSkill')
    for(const [matches,names] of groups)if(matches.test(prompt))for(const name of names)add(list,name)
    if(!list.length)for(const name of ['Read','Glob','Grep'])add(list,name)
    const hidden=[...byName.keys()].filter(n=>!list.includes(byName.get(n)))
    if(hidden.length)list.push({name:'SelectTool',description:'本机小窗口按需加载。仅选择下轮可用工具，不执行、不授权。一次只传一个 name。',
      input_schema:{type:'object',properties:{name:{type:'string',enum:hidden}},required:['name'],additionalProperties:false}})
    return list
  }
  let prompt=c.prompt,menu=build(prompt),switches=new Set()
  return {
    get tools(){return menu},
    steer(text){prompt=text;switches.clear();menu=build(prompt)},
    used(){switches.clear()},
    select(input,offered){
      const names=offered.find(t=>t.name==='SelectTool')?.input_schema.properties.name.enum
      const name=input?.name
      if(!names?.includes(name)||Object.keys(input).length!==1)throw Error('当前工具或参数不可用。')
      if(switches.has(name)||switches.size>=3)throw Error('请先使用已选工具，或把请求拆开。')
      switches.add(name)
      menu=build(prompt,name)
      return name
    }
  }
}
