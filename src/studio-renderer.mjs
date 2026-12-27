import {app,WebContentsView} from 'electron'
import path from 'node:path'
import {isolatedAssets} from './isolated-assets.mjs'
import {clipBytes} from './attachments.mjs'

const origin='techcode://movie/',entry=origin+'studio-task.html'
const rendererSession=isolatedAssets('isolated-story-renderer',origin,['studio-task.html','studio-task.js'])
const errors={
  codec:'当前设备无法启动指定的视频编码器，可改用 WebM 格式重试。',
  overflow:'视频字幕太长，未能完整显示。请增加时长或精简内容。',
  size:'成片超过 24 MB，请缩短时长。',
  render:'本机视频渲染失败，未保存文件。',
  audio:'本机无法为此格式编码旁白。',
  audioCheck:'旁白解码或逐段声音核对失败，未保存文件。',
  timeline:'成片的帧时间不连续，未保存文件。',
  missing:'成片帧数不全，未保存文件。',
  picture:'解码画面与分镜不符，未保存文件。',
  asset:'未能解码全部本机配图，未保存视频。请重新选择图片。',
  tracks:'成片的音视频轨道或分辨率与请求不一致，未保存文件。',
  verify:'成片回读未通过，未保存文件。'
}

// The encoder sees scene text, sanitized pictures, timing and local PCM. No filename,
// application bridge, shell, media device or access to the network.
export function renderMovie(plan,signal,progress){
  signal.throwIfAborted()
  const view=new WebContentsView({webPreferences:{
    session:rendererSession(),preload:path.join(app.getAppPath(),'studio-task-preload.cjs'),
    sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true,
    backgroundThrottling:false,devTools:false,spellcheck:false
  }})
  const wc=view.webContents
  wc.setWindowOpenHandler(()=>({action:'deny'}))
  wc.on('will-navigate',e=>e.preventDefault())
  wc.on('will-attach-webview',e=>e.preventDefault())
  return new Promise((resolve,reject)=>{
    let finished=false,last=-1
    const abort=()=>finish(signal.reason||Error('已停止视频生成。'))
    const fail=()=>finish(Error(errors.render))
    const timeout=setTimeout(()=>finish(Error('视频渲染超时，未保存文件。请尝试较短的视频。')),180000)
    function finish(error,value){
      if(finished)return
      finished=true
      clearTimeout(timeout)
      signal.removeEventListener('abort',abort)
      if(!wc.isDestroyed())view.webContents.close()
      if(error)reject(error)
      else resolve(value)
    }
    signal.addEventListener('abort',abort,{once:true})
    wc.once('destroyed',fail)
    wc.once('render-process-gone',fail)
    const fromTask=e=>!finished&&e.senderFrame===wc.mainFrame&&wc.getURL()===entry
    wc.ipc.on('studio-progress',(e,scene)=>{
      if(!fromTask(e)||!Number.isInteger(scene)||scene!==last+1||scene>plan.slides.length)return
      last=scene
      try{progress?.(scene)}catch(err){finish(err)}
    })
    wc.ipc.once('studio-result',(e,result)=>{
      if(!fromTask(e))return fail()
      if(Object.hasOwn(errors,result?.error)){
        const err=Error(errors[result.error])
        if(result.error==='audio')err.code='STUDIO_AUDIO_CODEC'
        return finish(err)
      }
      if(result?.count!==plan.frames||!(result.bytes instanceof ArrayBuffer)||!result.bytes.byteLength||
        result.spoken!==!!plan.pcm||result.bytes.byteLength>clipBytes||last!==plan.slides.length)return fail()
      finish(null,new Uint8Array(result.bytes))
    })
    wc.loadURL(entry).then(()=>{
      if(!finished&&wc.getURL()===entry)wc.send('studio-start',plan)
    }).catch(fail)
  })
}
