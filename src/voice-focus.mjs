// One active output or capture per renderer, across messages and quick chat.
// A stop from an unmounted view cannot take ownership away from its successor.
export class VoiceFocus {
  enter(stop) {
    if (this.active) this.active.stop()
    const lease={stop}
    this.active=lease
    return ()=>{
      if(this.active!==lease)return false
      this.active=null
      return true
    }
  }
  quiet() {
    const lease=this.active
    if(!lease)return
    try {lease.stop()} finally {if(this.active===lease)this.active=null}
  }
  watch(bridge,doc,win) {
    const leave=()=>this.quiet()
    const check=()=>{if(doc.hidden)leave()}
    const off=bridge.listen(e=>{if(e.type==='quiet'||e.type==='collapse')leave()})
    doc.addEventListener('visibilitychange',check)
    doc.addEventListener('freeze',leave)
    win.addEventListener('pagehide',leave)
    return ()=>{
      off()
      doc.removeEventListener('visibilitychange',check)
      doc.removeEventListener('freeze',leave)
      win.removeEventListener('pagehide',leave)
      leave()
    }
  }
}
export function stopTracks(stream) {
  for (const track of stream?.getTracks()||[]) {
    try { track.stop() } catch {}
  }
}
// Ended and muted tracks (headset removed, OS revocation) are not a request
// to transcribe the audio already recorded.
export function watchTracks(stream,abort) {
  const tracks=stream.getAudioTracks()
  if (!tracks.length || tracks.some(t=>t.muted || t.readyState!=='live')) {
    abort()
    return ()=>{}
  }
  for(const track of tracks){
    track.addEventListener('ended',abort)
    track.addEventListener('mute',abort)
  }
  return ()=>{
    for(const track of tracks){
      track.removeEventListener('ended',abort)
      track.removeEventListener('mute',abort)
    }
  }
}
