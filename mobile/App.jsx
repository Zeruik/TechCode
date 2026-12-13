import React,{createContext,useContext,useEffect,useRef,useState} from 'react'
import {ActivityIndicator,Alert,AppState,BackHandler,Image,Keyboard,KeyboardAvoidingView,Linking,Modal,Platform,Pressable,RefreshControl,ScrollView,Text,TextInput,View,useColorScheme} from 'react-native'
import {SafeAreaProvider,SafeAreaView,useSafeAreaInsets} from 'react-native-safe-area-context'
import {StatusBar} from 'expo-status-bar'
import {CameraView,useCameraPermissions} from 'expo-camera'
import {randomUUID} from 'expo-crypto'
import {connect} from './link'
import {checkUpdate} from './updates'
import {themes} from './styles'
import config from './app.json'

const Theme=createContext(themes.light)
const icon=require('./assets/icon.png')
const faded=({pressed})=>({opacity:pressed?0.65:1})
const effort=e=>({auto:'默认',none:'关闭',enabled:'开启',minimal:'最小',low:'低',medium:'中',high:'高',xhigh:'极高',max:'最高',ultra:'超高'})[e]||e
const phase=v=>({running:'执行中',queued:'排队中',stopped:'已停止',error:'未完成',done:'已结束',failed:'失败',waiting:'待确认'})[v]||v
const receiptWarning='未收到操作回执。请先核对电脑上的任务，避免重复发送。'

