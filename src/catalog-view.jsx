import {ExternalLink} from 'lucide-react'
import {call} from './widgets.jsx'
import {catalogDate,officialDocs,officialModel} from './official-models.mjs'
import {efforts,effortLabels,visionFor} from './providers.mjs'
import {tr} from './i18n.mjs'

export function catalogLabel(section){
  return ({recent:tr('已选与常用'),stable:tr('正式型号'),unknown:tr('能力待核对'),preview:tr('预览型号'),
    alias:tr('兼容旧名'),restricted:tr('即将下线'),retired:tr('已下线')})[section]||''
}
export function OfficialReference({id,model,info,meta}){
  if(!Object.hasOwn(officialDocs,id))return null
  const item=officialModel(id,model)
  const stages=item?.stage==='alias'?[catalogLabel('alias')+' → '+item.to]:[catalogLabel(item?.stage||'unknown')]
  const levels=efforts(id,model,meta).filter(v=>v!=='auto')
  const describe=[...stages]
  if(item?.size||meta?.context){
    describe.push((meta?.context||item?.size).toLocaleString()+' Token')
  }
  if(item?.tools)describe.push(tr('工具调用'))
  if((item?.vision!==undefined||meta?.vision!==undefined)&&visionFor(id,model,meta))describe.push(tr('图片输入'))
  if((item?.levels||meta?.levels)&&levels.length)describe.push(tr('思考')+' '+levels.map(l=>tr(effortLabels[l]||l)).join(' / '))
  return <div className="directReference">
    <div>
      <span className={['restricted','retired'].includes(item?.stage)?'warm':''}>{describe.join(' · ')}</span>
      <button type="button" className="link" title={officialDocs[id]} onClick={()=>call('console',{id,docs:true})}>
        {tr('官方说明')} · {catalogDate}<ExternalLink size={12}/>
      </button>
    </div>
    <small>{info?.time?(info.error?tr('上次成功更新'):tr('账户目录')):tr('内置参考')} · {tr('可用性以账号和地区为准')}</small>
  </div>
}
