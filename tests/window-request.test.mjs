import test from 'node:test'
import assert from 'node:assert/strict'
import {windowRequest,resolveWindows,requestTargets,namedButtons} from '../src/window-request.mjs'

const sample=[
  {id:'a',app:'WINWORD.EXE',label:'Demo A'},
  {id:'b',app:'wpp',label:'Demo B'},
  {id:'c',app:'Notepad',label:'Orchid'},
  {id:'d',app:'notepad',label:'Orchid 2'}
]

test('explicit application matching stays local and requires an unambiguous title or process',()=>{
  for(const text of ['在 Word 窗口里点击「查看」','请帮我切到Word，然后点击「查看」','帮我找到电脑上的Word窗口点击「查看」']){
    const request=windowRequest(text)
    assert.equal(request.action,'点击「查看」')
    assert.equal(request.guide,false)
    assert.deepEqual(resolveWindows(sample,request).hits,[sample[0]])
  }
  const mark=windowRequest('请在WPS演示中标出「新增」')
  assert.equal(mark.guide,true)
  assert.deepEqual(resolveWindows(sample,mark).hits,[sample[1]])
  const ambiguous=windowRequest('在记事本中输入文字')
  assert.equal(resolveWindows(sample,ambiguous).unique,false)
  assert.deepEqual(resolveWindows(sample,ambiguous).hits,sample.slice(2))
  assert.deepEqual(requestTargets([sample[2]],ambiguous),[1])
  assert.equal(resolveWindows(sample,windowRequest('在「Demo」点击「按钮」')).missing,true)
})

test('localized Calculator resolves the application, not a matching browser title or arbitrary frame',()=>{
  const calc={app:'CalculatorApp',label:'小算盤'}
  const rows=[{app:'msedge',label:'计算器'},{app:'ApplicationFrameHost',label:'小算盤'},calc]
  for(const name of ['计算器','小算盤','計算機','Calculator']){
    const r=windowRequest('帮我找到'+name+'，点一下7。')
    assert.deepEqual(resolveWindows(rows,r).hits,[calc])
    assert.equal(resolveWindows(rows.slice(0,2),r).missing,true)
    assert.equal(resolveWindows([...rows,{...calc}],r).unique,false)
    assert.deepEqual(namedButtons(r),['7'])
  }
})

test('duplicate and ambiguous target sets are not selected, and selection order is independent of display order',()=>{
  const request=windowRequest('在「Demo B」和「Demo A」两个窗口分别点击「确定」')
  assert.deepEqual(requestTargets(sample.slice(0,2),request),[2,1])
  assert.equal(requestTargets(sample,request),undefined)
  assert.equal(requestTargets(sample.slice(0,1),request),undefined)
  assert.equal(resolveWindows([...sample,{id:'other',label:'Demo A',app:'test'}],request).unique,false)
  assert.equal(resolveWindows(sample,windowRequest('在「Demo A」和「Word」分别点击「确定」')).unique,false)
})

test('ordinary messages, text about a page, disguised duplicate titles and invisible controls do not start a picker',()=>{
  for(const text of ['你可以在Word里点击按钮吗','在内置浏览器点击按钮','在「登录\u202e页面」输入文字','在记事本里\n点击「保存」',
    '在「A1」和「a1」分别点击「保存」','在「我的屏幕」里拖动鼠标','说明一下 WPS 操作步骤','在「电脑\u200d」点击「确定」','在「Demo A」和「Demo B」分别点击「确认」再下载']){
    assert.equal(windowRequest(text),undefined,text)
  }
})

test('spoken two-app commands preserve order and require both actual targets',()=>{
  const a={app:'OrchidDesk',label:'兰花计数器'},b={app:'CedarBoard',label:'雪松面板'}
  const request=windowRequest('帮我找到兰花计数器，点一下增加，再切到雪松面板，点一下签到。')
  assert.deepEqual(requestTargets([b,a],request),[2,1])
  assert.equal(requestTargets([a],request),undefined)
  assert.equal(resolveWindows([a,b,{...a}],request).unique,false)
  assert.deepEqual(windowRequest('请帮我找到雪松面板，点击签到，然后切换到兰花计数器，点击增加。').names,[b.label,a.label])
  assert.equal(windowRequest('在项目里查看代码'),undefined)
  assert.equal(windowRequest('帮我找到计算器，点一下历史记录').name,'计算器')
})

test('automatic clicks require explicit button names and exclude sensitive and guidance requests',()=>{
  assert.deepEqual(namedButtons(windowRequest('帮我找到兰花计数器，点一下增加，再切到雪松面板，点一下签到。')),['增加','签到'])
  assert.deepEqual(namedButtons(windowRequest('在计算器窗口点击「历史记录」')),['历史记录'])
  assert.deepEqual(namedButtons(windowRequest('帮我找到计算器，按一下数字七，再切到字符映射表，点击选择。')),['7','选择'])
  assert.deepEqual(namedButtons(windowRequest('帮我找到兰花计数器，点一下七。')),['七'])
  for(const text of ['在字符映射表中点击复制','在 Word 窗口里点击「删除」','在记事本窗口输入消息','在计算器里查看历史','帮我找到兰花计数器，点击增加，再切到雪松面板，点击支付。'])
    assert.equal(namedButtons(windowRequest(text)),undefined)
})
