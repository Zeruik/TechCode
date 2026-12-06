import {hasSecret} from './providers.mjs'
export const voices={deepseek:['stella','tide'],openai:['marin','cedar','coral','alloy'],
  glm:['tongtong','chuichui','xiaochen','jam','kazi','douji','luodo'],minimax:['male-qn-qingse','female-shaonv'],
  mimo:['mimo_default','冰糖','茉莉','苏打','白桦','Mia','Chloe','Milo','Dean'],grok:['eve','ara','rex','sal','leo']}
export const dynamicVoices=['grok','minimax']
export const validVoice=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,96}$/.test(id)&&!hasSecret(id)
export function voiceOptions(v={}){
  const tts=Object.hasOwn(voices,v.tts)?v.tts:'system'
  return {asr:Object.hasOwn(voices,v.asr)?v.asr:'',tts,
    voice:voices[tts]?.includes(v.voice)||dynamicVoices.includes(tts)&&validVoice(v.voice)?v.voice:voices[tts]?.[0]||''}
}
export function wave(data,rate){
  const bytes=new Uint8Array(data.length+44),dv=new DataView(bytes.buffer)
  const str=(s,p)=>bytes.set(new TextEncoder().encode(s),p)
  str('RIFF',0);dv.setUint32(4,data.length+36,true);str('WAVEfmt ',8)
  dv.setUint32(16,16,true);dv.setUint16(20,1,true);dv.setUint16(22,1,true)
  dv.setUint32(24,rate,true);dv.setUint32(28,rate*2,true);dv.setUint16(32,2,true);dv.setUint16(34,16,true)
  str('data',36);dv.setUint32(40,data.length,true);bytes.set(data,44)
  return bytes
}
export const readable=s=>s.replace(/\x60\x60\x60[\s\S]*?\x60\x60\x60/g,'（略过代码块）').replace(/[#*_\x60]/g,'').trim()
