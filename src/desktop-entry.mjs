import {launchDesktop} from './history-mode.mjs'

// Choose before loading any provider, scheduler, plugin host or normal IPC.
await launchDesktop(process.argv,()=>import('./main.mjs'),async()=>{
  const {startHistory}=await import('./history-window.mjs')
  startHistory(await import('electron'))
})
