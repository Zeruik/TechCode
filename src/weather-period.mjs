// Fixed wall-clock samples in the selected city's local time. One
// follow-up may carry this enum and the relative day, never a raw prompt.
const hours={
  早上:['morning',6,9],
  上午:['late morning',9,11],
  中午:['noon',11,13],
  下午:['afternoon',14,17],
  傍晚:['evening',17,19],
  晚上:['night',19,22]
}
export function periodName(key){
  return typeof key==='string'&&Object.hasOwn(hours,key)?hours[key][0]:null
}
export function periodKey(name){
  return Object.keys(hours).find(key=>hours[key][0]===name)
}
export function periodOf(query){
  const zh=query.match(/(早上|上午|中午|下午|傍晚|晚上)天气$/u)
  if(zh)return {base:query.slice(0,zh.index)+'天气',key:zh[1]}
  const en=query.match(/ (today|tomorrow) (morning|late morning|noon|afternoon|evening|night)$/iu)
  return en?{base:query.slice(0,en.index)+' '+en[1],key:periodKey(en[2].toLowerCase())}:{base:query}
}

export function periodRows(key,date,data,temperature,condition){
  const invalid=()=>{throw Error('Open-Meteo 未返回有效的逐小时预报。请稍后重试，或直接询问全天预报。')}
  const {hourly:h,hourly_units:units}=data
  if(!periodName(key)||!Array.isArray(h?.time)||!h.time.length||h.time.length>100||
      ![h.temperature_2m,h.weather_code].every(a=>Array.isArray(a)&&a.length===h.time.length)||
      units?.temperature_2m!=='°C'||units.time!=='iso8601'||units.weather_code!=='wmo code')invalid()
  const [,start,end]=hours[key],rows=[]
  let previous=-1
  for(let hour=start;hour<=end;hour++){
    const label=String(hour).padStart(2,'0')+':00',stamp=date+'T'+label
    const index=h.time.indexOf(stamp)
    if(index<0||index!==h.time.lastIndexOf(stamp)||previous>=0&&index!==previous+1||
       !temperature(h.temperature_2m[index]))invalid()
    rows.push(label+' '+condition(h.weather_code[index])+' '+h.temperature_2m[index]+'°C')
    previous=index
  }
  return rows
}
