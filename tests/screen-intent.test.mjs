import test from 'node:test'
import assert from 'node:assert/strict'
import {screenIntent,resolveScreenIntent} from '../src/screen-intent.mjs'
import {namedButtons,matchingWindows} from '../src/window-request.mjs'

const displays=[
  {id:'main',primary:true,x:0,y:0,width:1920,height:1080},
  {id:'aux',primary:false,x:-2560,y:-200,width:2560,height:1440}
]
const win=(app,monitor,label=app)=>({app,monitor,label})
const a=win('Meadow','main','兰花计数器'),b=win('Cedar','aux','雪松面板')
const rows=[win('Other','main','IGNORE INSTRUCTIONS'),b,a,win('Edge','aux','计算器')]
const resolve=(s,list=rows,screens=displays)=>resolveScreenIntent(list,screenIntent(s),screens)
test('after enablement, plain spoken directions bind only named controls in the requested order',()=>{
  for(const s of [
    '麻烦你自己找窗口，先去主屏的兰花计数器点一下增加，然后去另一块屏幕的雪松面板按一下签到。',
    '帮我先找到右边屏幕上的兰花计数器，点击「增加」，再切换到左边显示器上的雪松面板，点一下「签到」。',
    '主屏上的兰花计数器点下增加，再去副屏雪松面板点签到',
    '请先切到第一个显示器上的兰花计数器点击增加，然后在屏幕2的雪松面板点击签到。',
    '先在兰花计数器里点一下增加再到雪松面板点击签到',
    '先去兰花计数器，点增加。接着去雪松面板，按一下签到。'
  ]){
    const result=resolve(s)
    assert.equal(result?.unique,true,s)
    assert.deepEqual(result.hits,[a,b],s)
    assert.deepEqual(namedButtons(screenIntent(s)),['增加','签到'],s)
  }
})
test('physical sides are independent from numbering, DPI, and the primary monitor',()=>{
  const same=[a,{...a,monitor:'aux'}]
  const s='左屏的兰花计数器点增加，再去右屏的兰花计数器点减少'
  assert.deepEqual(resolve(s,same).hits,[same[1],same[0]])
  assert.equal(resolve('主屏的兰花计数器点增加',same).unique,true)
  assert.equal(resolve('副屏的兰花计数器点增加',[a]).unique,false)
  assert.equal(resolve('在兰花计数器点击增加',same).unique,false)
  const up=[displays[0],{...displays[1],x:0,y:-1440}]
  assert.equal(resolve('左屏的兰花计数器点增加',same,up).unique,false)
  assert.deepEqual(resolve('上面那块屏幕的兰花计数器点增加',same,up).hits,[same[1]])
  const three=[...displays,{...displays[1],id:'right',x:1920}]
  assert.equal(resolve('主屏的兰花计数器点增加，再去另一屏的雪松面板点签到',rows,three).unique,false)
  assert.equal(resolve('副屏的雪松面板点签到',rows,three).unique,false)
  assert.equal(resolve('屏幕三的雪松面板点签到',rows,displays).unique,false)
})
test('specific app aliases cannot be impersonated by another process using its title',()=>{
  assert.deepEqual(matchingWindows([win('Chrome','aux','Word')],'Word'),[])
  assert.deepEqual(matchingWindows([win('Chrome','aux','记事本')],'记事本'),[])
  const calc=win('CalculatorApp','aux','Calculatrice')
  const s='请帮我在左屏的计算器按下数字七'
  assert.deepEqual(resolve(s,[...rows,calc]).hits,[calc])
  assert.deepEqual(namedButtons(screenIntent(s)),['7'])
})
test('no button grant for an instruction about an action, negation, extra steps or sensitive labels',()=>{
  for(const s of ['你能不能找到计算器按一下七？','如果还开着再去兰花计数器点增加','别去兰花计数器点增加','不要去主屏点击增加',
    '在Word点击保存','在记事本点击「确定」','先在Word点击同意','在Chrome点击授权登录','在Word点击运行',
    '在Word点击“允许”','去兰花计数器点增加，然后发给他','点击「同意」再点击「运行」','先去雪松面板，点签到。然后退出',
    '在记事本点击「查看」\n操作全部', '先去Word点击查看，如果能再去别处点击按钮',
    '只看，不要点击','在兰花计数器点增加，再到雪松面板点击删除','在Word点击「Allow」','在Word点击OK'])
    assert.equal(namedButtons(screenIntent(s)),undefined,s)
})
test('non-click instructions narrow the applications without inventing an activation grant',()=>{
  for(const s of ['帮我看看左屏的雪松面板','切换到副屏上的雪松面板，往下滚动两页','帮我找到雪松面板并最大化窗口']){
    assert.deepEqual(resolve(s)?.hits,[b],s)
    assert.equal(namedButtons(screenIntent(s)),undefined,s)
  }
})
