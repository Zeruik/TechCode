import {Platform} from 'react-native'
import config from './app.json'
export async function checkUpdate(){
  const signal=new AbortController()
  const timeout=setTimeout(()=>signal.abort(),12000)
  try{
    const response=await fetch('https://zeruik.top/mobile.json',{signal:signal.signal,credentials:'omit',headers:{'Cache-Control':'no-cache'}})
    if(!response.ok)throw Error('服务暂不可用')
    const meta=(await response.json())[Platform.OS]
    if(!meta||!/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(meta.version))throw Error('版本信息无效')
    const order=v=>v.split('.').reduce((a,n)=>a*1000+Number(n),0)
    return {latest:meta.version,available:order(meta.version)>order(config.expo.version),url:'https://github.com/Zeruik/TechCode/releases/tag/mobile-v'+meta.version}
  }finally{clearTimeout(timeout)}
}
