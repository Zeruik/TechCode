import {randomUUID} from 'node:crypto'
import {modelStep} from './gateway.mjs'
import {execute} from './actions.mjs'
import {estimate,windowFor,limitLoop} from './context.mjs'
import {redact} from './providers.mjs'
import {weather} from './phone-search.mjs'
import {dailyWeather,forecastCity} from './weather-plan.mjs'

// A narrow request lets small callers issue a real, single tool call without
// transcription of dates, private chat IDs, coordinates or the whole history.
export function weatherAction(c){
  if(c.timer&&c.weatherCity){
    if(c.companion||c.worker||c.plan||c.chatOnly||c.weatherCity!==forecastCity(c.prompt))
      throw Error('天气任务与已批准的城市不匹配，请编辑后重新确认。')
    return {city:c.weatherCity}
  }
  if(!c.schedule||c.mode!=='review'||c.timer||c.worker||c.goal||c.plan||c.chatOnly||
    c.files?.length||c.media?.length||c.mediaInput?.length||c.skills?.length||c.retryNotes||c.retryOf)return
  if(c.companion&&((c.provider!=='local'&&!c.phoneLive?.())||c.workPermit||!c.chatId||c.chatSearch||c.readOnly?.()))return
  const draft=dailyWeather(c.prompt)
  if(draft)return {draft}
}

export async function runWeatherAction(c,{draft,city}){
  const {signal,emit}=c,part=randomUUID(),callId=randomUUID()
  const tool=draft?'Schedule':'Search'
  const system=draft?'用户要每天在本对话接收天气。调用 Schedule 一次展示计划确认卡。时间、城市和目标对话已从本轮用户要求锁定。工具不需要参数，不输出文字。':
    '执行用户确认的定时天气查询。立即调用一次 Search 获取已指定城市的当天预报。城市与数据源已绑定，无需参数。不输出文字，不猜测天气。'
  const tools=[{name:tool,description:draft?'提交本次天气计划，用户确认前不会启用。':'读取已授权城市的 Open-Meteo 实时模型数据和今日预报。',
    input_schema:{type:'object',properties:{},required:[],additionalProperties:false}}]
  const messages=[{role:'user',content:[{type:'text',text:c.prompt}]}]
  const release=await c.slots.acquire(signal)
  const current=()=>{
    signal.throwIfAborted()
    if(c.phoneLive&&!c.phoneLive())throw Error('配对授权已失效，天气操作已停止。')
    if(c.hasInserts?.())throw Error('收到补充要求，本次天气操作已停止。请核对后重新发送。')
  }
  try{
    current();c.onRun?.()
    emit({type:'context',info:{...limitLoop(messages,c.window||windowFor(c.provider,c.model),estimate(system)+estimate(tools),false),part}})
    const result=await modelStep({model:c.model,system,messages,tools},
      {...c,usage:u=>emit({type:'usage',provider:c.provider,model:c.model,...u})},()=>{})
    current()
    const calls=result.filter(b=>b.type==='tool_use')
    if(calls.length!==1||calls[0].name!==tool||!calls[0].input||Array.isArray(calls[0].input)||
      typeof calls[0].input!=='object'||Object.keys(calls[0].input).length)
      throw Error('模型未正确调用 '+tool+'。'+(draft?'没有创建任务，请重试或从定时任务手动添加。':'未查询天气，请检查模型工具支持后立即运行。'))
    let answer
    let announced=false
    const announce=summary=>{announced=true;emit({type:'tool',callId,tool,summary})}
    try{
      if(draft){
        // No model-supplied arguments in this flow. Only the fixed weather
        // plan may reach the user's explicit, one-time confirmation.
        if(c.companion){
          const check=()=>{
            current()
            if(c.readOnly?.()||!c.phoneLive?.()||!c.chatId||JSON.stringify(dailyWeather(c.prompt))!==JSON.stringify(draft))
              throw Error('计划或权限已变化，请重新发送。')
          }
          check()
          answer=await c.schedule(c,draft,async (summary,_patch,_auto,details)=>{
            check()
            announce(summary)
            if(!await c.ask({tool,callId,summary,...details},signal))throw Error('未获确认，没有创建定时任务。')
            check()
          })
        }else answer=await execute({...c,announce,
          confirm:async q=>{const ok=await c.ask({tool,callId,...q},signal);current();return ok}},
          {...calls[0],input:draft})
      }else{
        announce('Open-Meteo · '+city+' · 今日天气')
        const forecast=await weather(c,city+'今天的天气')
        current()
        // Render validated provider data directly. The model cannot replace
        // the source's local date, change the city or make up observations.
        answer=forecast.source.replace(' 当地时间 ',' 当地更新时间 ')
      }
      emit({type:'toolResult',callId,text:answer,failed:false})
      emit({type:'text',part,delta:answer})
    }catch(e){
      signal.throwIfAborted()
      if(announced)emit({type:'toolResult',callId,text:redact(e.message),failed:true})
      throw e
    }
  }finally{release()}
}
