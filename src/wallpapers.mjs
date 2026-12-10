// Shared by the packager, protocol allowlist, preferences and renderer.
export const illustrated=[
  ['shanshui','青绿山河',44],['window','小橘听雨',23],['glacier','极夜之湖',48],
  ['shore','柠檬海岸',50],['plum','宫墙落雪',40],['orbit','星环之下',83],
  ['sakura','樱花列车',50],['ocean','深海微光',28],['ribbon','琉璃',52]
]
const atmosphere=[
  ['cedar','静林薄雾',48,'radial-gradient(ellipse at 62% 34%,#b9bd88 0%,#72805b 24%,transparent 58%),linear-gradient(128deg,#263e37 14%,#47634e 48%,#aaa47c 92%)'],
  ['copper','赤砂暮色',51,'radial-gradient(ellipse at 71% 21%,#ffe0a4 0%,#eda36a 19%,transparent 49%),linear-gradient(155deg,#49223d 15%,#a34b61 49%,#e68d63 83%)'],
  ['nocturne','午夜电光',56,'repeating-linear-gradient(0deg,#ad76ee12 0 1px,transparent 1px 42px),repeating-linear-gradient(90deg,#ae9ef314 0 1px,transparent 1px 58px),radial-gradient(ellipse at 71% 30%,#474988 0%,#213457 45%,#142337 88%)'],
  ['ceramic','暖釉纸纹',50,'radial-gradient(ellipse at 28% 29%,#fff2cf 0%,transparent 54%),radial-gradient(ellipse at 82% 64%,#c3826e 0%,transparent 58%),linear-gradient(145deg,#d0b991,#96695b)'],
  ['dune','沙丘晨线',52,'repeating-radial-gradient(ellipse at 98% 113%,#9b694d32 0 1px,transparent 4px 39px),radial-gradient(ellipse at 72% 17%,#fff0c3 0%,transparent 51%),linear-gradient(163deg,#ba7451,#edc685 60%,#9a5746)'],
  ['inkbay','水墨月湾',50,'radial-gradient(circle at 76% 26%,#ede3ca 0 1.8%,#a8b4b744 2.2%,transparent 11%),radial-gradient(ellipse at 1% 106%,#171f24 0 38%,transparent 58%),linear-gradient(168deg,#617782,#303d49 58%,#3c4850)'],
  ['firefly','夏夜萤火',49,'radial-gradient(circle at 18% 37%,#e2e59e 0 1px,transparent 4px),radial-gradient(circle at 72% 44%,#cedd8e 0 2px,transparent 6px),radial-gradient(circle at 86% 32%,#e3c679 0 1px,transparent 5px),radial-gradient(circle at 56% 67%,#aacc74 0 1px,transparent 5px),radial-gradient(ellipse at 63% 29%,#385a49 0%,transparent 69%),linear-gradient(142deg,#1b2539,#152f2b 80%)']
]
export const wallpapers=[...illustrated,...atmosphere]
export const migratedWall=id=>({ridge:'shanshui',tide:'ocean',aurora:'glacier'})[id]||id
export const wallAssets=new Set(illustrated.flatMap(([id])=>['wall-'+id+'.webp','thumb-'+id+'.webp']))
export const validWall=id=>id==='daily'||id==='off'||id==='private'||wallpapers.some(w=>w[0]===id)
export const privateID=s=>typeof s==='string'&&/^[a-f0-9]{32}$/.test(s)
export const surfaces={cards:80,left:60,right:80,messages:90,user:90,tools:90,editor:95,terminal:95}
export const surfaceLevel=(key,value)=>Number.isInteger(value)&&value>=50&&value<=100?value:surfaces[key]
export const wallLevel=n=>Number.isInteger(n)&&n>=1&&n<=100?n:60
// Glass has its own material controls; they never follow the wallpaper sliders.
export const glassSurfaces={left:52,right:86,cards:86,blur:28}
export const glassLevel=(key,value)=>{
  const limit=key==='blur'?[0,60]:[20,100]
  return Number.isInteger(value)&&value>=limit[0]&&value<=limit[1]?value:glassSurfaces[key]
}
export function currentWall(id,date=new Date()){
  id=migratedWall(id)
  if(id!=='daily')return validWall(id)?id:'off'
  const day=Math.floor(Date.UTC(date.getFullYear(),date.getMonth(),date.getDate())/86400000)
  return wallpapers[day%wallpapers.length][0]
}
export function artStyle(id,thumb=false,privateWall){
  if(id==='private'&&privateID(privateWall))return {'--wall-art':'url("local-wall-'+privateWall+'.webp")','--wall-focus':'50%'}
  const background=atmosphere.find(row=>row[0]===id)
  if(background)return {'--wall-art':background[3],'--wall-focus':background[2]+'%'}
  const entry=illustrated.find(row=>row[0]===id)
  return entry?{'--wall-art':'url("'+(thumb?'thumb':'wall')+'-'+id+'.webp")','--wall-focus':entry[2]+'%'}:{}
}
