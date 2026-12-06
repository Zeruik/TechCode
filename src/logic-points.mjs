// Production functions and contracts shared between the desktop UI and main process.
function match(text, query) {
  return text.toLowerCase().includes(query.toLowerCase())
}
function separator(text, ext) {
  return ext === 'tsv' ? '\t' : ','
}
function highlight(label) {
  return label.toLowerCase()
}

const search={
  base:match,args:['text','query'],kind:'match',
  demo:['ＴｅｃｈＣｏｄｅ','techcode',true],
  tests:[
    ['Code work','code',true],['Studio','DI',true],['demo','missing',false],
    ['文件清单','文件',true],['表格','插画',false],['c++','+',true],
    ['first','',true],['','x',false],['logfile','.*',false],['README.md','md',true]
  ]
}
export const points={
  chats:{...search,label:'聊天记录搜索',target:'SearchDialog'},
  files:{...search,label:'IDE 文件名搜索',target:'Results'},
  commands:{...search,label:'IDE 命令搜索',target:'Picker'},
  table:{base:separator,args:['text','ext'],kind:'separator',label:'CSV 列分隔',target:'decode',
    demo:['name;amount','csv',';'],
    tests:[['id,value','csv',','],['name','csv',','],['','csv',','],['"one;two",three','csv',','],
      ['甲,乙','csv',','],['x\ty','tsv','\t'],['a;b','tsv','\t']]},
  code:{base:highlight,args:['label'],kind:'language',label:'代码块语言识别',target:'fence',
    demo:['language-ts','typescript'],
    tests:[['',''],['Python','python'],['JavaScript','javascript'],['css','css'],['html','html'],
      ['cpp','cpp'],['BASH','bash'],['typescript','typescript'],['json','json']]}
}
export const separators=[',',';','|','\t']
export const syntaxNames=['javascript','typescript','python','html','xml','css','cpp','c','csharp','bash','shell','powershell','json','java','go','rust','yaml','sql','markdown','ruby','php','plaintext']
export function validResult(id,args,out){
  if(!Object.hasOwn(points,id))return false
  if(points[id].kind==='match')return typeof out==='boolean'&&(args[1]!==''||out)
  if(id==='table')return separators.includes(out)&&(args[1]!=='tsv'||out==='\t')
  return typeof out==='string'&&(syntaxNames.includes(out)||out===highlight(...args))
}
