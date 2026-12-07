const {spawn}=require('/package/opt/TechCode/resources/terminal/lib/index.js')
const fs=require('fs')
const assert=require('assert').strict
let output=''
const p=spawn('/bin/sh',[],{cwd:'/tmp',cols:70,rows:24,env:{HOME:'/tmp',PATH:'/bin:/usr/bin',TERM:'xterm'}})
const timer=setTimeout(()=>{p.kill();process.exitCode=1},12000)
p.onData(data=>{output+=data})
p.onExit(({exitCode})=>{
  clearTimeout(timer)
  assert.equal(exitCode,0)
  assert.equal(fs.readFileSync('/tmp/pty-dimensions','utf8').trim(),'45 95')
  assert(output.includes('techcode-42'))
  console.log('Packaged terminal passed shell I/O and resize')
})
p.resize(95,45)
p.write("stty size > /tmp/pty-dimensions; printf 'techcode-%s\\n' 42; exit\r")
