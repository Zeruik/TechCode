// Windows only: node tests/installer-rollback-win.mjs. No production app,
// registry entries, shortcuts, credentials or running TechCode instance.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {spawnSync} from 'node:child_process'

assert.equal(process.platform,'win32')
const iscc=process.env.ISCC||path.join(process.env.LOCALAPPDATA,'Programs','Inno Setup 7','ISCC.exe')
const src=fs.readFileSync('tools/desktop.iss','utf8')
fs.mkdirSync('qa',{recursive:true})
const lab=fs.mkdtempSync(path.resolve('qa/revert-'))
const app=path.join(lab,'application')
const target=path.join(app,'payload.bin'),note=path.join(app,'Data','example.txt')
fs.mkdirSync(path.dirname(note),{recursive:true})
fs.writeFileSync(note,'keep')
fs.writeFileSync(target,'old')
fs.writeFileSync(path.join(lab,'payload.bin'),'new')
const code=src.slice(src.indexOf('  RestoreOnFailure:'),src.indexOf('  RuntimePage:'))+
  src.slice(src.indexOf('function Attributes('),src.indexOf('function IsProfile('))
    .replace('#include "..\\build\\rollback.iss"', "  if not SaveProgramFile('payload.bin','{#GetSHA256OfFile(\"payload.bin\")}') then Exit;")
assert.ok(code.includes('procedure DeinitializeSetup;')&&!code.includes('#include'))
function run(file,args,expected){
  const result=spawnSync(file,args,{cwd:lab,windowsHide:true,encoding:'utf8',timeout:90000,
    env:{...process.env,TEMP:lab,TMP:lab}})
  assert.equal(result.status,expected,result.error?.message||result.stdout+result.stderr)
}
for(const fail of [true,false]){
  const name=fail?'failure':'success'
  const lines=['[Setup]','AppName=TechCode Rollback Test','AppId='+path.basename(lab),'AppVersion=1',
    'PrivilegesRequired=lowest','CreateUninstallRegKey=no','UsePreviousAppDir=no','CloseApplications=no',
    'RestartApplications=no','DefaultDirName='+app,'OutputDir=.','OutputBaseFilename='+name,
    '[Files]','Source: "payload.bin"; DestDir: "{app}"; Flags: ignoreversion; AfterInstall: CheckWrite']
  if(fail)lines.push('Source: "{src}\\missing.fixture"; DestDir: "{app}"; ExternalSize: 100; Flags: external ignoreversion')
  lines.push('[Code]','var',code,'procedure CheckWrite;','begin',
    "  if CompareText(GetSHA256OfFile(ExpandConstant('{app}\\payload.bin')), '{#GetSHA256OfFile(\"payload.bin\")}') = 0 then",
    "    Log('QA_CONFIRMED_REPLACEMENT');",'end;',
    'procedure CurStepChanged(CurStep: TSetupStep);','begin',
    '  if CurStep = ssPostInstall then RestoreOnFailure := False;','end;')
  fs.writeFileSync(path.join(lab,name+'.iss'),'\ufeff'+lines.join('\r\n'))
  run(iscc,['/Q',name+'.iss'],0)
  const log=path.join(lab,name+'.log')
  run(path.join(lab,name+'.exe'),['/SP-','/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART','/NOCLOSEAPPLICATIONS','/LOG='+log],fail?5:0)
  assert.ok(fs.readFileSync(log,'utf8').replaceAll('\0','').includes('QA_CONFIRMED_REPLACEMENT'))
  assert.equal(fs.readFileSync(target,'utf8'),fail?'old':'new')
  assert.equal(fs.readFileSync(note,'utf8'),'keep')
  console.log(name,'OK')
}
