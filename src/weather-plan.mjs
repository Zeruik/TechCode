// Only an unambiguous, single-city daily request gets the small-model path.
// Unrelated requests, negations, addresses and quoted examples are not grants.
const validCity=name=>typeof name==='string'&&/^[\p{Script=Han}]{2,8}$/u.test(name)&&
  !/我|你|他|她|附近|这里|公司|路|街|村|宿舍|地址|姓名|电话|邮箱|隐私|密码|密钥|账号|新闻|天气|今天|当天|今日|明天|明日|昨天|后天|下周|未来|..和..|以及|请|帮|把|将|查询|查看|定时|提醒|不要|取消|停止|如果|可能|不必|禁止|无需|别|暂不|能否|是否|操作|搜索|凌晨|早上|晚上|上午|下午/u.test(name)

export function forecastCity(text){
  if(typeof text!=='string'||text.length>60)return
  const match=/^(?:请)?(?:帮我|给我)?(?:查询一下|查询|查一下|查看|查|告诉我|获取|播报|发送|推送)?(?:今日|今天|当天)?([\p{Script=Han}]{2,8}?)(?:市)?(?:的)?(?:今日|今天|当天)?(?:的)?(?:天气预报|天气|气温|温度)(?:信息|情况)?[。！!]?$/u.exec(text.trim().replace(/ +/g,''))
  if(validCity(match?.[1]))return match[1]
}
// A confirmed, city-bound forecast has exactly one zero-argument tool and
// renders the provider's validated answer. It does not need a reasoning mode.
export function scheduleLevels({list,meta},provider,service,city){
  const localForecast=provider==='local'&&validCity(city)
  if(localForecast&&(!service||service.chatOnly||meta?.textOnly))return []
  return list.filter(e=>['enabled','medium','high','xhigh','max'].includes(e)||localForecast&&(e==='none'||e==='auto'))
}
export function dailyWeather(text,now=Date.now()){
  if(typeof text!=='string'||text.length>128)return
  const m=/^(?:请)?(?:帮我)?(?:设置|安排|创建)?(?:一个)?(?:定时任务[：:,，]?)?每天(?:早上|上午|晚上|下午)?([01]?\d|2[0-3])(?:[:：]([0-5]\d)|点(半|[0-5]?\d分?)?)[,，]?(?:在(?:本|当前)(?:对话|聊天)(?:里)?(?:发送|推送|发))?(?:给我)?(?:把|将)?(.+?)(?:(?:发|发送|推送|汇报)(?:给我|到(?:本|这(?:个|段)?|当前)(?:对话|聊天)(?:里)?))?[。！!]?$/u.exec(text.trim().replace(/ +/g,''))
  if(!m)return
  const city=forecastCity(m[4])
  if(!city)return
  let hour=Number(m[1])
  const min=Number(m[2]??(m[3]==='半'?30:m[3]?.replace(/分$/u,'')||0))
  if(/(?:晚上|下午)/u.test(text)&&hour<12)hour+=12
  if(/(?:早上|上午)/u.test(text)&&hour>12)return
  const d=new Date(now)
  d.setHours(hour,min,0,0)
  if(+d<=now)d.setDate(d.getDate()+1)
  if(d.getHours()!==hour||d.getMinutes()!==min)return
  const time=d.toLocaleString('sv-SE').slice(0,16).replace(' ','T')
  return {title:city+'天气',prompt:'查询'+city+'今天的天气',time,rule:'day',target:'current'}
}
export function zoneName(){return Intl.DateTimeFormat().resolvedOptions().timeZone||'本机时间'}
