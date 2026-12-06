import {parse} from '@babel/parser'
import {points} from './logic-points.mjs'

export const forbidden='代码包含不支持的语法或操作。'
const reject=()=>{throw Error(forbidden)}
const binary=new Set(['===','!==','<','<=','>','>=','&&','||','+','-'])
const methods={trim:[0],toLowerCase:[0],toUpperCase:[0],normalize:[0,1],includes:[1],indexOf:[1],lastIndexOf:[1],
  startsWith:[1],endsWith:[1],slice:[1,2],replace:[2],replaceAll:[2],split:[1],join:[1]}
const hidden=/[\u0000-\u0008\u000b-\u000c\u000e-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/
const name=n=>n?.type==='Identifier'&&/^[a-zA-Z][a-zA-Z0-9_]{0,31}$/.test(n.name)?n.name:reject()

// Only this translator reads syntax trees. Its output contains register numbers
// instead of identifiers. Even unreachable statements must pass validation.
export function compileLogic(id,body){
  if(typeof id!=='string'||!Object.hasOwn(points,id)||typeof body!=='string'||body.length>1600||hidden.test(body))reject()
  const args=points[id].args
  const code='function '+id+'('+args.join(', ')+') {\n'+body+'\n}'
  let ast
  try{ast=parse(code,{sourceType:'module'})}catch{reject()}
  if(ast.program.body.length!==1||ast.program.body[0].type!=='FunctionDeclaration'||ast.comments?.length)reject()
  let size=0,slots=args.length
  const check=level=>{if(++size>140||level>16)reject()}
  function bind(scope,k){
    if(scope.has(k)||slots>=24)reject()
    scope.set(k,slots)
    return slots++
  }
  function expr(n,scope,depth,iter=false){
    check(depth)
    const visit=value=>expr(value,scope,depth+1,iter)
    switch(n?.type){
      case 'Identifier':if(!scope.has(name(n)))reject();return ['var',scope.get(n.name)]
      case 'StringLiteral':if(n.value.length>80||hidden.test(n.value))reject();return ['lit',n.value]
      case 'BooleanLiteral':return ['lit',n.value]
      case 'NumericLiteral':if(!Number.isSafeInteger(n.value)||n.value>1000000)reject();return ['lit',n.value]
      case 'UnaryExpression':
        if(!['!','-'].includes(n.operator))reject()
        return [n.operator==='!'?'!':'neg',visit(n.argument)]
      case 'LogicalExpression':
      case 'BinaryExpression':
        if(!binary.has(n.operator))reject()
        return [n.operator,visit(n.left),visit(n.right)]
      case 'ConditionalExpression':return ['cond',visit(n.test),visit(n.consequent),visit(n.alternate)]
      case 'MemberExpression':
        if(n.computed||name(n.property)!=='length')reject()
        return ['len',visit(n.object)]
      case 'CallExpression':{
        const m=n.callee
        if(m.type!=='MemberExpression'||m.computed)reject()
        const fn=name(m.property),xs=n.arguments
        if(fn==='every'||fn==='some'){
          const cb=xs[0],local=new Map(scope)
          if(iter||xs.length!==1||cb.type!=='ArrowFunctionExpression'||cb.async||cb.params.length!==1)reject()
          return [fn,visit(m.object),bind(local,name(cb.params[0])),expr(cb.body,local,depth+1,true)]
        }
        if(!Object.hasOwn(methods,fn)||!methods[fn].includes(xs.length))reject()
        return [fn,visit(m.object),...xs.map(visit)]
      }
      default:reject()
    }
  }
  function block(node,scope,level){
    if(!node)return []
    if(node.directives?.length)reject()
    const lines=node.type==='BlockStatement'?node.body:[node],env=new Map(scope)
    const sub=v=>expr(v,env,level+1)
    return lines.map(line=>{
      check(level)
      if(line.type==='ReturnStatement')return ['return',sub(line.argument)]
      if(line.type==='IfStatement')return ['if',sub(line.test),block(line.consequent,env,level+1),block(line.alternate,env,level+1)]
      if(line.type==='VariableDeclaration'&&line.kind==='const'&&line.declarations.length===1){
        const d=line.declarations[0],val=sub(d.init)
        return ['bind',bind(env,name(d.id)),val]
      }
      reject()
    })
  }
  return {tree:block(ast.program.body[0].body,new Map(args.map((x,i)=>[x,i])),0),code}
}
