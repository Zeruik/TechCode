// Shared by the packager, protocol allowlist, preferences and renderer.
export const illustrated=[
  ['shanshui','青绿山河',44],['window','小橘听雨',23],['glacier','极夜之湖',48],
  ['shore','柠檬海岸',50],['plum','宫墙落雪',40],['orbit','星环之下',83],
  ['sakura','樱花列车',50],['ocean','深海微光',28],['ribbon','琉璃',52]
]
export const classics=[['ridge','远山'],['tide','潮汐'],['aurora','极光']]
export const wallpapers=[...illustrated,...classics]
export const wallAssets=new Set(illustrated.flatMap(([id])=>['wall-'+id+'.webp','thumb-'+id+'.webp']))
export const validWall=id=>id==='daily'||id==='off'||wallpapers.some(w=>w[0]===id)
export const wallLevel=n=>Number.isInteger(n)&&n>=1&&n<=100?n:65
export function currentWall(id,date=new Date()){
  if(id!=='daily')return validWall(id)?id:'off'
  const day=Math.floor(Date.UTC(date.getFullYear(),date.getMonth(),date.getDate())/86400000)
  return wallpapers[day%wallpapers.length][0]
}
export function artStyle(id,thumb=false){
  const entry=illustrated.find(row=>row[0]===id)
  return entry?{'--wall-art':'url("'+(thumb?'thumb':'wall')+'-'+id+'.webp")','--wall-focus':entry[2]+'%'}:{}
}
