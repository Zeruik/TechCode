import test from 'node:test'
import assert from 'node:assert/strict'
import {screenIntent,quickScreenRequest,resolveScreenIntent} from '../src/screen-intent.mjs'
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
    assert.deepEqual(quickScreenRequest(s),screenIntent(s),s)
  }
})
test('direct send uses the same labels and monitor order for verb-first or verb-last speech',()=>{
  for(const prompt of [
    '先点击右屏上的兰花计数器里的「增加」按钮，再点一下左屏的雪松面板中的签到。',
    '请把主屏的兰花计数器里的增加点一下，然后把另一块屏幕的雪松面板的签到按一下。',
    '请你帮我先在右屏的兰花计数器点击一下增加，再去左屏的雪松面板按下签到。'
  ]){
    const request=quickScreenRequest(prompt)
    assert.deepEqual(namedButtons(request),['增加','签到'],prompt)
    assert.deepEqual(resolveScreenIntent(rows,request,displays)?.hits,[a,b],prompt)
  }
  assert.deepEqual(namedButtons(quickScreenRequest('请点击计算器中的数字 7')),['7'])
  assert.deepEqual(namedButtons(quickScreenRequest('在记事本里点击「查看」')),['查看'])
})
test('auto discovery never grants controls to questions, examples, negations or multi-match guesses',()=>{
  for(const prompt of [
    '你能在计算器点击七吗','不要点一下计算器里的数字七','在计算器点一下七？','把例子翻译一下：在计算器点击七',
    '如果方便，点击计算器中的七','请在计算器点击七，示例而已','去主屏找一个窗口','请自己决定按哪个','点击提交',
    '在兰花计数器点击增加，然后去雪松面板点击同意','请帮我在计算器点一下七\n再点八','指一下计算器里的七',
    '只想看看记事本','找到记事本并关闭','在雪松面板点一下保存','点击记事本里面的粘贴'
  ])assert.equal(quickScreenRequest(prompt),undefined,prompt)
  const request=quickScreenRequest('点击左屏的雪松面板里的签到')
  assert.deepEqual(resolveScreenIntent([...rows,win('Cedar2','aux','雪松面板')],request,displays).hits,[])
  assert.deepEqual(resolveScreenIntent([...rows,win('Cedar2','main','雪松面板')],request,displays).hits,[b])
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

test('direct launch is limited to a user-named built-in app and ordinary controls',()=>{
  for(const t of ['打开计算器并点7','先打开记事本，然后点一下「查看」','帮我打开计算器点击数字七，再按一下八'])
    assert.ok(quickScreenRequest(t)?.launch,t)
  for(const t of ['打开计算器','打开计算器点删除','打开记事本点保存','打开记事本点弹窗里的允许','打开浏览器并点7','打开计算器点7，再切到别的程序点8','打开计算器，点运行','写个脚本打开计算器点7','你能打开计算器点7吗','请不要打开计算器点7'])
    assert.equal(quickScreenRequest(t),undefined,t)
})

test('spoken lookup order, nested politeness and calculator keys bind to exact controls',()=>{
  for(const prompt of ['你自己找一下主屏的计算器，帮我点一下七，然后再按八','麻烦在左边那块屏幕上找到计算器，点一下数字 7，然后按数字 8。','你帮我切到计算器按七，再按八','帮我找到计算器窗口，点一下7，再帮我点8。']){
    const intent=quickScreenRequest(prompt)
    assert.deepEqual(namedButtons(intent),['7','8'],prompt)
    assert.deepEqual(intent.names,['计算器','计算器'])
    assert.deepEqual(intent.same,[false,true])
  }
  assert.deepEqual(namedButtons(quickScreenRequest('在计算器点击数字一再按一下加号再点击数字二最后按等于')),['1','+','2','='])
  assert.deepEqual(namedButtons(quickScreenRequest('请点一下记事本「查看」')),['查看'])
  assert.deepEqual(namedButtons(quickScreenRequest('在甲面板按一下加号')),['加号'])
})
test('switch back is a reference to an identified earlier target only',()=>{
  for(const prompt of ['你自己找一下主屏的兰花计数器，帮我取消勾选「Include」，再去另一个屏幕的雪松面板取消勾选「Include」，最后切回来取消勾选「Flag」。',
    '麻烦在右边那块屏幕上找到兰花计数器，取消勾选「Include」，再切换到左边的雪松面板取消勾选「Include」，然后切回上一个窗口取消勾选Flag。']){
    const request=quickScreenRequest(prompt)
    assert.deepEqual(namedButtons(request),['Include','Include','Flag'])
    assert.deepEqual(request.back,[false,false,true])
    assert.deepEqual(resolveScreenIntent(rows,request,displays).hits,[a,b,a])
    assert.equal(resolveScreenIntent([a],request,displays).unique,false)
  }
  for(const s of ['切回来点一下七','先在兰花计数器点击增加，然后切回来点减少','请勿帮我找到兰花计数器并点击增加',
    '没让你帮我切到计算器按七','你自己找一下计算器按七，然后打开记事本','在记事本点一下查看，再按一下保存','请点一下记事本「同意」']){
    assert.equal(quickScreenRequest(s),undefined,s)
  }
})
test('only an explicit return allows the same button again after another window',()=>{
  const request=quickScreenRequest('你自己找一下主屏的兰花计数器，点一下增加，再去另一个屏幕的雪松面板点一下签到，最后切回来点一下增加。')
  assert.deepEqual(namedButtons(request),['增加','签到','增加'])
  assert.deepEqual(resolveScreenIntent(rows,request,displays).hits,[a,b,a])
  assert.equal(resolveScreenIntent(rows,{...request,back:undefined},displays).unique,false)
  assert.equal(resolveScreenIntent([a],request,displays).unique,false)
})
