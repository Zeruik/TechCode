// 2026-07-28 Streamable HTTP. Header aliases are part of the tool definition.
// Never infer a header from an argument name, an object, a default or an array.
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)
const token=/^[!#$%&'*+.^_\x60|~A-Za-z0-9-]+$/
function encode(v){
  const value=String(v)
  return /^[\x20-\x7e\t]*$/.test(value)&&value.trim()===value&&!(value.startsWith('=?base64?')&&value.endsWith('?='))?
    value:'=?base64?'+Buffer.from(value).toString('base64')+'?='
}
export function headerPlan(schema){
  const plan=[],names=new Set(),stack=[[schema,[]]]
  while(stack.length){
    const [part,path]=stack.pop()
    if(!part||typeof part!=='object')continue
    if(Object.hasOwn(part,'x-mcp-header')){
      const name=part['x-mcp-header']
      if(!path?.length||typeof name!=='string'||!token.test(name)||names.has(name.toLowerCase())||
        !['string','integer','boolean'].includes(part.type))return null
      names.add(name.toLowerCase())
      plan.push({path,type:part.type,key:'Mcp-Param-'+name})
    }
    for(const [key,value] of Object.entries(part)){
      if(!value||typeof value!=='object')continue
      if(path&&key==='properties'&&object(value)){
        if(path.length>96)return null
        for(const [name,field] of Object.entries(value))stack.push([field,[...path,name]])
      }else stack.push([value,null])
    }
  }
  return plan
}
export function callHeaders(plan,{name,arguments:args}){
  if(!plan)throw Error('请刷新插件工具列表。')
  const headers={'Mcp-Name':encode(name)}
  for(const {path,type,key} of plan){
    let value=args
    for(const step of path){
      if(!object(value)||!Object.hasOwn(value,step)){value=undefined;break}
      value=value[step]
    }
    if(value===undefined)continue
    if(type==='integer'?!Number.isSafeInteger(value):typeof value!==type)
      throw Error('插件参数与传输要求不匹配。')
    headers[key]=encode(value)
  }
  return headers
}