function Button({children,onPress,disabled=false,primary,link,compact,selected,fill,label}){
  const {s}=useContext(Theme)
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{disabled,selected:!!selected}}
    disabled={disabled} onPress={onPress} style={({pressed})=>[s.button,primary&&s.primary,link&&s.link,selected&&s.selected,
      compact&&s.compact,fill&&s.flex,{opacity:disabled?0.45:pressed?0.68:1}]}>
    <Text style={[s.buttonText,(link||selected)&&s.linkText,primary&&s.primaryText]}>{children}</Text>
  </Pressable>
}
function Sheet({title,onClose,children,actions}){
  const {s}=useContext(Theme),insets=useSafeAreaInsets()
  return <Modal transparent animationType="slide" onRequestClose={onClose} visible>
    <View style={s.backdrop}><View accessibilityViewIsModal style={[s.sheet,{paddingBottom:Math.max(insets.bottom,18)}]}>
      <View style={s.row}>
        <Text style={[s.subtitle,s.flex]} numberOfLines={2}>{title}</Text>
        <Button link onPress={onClose}>关闭</Button>
      </View>
      <ScrollView style={{flexShrink:1}} contentContainerStyle={{gap:14,paddingBottom:5}}>{children}</ScrollView>
      {actions}
    </View></View>
  </Modal>
}
function CheckUpdates(){
  const [busy,setBusy]=useState(false)
  async function check(){
    setBusy(true)
    try{
      const {latest,available,url}=await checkUpdate()
      if(!available)return Alert.alert('暂无新版本','当前手机端 · '+config.expo.version)
      if(!/^https:\/\/(?:github\.com\/Zeruik\/TechCode\/releases(?:[/?#]|$)|zeruik\.top[/?#]|apps\.apple\.com\/|play\.google\.com\/)/i.test(url))throw Error()
      Alert.alert('手机端有新版本',latest+' 可用。升级前请先核对进行中的任务。',[
        {text:'稍后',style:'cancel'},
        {text:'查看更新',onPress:()=>Linking.openURL(url).catch(()=>Alert.alert('无法打开更新地址'))}
      ])
    }catch{Alert.alert('暂时无法检查更新','请检查网络，稍后再试。')}
    finally{setBusy(false)}
  }
  return <Button link disabled={busy} onPress={check}>{busy?'检查中…':'检查更新'}</Button>
}
function Brand({onExit}){
  const {s}=useContext(Theme)
  return <View style={s.top}>
    <Image style={s.icon} source={icon}/><Text style={[s.brand,s.flex]}>TechCode</Text>
    {onExit?<Button link onPress={onExit}>断开</Button>:<CheckUpdates/>}
  </View>
}
function Pair({onScan,error}){
  const {s}=useContext(Theme)
  const [permission,request]=useCameraPermissions()
  const [camera,setCamera]=useState(false)
  const captured=useRef(false)
  async function scan(){
    try{
      if(permission?.granted||(await request()).granted){
        captured.current=false
        setCamera(true)
      }else Alert.alert('需要相机权限','请在手机设置中允许 TechCode 使用相机以扫描电脑上的配对码。')
    }catch{Alert.alert('相机暂时不可用','请检查相机权限后重试。')}
  }
  return <>
    <Brand/>
    <ScrollView contentContainerStyle={[s.area,{justifyContent:'center'}]}>
      <View style={s.center}>
        <Image source={icon} style={s.hero}/>
        <Text style={s.heading}>连接你的电脑</Text>
        <Text style={[s.soft,{textAlign:'center'}]}>无需注册，仅连接你本人授权的电脑。</Text>
      </View>
      <View style={[s.card,{gap:18,padding:20}]}>
        {[
          ['在电脑打开项目','进入设置 → 关联账号 → 手机接力。'],
          ['生成配对码','用本 App 扫码。二维码两分钟内有效。'],
          ['核对六位数字','两端一致后，在电脑上确认连接。']
        ].map(([title,body],i)=><View style={[s.row,{gap:12}]} key={title}>
          <View style={s.badge}><Text style={s.accent}>{i+1}</Text></View>
          <View style={s.flex}><Text style={s.subtitle}>{title}</Text><Text style={s.soft}>{body}</Text></View>
        </View>)}
      </View>
      {!!error&&<Text accessibilityRole="alert" style={[s.tinted,s.accent]}>{error}</Text>}
      <Button primary onPress={scan}>扫码登录电脑</Button>
      <Text style={[s.small,{textAlign:'center'}]}>临时加密连接 · 不保存历史到手机{ '\n' }电脑退出后需重新配对</Text>
      <View style={[s.row,{justifyContent:'center'}]}>
        <Text style={s.small}>关于 TechCode · {config.expo.version}</Text>
        <Button link onPress={()=>Linking.openURL('https://zeruik.top/').catch(()=>Alert.alert('无法打开官网'))}>zeruik.top ↗</Button>
      </View>
    </ScrollView>
    {camera&&<Modal visible animationType="slide" onRequestClose={()=>setCamera(false)}>
      <SafeAreaView style={s.camera}>
        <Text style={s.white}>将配对码放入框内</Text>
        <View style={s.frame}><CameraView style={s.flex} facing="back" barcodeScannerSettings={{barcodeTypes:['qr']}}
          onMountError={()=>{setCamera(false);Alert.alert('无法启动相机')}}
          onBarcodeScanned={({data})=>{
            if(captured.current)return
            captured.current=true
            setCamera(false)
            onScan(data)
          }}/></View>
        <Text style={[s.white,{fontSize:14}]}>仅扫描你自己电脑上显示的二维码。</Text>
        <Button onPress={()=>setCamera(false)}>取消扫码</Button>
      </SafeAreaView>
    </Modal>}
  </>
}
function Pending({state,detail,exit}){
  const {s,c}=useContext(Theme)
  return <>
    <Brand onExit={exit}/>
    <ScrollView contentContainerStyle={[s.area,{justifyContent:'center'}]}>
      <View style={[s.card,s.center]}>
        {state!=='verify'&&<ActivityIndicator color={c.primary} size="large"/>}
        <Text style={s.subtitle}>{state==='verify'?'请核对配对码':state==='offline'?'正在重新连接':'正在连接电脑'}</Text>
        {state==='verify'&&<Text style={s.code}>{detail}</Text>}
        <Text style={[s.soft,{textAlign:'center'}]}>{state==='verify'?'确认电脑也显示相同的数字后，在电脑上点「数字一致，允许连接」。':state==='offline'?'操作不会自动重发。若电脑已退出、锁屏或撤销授权，请重新扫码。':'保持电脑端打开，等待设备验证。'}</Text>
        <Button link onPress={exit}>返回配对首页</Button>
      </View>
    </ScrollView>
  </>
}

function describe(data,choice){
  const provider=data.providers?.find(p=>p.id===choice?.provider)
  const model=provider?.models.find(m=>m.id===choice.model)
  if(!model?.levels.includes(choice.effort))return null
  return {provider:provider.name||provider.id,model:model.name||model.id,level:'思考 · '+effort(choice.effort),cloud:provider.id!=='local'}
}
function Picker({data,initial,close,apply}){
  const {s}=useContext(Theme)
  const fromModel=(p,m=p.models[0])=>({provider:p.id,model:m.id,effort:m.effort||m.levels[0]})
  const desktop='desktopSelection'in data?data.desktopSelection:data.selection
  const providers=data.providers.filter(p=>p.models.length)
  const [choice,pick]=useState(()=>describe(data,initial)?initial:fromModel(providers[0]))
  const provider=providers.find(p=>p.id===choice.provider)
  const model=provider.models.find(m=>m.id===choice.model)
  return <Sheet title="选择模型" onClose={close}
    actions={<View style={s.row}><Button fill disabled={!describe(data,desktop)} onPress={()=>pick(desktop)}>跟随电脑</Button>
      <Button fill primary onPress={()=>apply(choice)}>使用选择</Button></View>}>
    <Text style={s.soft}>服务商</Text>
    <View style={s.wrap}>{providers.map(p=><Button key={p.id} compact selected={p===provider} onPress={()=>pick(fromModel(p))}>{p.name||p.id}</Button>)}</View>
    <Text style={s.soft}>模型</Text>
    <View style={s.wrap}>{provider.models.map(m=><Button key={m.id} compact selected={m===model} onPress={()=>pick(fromModel(provider,m))}>{m.name||m.id}</Button>)}</View>
    <Text style={s.soft}>思考强度</Text>
    <View style={s.wrap}>{model.levels.map(l=><Button key={l} compact selected={choice.effort===l} onPress={()=>pick({...choice,effort:l})}>{effort(l)}</Button>)}</View>
    <Text style={s.small}>{provider.id===data.provider?'沿用当前对话。':'切换服务商会新建对话，不带原对话历史。'}{provider.id==='local'?'在电脑上运行。':'发送前需确认云端用量。'}</Text>
  </Sheet>
}
function ThreadList({list,open}){
  const {s}=useContext(Theme)
  return <>
    <View style={{gap:4}}>
      <Text style={s.label}>我的项目</Text>
      <Text style={s.heading}>{list.project.name}</Text>
      <View style={s.row}><Text style={s.on}>已连接</Text><Text style={s.soft}>{list.control?'可接续任务':'仅查看'} · {list.total} 条对话</Text></View>
    </View>
    <View style={s.list}>
      {list.rows.map(row=><Pressable accessibilityRole="button" key={row.id} style={p=>[s.entry,faded(p)]} onPress={()=>open(row)}>
        {row.active&&<View style={s.dot}/>}
        <View style={s.flex}>
          <Text style={s.subtitle} numberOfLines={2}>{row.title||'未命名对话'}</Text>
          <Text style={s.small}>{row.provider==='local'?'本机模型':row.provider}</Text>
        </View>
        {(row.active||row.archived||row.waiting)&&<Text style={[s.small,row.waiting&&s.accent]}>{row.waiting?'待确认':row.active?'执行中':'已归档'}</Text>}
        <Text style={s.chevron}>›</Text>
      </Pressable>)}
    </View>
    {!list.total&&<Text style={s.soft}>请先在电脑的此项目中开启一条对话。</Text>}
  </>
}
function Turn({item,preview}){
  const {s}=useContext(Theme)
  const [open,expand]=useState(false)
  const execution=[...item.tools,...item.workers]
  return <View style={s.chat}>
    {!!item.prompt&&<View style={s.user}><Text style={s.text} selectable>{item.prompt}</Text></View>}
    <View style={s.card}>
      <View style={s.row}>
        <Image source={icon} style={{width:25,height:25,borderRadius:8}}/>
        <Text style={[s.small,s.flex]}>{[item.model,item.effort&&'思考 · '+effort(item.effort)].filter(Boolean).join(' · ')}</Text>
        <Text style={s.small}>{phase(item.state)}</Text>
      </View>
      {!!item.answer&&<Text selectable style={s.text}>{item.answer}</Text>}
      {!!item.error&&<Text selectable style={s.accent}>{item.error}</Text>}
      {!!execution.length&&<Pressable accessibilityRole="button" accessibilityState={{expanded:open}} style={p=>[s.file,faded(p)]} onPress={()=>expand(!open)}>
        <Text style={s.soft}>{open?'收起':'展开'}执行记录 · {execution.length}</Text>
        {open&&execution.map(([title,state],i)=><Text key={i} style={s.soft}>{title} · {phase(state)}</Text>)}
      </Pressable>}
      {item.files.map(f=><Button disabled={!f.verified} key={f.i} onPress={()=>preview(item.id,f)}>{(f.verified?'查看 · ':'未核实 · ')+f.name}</Button>)}
    </View>
  </View>
}

// Every screen is bound to one desktop project and one history page. A tap
// cannot be redirected to a different thread by a late network response.
function Workspace({session,exit}){
  const {s}=useContext(Theme)
  const [route,setRoute]=useState(session.route)
  const [busy,lock]=useState(false)
  const [headerHeight,setHeader]=useState(62)
  const {thread,project,page,listPage}=route
  const move=next=>{
    if(session.inFlight)return
    session.route=next
    setRoute(next)
  }
  const back=()=>move({page:0,listPage})
  useEffect(()=>{
    const key=BackHandler.addEventListener('hardwareBackPress',()=>{
      if(thread)back()
      else exit()
      return true
    })
    return ()=>key.remove()
  })
  return <>
    {thread?<View style={s.top} onLayout={e=>setHeader(e.nativeEvent.layout.height)}>
      <Button link disabled={busy} onPress={back}>‹ 项目</Button>
      <Text numberOfLines={1} style={[s.subtitle,s.flex]}>{thread.title||'未命名对话'}</Text>
      <Button link onPress={exit}>断开</Button>
    </View>:<Brand onExit={exit}/>}
    <Reader key={JSON.stringify([project,thread?.id,page,listPage])} {...{session,route,move,lock,busy,headerHeight}}/>
  </>
}
function Reader({session,route,move,lock,busy,headerHeight}){
  const {s,c}=useContext(Theme)
  const insets=useSafeAreaInsets()
  const {thread,project,page,listPage}=route
  const {link,drafts}=session
  const [data,setData]=useState(null)
  const [notice,warn]=useState(session.unknown?receiptWarning:'')
  const [problem,setProblem]=useState('')
  const [modal,present]=useState(null)
  const [selection,pick]=useState(null)
  const [draft,edit]=useState(drafts.get(thread?.id)||'')
  const [refreshing,setPull]=useState(false)
  const scroll=useRef(null),follow=useRef(true),live=useRef(false)
  const latest=useRef(),reading=useRef(null),view=useRef('')
  const scope={project,thread:thread?.id}
  const current=()=>live.current&&session.route===route&&session.online
  function updateDraft(value){drafts.set(thread.id,value);edit(value)}
  async function refresh(pull=false){
    if(!current()||session.inFlight||reading.current)return
    const marker={}
    reading.current=marker
    if(pull)setPull(true)
    try{
      const next=await link.request(thread?'thread.history':'thread.list',thread?{v:1,...scope,page}:{v:1,page:listPage})
      if(!current()||reading.current!==marker)return
      if(!next)throw Error()
      if(!thread&&listPage&&listPage*30>=next.total){move({page:0,listPage:0});return}
      setProblem('')
      const fingerprint=JSON.stringify(next)
      if(view.current===fingerprint)return
      view.current=fingerprint
      if(thread&&latest.current&&(latest.current.revision!==next.revision||latest.current.approval?.token!==next.approval?.token)){
        present(null)
        pick(null)
      }
      latest.current=next
      setData(next)
    }catch{
      if(current()&&reading.current===marker){
        latest.current=null;view.current='';setData(null);present(null);pick(null)
        setProblem('暂时无法读取，请下拉刷新或回到电脑核对授权。')
      }
    }finally{
      if(reading.current===marker){reading.current=null;if(current())setPull(false)}
    }
  }
  useEffect(()=>{
    live.current=true
    refresh()
    let timer
    const tick=()=>{
      if(AppState.currentState==='active')refresh()
      const wait=page?20000:latest.current?.active?1800:thread?7000:4500
      timer=setTimeout(tick,wait)
    }
    timer=setTimeout(tick,2200)
    const listener=AppState.addEventListener('change',value=>{if(value==='active')refresh()})
    return ()=>{live.current=false;reading.current=null;clearTimeout(timer);listener.remove()}
  },[])
  const close=()=>present(null)
  const show=value=>{Keyboard.dismiss();present(value)}
  const chosen=data?.active?data.selection:selection||data?.selection
  const info=data&&describe(data,chosen)
  async function preview(turn,file){
    if(!current()||session.inFlight)return
    const wait={type:'loading',file}
    show(wait)
    try{
      const result=await link.request('artifact.preview',{v:1,...scope,turn,index:file.i})
      if(typeof result?.text!=='string')throw Error()
      if(current())present(old=>old===wait?{type:'file',file,text:result.text}:old)
    }catch{
      if(current())present(old=>old===wait?{type:'file',file,text:'此文件已改变、过大或不支持手机预览。请在电脑核对。'}:old)
    }
  }
  async function send(op,extra={}){
    if(!current()||session.inFlight||page||!thread||!data)return
    if(latest.current?.revision!==data.revision||latest.current?.approval?.token!==data.approval?.token){
      present(null);warn('电脑上的任务已更新，请重新核对。');return
    }
    close();Keyboard.dismiss();lock(true);setPull(false)
    reading.current=null
    session.inFlight=true
    let target
    try{
      const ok=await link.request(op,{v:1,...scope,turn:data.turn,id:randomUUID(),revision:data.revision,...extra})
      if(!current())return
      if(!ok?.accepted)throw Error()
      session.unknown=false
      warn('')
      if(extra.text&&extra.text===drafts.get(thread.id))updateDraft('')
      if(ok.thread&&ok.thread!==thread.id&&op==='turn.start'){
        target={...route,page:0,thread:{id:ok.thread,title:extra.text.trim().slice(0,35),provider:extra.selection.provider}}
      }
      follow.current=true
    }catch{
      if(current()){session.unknown=true;warn(receiptWarning)}
    }finally{
      if(current()){
        session.inFlight=false
        lock(false)
        // Disable the just-used revision until a fresh snapshot arrives.
        latest.current=null;view.current='';setData(null);pick(null)
        if(target)move(target)
        else refresh()
      }
    }
  }
  function submit(op){
    if(!draft.trim()||!info||busy)return
    const extra={text:draft,...(op==='turn.start'?{selection:chosen}:{})}
    if(info.cloud)return show({type:'cloud',op,extra,info,fresh:chosen.provider!==data.provider})
    send(op,extra)
  }
  const isCurrent=!!(thread&&data&&!page)
  const writing=isCurrent&&(data.canStart||data.active&&data.mine)
  const q=isCurrent&&data.approval
  const canSubmit=!!info&&!!draft.trim()&&!busy&&!session.unknown
  return <KeyboardAvoidingView behavior={Platform.OS==='ios'?'padding':undefined}
    keyboardVerticalOffset={insets.top+headerHeight} style={s.flex}>
    {!!notice&&<View style={[s.row,s.tinted,{marginHorizontal:12,marginTop:6}]}>
      <Text style={[s.small,s.flex]}>{notice}</Text>
      <Button compact onPress={()=>{session.unknown=false;warn('');refresh()}}>已核对</Button>
    </View>}
    <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={s.area}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={()=>refresh(true)} tintColor={c.red}/>}
      onScroll={({nativeEvent:e})=>{follow.current=e.contentSize.height-e.contentOffset.y-e.layoutMeasurement.height<84}}
      scrollEventThrottle={100}
      onContentSizeChange={()=>{if(isCurrent&&follow.current)scroll.current?.scrollToEnd({animated:false})}}>
      {!!problem&&<Text style={s.soft}>{problem}</Text>}
      {!data&&!problem&&<ActivityIndicator color={c.primary}/>}
      {!!data&&(!thread?<>
        <ThreadList list={data} open={row=>move({...route,project:data.project.id,thread:row,page:0})}/>
        <View style={s.row}>
          {listPage>0&&<Button fill onPress={()=>move({...route,listPage:listPage-1})}>上一页</Button>}
          {(listPage+1)*30<data.total&&<Button fill onPress={()=>move({...route,listPage:listPage+1})}>下一页</Button>}
        </View>
        <CheckUpdates/>
      </>:<>
        <View style={s.row}>
          {data.more&&<Button link disabled={busy} onPress={()=>move({...route,page:page+1})}>更早的消息</Button>}
          {page>0&&<Button link onPress={()=>move({...route,page:page-1})}>较新消息</Button>}
          {page>0&&<Button link onPress={()=>move({...route,page:0})}>返回最新</Button>}
        </View>
        {data.items.map(item=><Turn key={item.id} item={item} preview={preview}/>)}
        {isCurrent&&!!data.reason&&<Text style={s.soft}>{data.reason}</Text>}
        {isCurrent&&data.active&&!data.mine&&<Text style={s.soft}>该任务来自其他设备。请在电脑上继续操作。</Text>}
        {isCurrent&&data.waiting&&!q&&<Text style={s.accent}>请在电脑上完成本次确认。</Text>}
        {isCurrent&&!!data.resume&&<View style={s.card}>
          <Text style={s.subtitle}>已暂停的目标</Text>
          <Text style={s.text}>{data.resume.text}</Text>
          <Text style={s.soft}>{data.resume.step}</Text>
          <Button disabled={busy||session.unknown} onPress={()=>send('goal.resume',{goal:data.resume.id})}>继续核对 · 本机只读</Button>
        </View>}
        {isCurrent&&data.queue.map((text,i)=><Text style={s.soft} key={i}>排队中 · {text}</Text>)}
      </>)}
    </ScrollView>
    {writing&&<View style={s.dock}>
      {q?<View style={s.row}>
        <View style={s.flex}><Text style={s.accent}>需要确认写入</Text><Text numberOfLines={1} style={s.small}>{q.file}</Text></View>
        <Button onPress={()=>show({type:'approval'})} disabled={busy||session.unknown} primary>核对内容</Button>
        <Button link disabled={busy} onPress={()=>show({type:'stop'})}>停止</Button>
      </View>:<>
        <TextInput accessibilityLabel="任务内容" style={s.input} value={draft} onChangeText={updateDraft} multiline
          maxLength={4000} placeholder={data.active?'补充要求…':'给电脑发一条任务…'} placeholderTextColor={c.muted}
          editable={!busy} autoCorrect={false} autoComplete="off" importantForAutofill="no"/>
        {draft.length>=3800&&<Text style={s.small}>{draft.length} / 4000</Text>}
        {!!info&&chosen.provider!==data.provider&&<Text style={s.small}>切换服务商将新建同项目对话。</Text>}
        {data.active?<View style={{gap:5}}>
          <Text style={s.small} numberOfLines={2}>{info?[info.provider,info.model,info.level].join(' · '):'模型状态已变化，请在电脑上核对。'}</Text>
          <View style={s.row}>
            <Button disabled={busy} link onPress={()=>show({type:'stop'})}>停止</Button>
            <Button disabled={!canSubmit} compact fill onPress={()=>submit('turn.steer')}>插入</Button>
            <Button disabled={!canSubmit} primary compact fill onPress={()=>submit('turn.queue')}>排队发送</Button>
          </View>
        </View>:<View style={s.row}>
          <Pressable accessibilityRole="button" accessibilityLabel="选择模型与思考强度" style={p=>[s.chooser,faded(p)]}
            disabled={busy||!data.providers?.length} onPress={()=>show({type:'picker'})}>
            {info&&<Text numberOfLines={1} style={s.small}>{info.provider} · {info.level}</Text>}
            <Text numberOfLines={1} style={s.accent}>{info?.model||'请选择模型'} ﹀</Text>
          </Pressable>
          <Button primary disabled={!canSubmit} onPress={()=>submit('turn.start')}>{busy?'发送中':'发送'}</Button>
        </View>}
      </>}
    </View>}
    {modal?.type==='picker'&&writing&&<Picker data={data} initial={chosen} close={close} apply={value=>{pick(value);close()}}/>}
    {modal?.type==='cloud'&&<Sheet title="确认发送到云端？" onClose={close}
      actions={<Button primary disabled={busy||modal.extra.text!==draft} onPress={()=>send(modal.op,{...modal.extra,cloudConfirmed:true})}>确认发送</Button>}>
      <View style={s.tinted}><Text style={s.accent}>{modal.info.provider} · {modal.info.level}</Text><Text style={s.subtitle}>{modal.info.model}</Text></View>
      <Text style={s.text}>{modal.fresh?'本次将新建对话，不传递原对话历史。':'将发送必要的对话历史。'}电脑会把本次消息和必要的项目资料发给所选服务商，可能按用量计费。</Text>
      <Text style={s.soft}>{modal.extra.text}</Text>
    </Sheet>}
    {modal?.type==='stop'&&<Sheet title="停止当前任务？" onClose={close} actions={<Button primary onPress={()=>send('turn.interrupt')}>确认停止</Button>}>
      <Text style={s.text}>已写入的文件会保留，请在电脑上核对执行进度。</Text>
    </Sheet>}
    {modal?.type==='approval'&&q&&<Sheet title={q.before==null?'新建文件':'修改文件'} onClose={close}
      actions={<View style={s.row}>{[false,true].map(yes=><Button key={String(yes)} primary={yes} fill disabled={busy}
        onPress={()=>send('approval.respond',{call:q.call,token:q.token,yes})}>{yes?'允许一次':'拒绝'}</Button>)}</View>}>
      <Text selectable style={s.subtitle}>{q.file}</Text>
      {q.before!=null&&<View style={s.tinted}><Text style={s.accent}>原文</Text><Text selectable style={s.preview}>{q.before}</Text></View>}
      <View style={s.card}><Text style={s.soft}>写入内容</Text><Text selectable style={s.preview}>{q.after}</Text></View>
    </Sheet>}
    {(modal?.type==='loading'||modal?.type==='file')&&<Sheet title={modal.file.name} onClose={close}>
      {modal.type==='loading'?<ActivityIndicator color={c.red}/>:<><Text style={s.small}>电脑核验的文本摘录 · 最多 12,000 字</Text><Text selectable style={s.preview}>{modal.text}</Text></>}
    </Sheet>}
  </KeyboardAvoidingView>
}

function Phone(){
  const {s}=useContext(Theme)
  const current=useRef(null)
  const [view,setView]=useState({state:'home'})
  function clear(problem=''){
    const old=current.current
    current.current=null
    if(old){
      old.online=false
      old.drafts.clear()
      old.route=null
      old.link?.close()
    }
    setView({state:'home',error:problem})
  }
  useEffect(()=>()=>{const old=current.current;current.current=null;old?.link?.close()},[])
  function leave(){
    const target=current.current
    Alert.alert('断开手机接力？','手机上的临时会话和草稿将清除。若电脑离线，请在电脑上核对任务是否已停止。',[
      {text:'取消',style:'cancel'},{text:'断开',style:'destructive',onPress:()=>{if(target===current.current)clear()}}
    ])
  }
  function open(raw){
    if(current.current)return
    const session={drafts:new Map(),route:{page:0,listPage:0},online:false}
    current.current=session
    setView({state:'connecting'})
    try{
      session.link=connect(raw,{
        onState(state,detail){
          if(current.current!==session)return
          if(state==='closed')return clear('连接已结束。请在电脑上生成新的配对码。')
          if(state==='online')return
          if(session.inFlight){session.unknown=true;session.inFlight=false}
          session.online=false
          setView({state,detail:state==='verify'&&/^\d{6}$/.test(String(detail))?String(detail):''})
        },
        onPaired(){
          if(current.current!==session||session.online)return
          session.online=true
          setView({state:'online',session})
        }
      })
    }catch{clear('无法使用此配对码，请确认它由电脑端刚刚生成。')}
  }
  return <SafeAreaView style={s.base}>
    <StatusBar style="auto"/>
    {view.state==='home'?<Pair onScan={open} error={view.error}/>:view.state==='online'?
      <Workspace session={view.session} exit={leave}/>:<Pending state={view.state} detail={view.detail} exit={leave}/>}
  </SafeAreaView>
}

export default function App(){
  const theme=themes[useColorScheme()]||themes.light
  return <SafeAreaProvider><Theme.Provider value={theme}><Phone/></Theme.Provider></SafeAreaProvider>
}
