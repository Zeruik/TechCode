// Public identifiers only. The renderer never interpolates a repair into CSS.
export const cases=Object.freeze({
  titles:{label:'侧栏标题被截断',title:'Truncated chat titles in the sidebar',variants:['two-lines','three-lines']},
  code:{label:'回复中的长行超出边界',title:'Long code lines overflow chat replies',variants:['wrap-code','wrap-all']},
  tables:{label:'回复中的表格太宽',title:'Wide tables in chat replies',variants:['table-wrap','table-compact']},
  contrast:{label:'壁纸影响阅读',title:'Low contrast on chat wallpaper',variants:['solid-text','solid-block']},
  model:{label:'模型连接',title:'Model connection issue',variants:[]},
  project:{label:'项目',title:'Project issue',variants:[]},
  editor:{label:'代码',title:'Editor issue',variants:[]},
  web:{label:'浏览器',title:'Browser issue',variants:[]},
  jobs:{label:'任务队列',title:'Task queue issue',variants:[]},
  update:{label:'软件更新',title:'Update issue',variants:[]},
  other:{label:'其他问题',title:'Other desktop issue',variants:[]}
})
export const options=Object.freeze({
  'two-lines':'标题最多两行','three-lines':'标题最多三行',
  'wrap-code':'代码块换行','wrap-all':'代码块和行内代码换行',
  'table-wrap':'表格单元格换行','table-compact':'紧凑表格并换行',
  'solid-text':'文字下方加底色','solid-block':'整段回复加底色'
})
export const occurrence=Object.freeze({once:'只遇到一次',sometimes:'偶尔出现',always:'每次出现'})
export function validList(ids){
  return Array.isArray(ids)&&ids.length<=4&&ids.every(id=>typeof id==='string'&&Object.hasOwn(options,id))&&
    Object.values(cases).every(item=>ids.filter(id=>item.variants.includes(id)).length<=1)
}
export function repairLabels(s){
  const ids=s?.repairView?.ids
  return validList(ids)&&s.repairView.version===s.version?ids.join(' '):''
}
