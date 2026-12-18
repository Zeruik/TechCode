// PublicLookup can only answer yes/no. Don't turn a name, order number or
// local event into a public query merely because 'today' and 'price' occur.
// Match every word. A new subject outside this vocabulary requires the user
// to actually ask for a search; the model cannot add it to the vocabulary.
const subjects=[
  '人工智能 智能手机 手机 显卡 处理器 系统更新 软件更新 电影 新片 新电影 院线 电影节 天文 航天 火箭 卫星 探测器 空间站',
  '苹果 小米 华为 英伟达 微软 谷歌 高通 联想 三星 比亚迪 大疆 任天堂 特斯拉 腾讯 阿里巴巴 百度 台积电 英特尔',
  '黄金 白银 原油 油价 金价 美股 港股 人民币 欧元 英镑 日元 美元 港币 比特币',
  '奥运会 奥运 冬奥会 亚运会 世界杯 欧洲杯 中超 英超 意甲 西甲 法甲 德甲 欧冠 澳网 温网 法网 美网 诺贝尔奖 奥斯卡',
  '上海迪士尼 北京环球影城 总理 总统 首相 国家主席',
  'iphone ipad macbook macos android windows ubuntu python nodejs linux openai gpt qwen deepseek ollama gemini claude chatgpt techcode codex',
  'gopro spacex starship tesla nasa fifa nba uefa premier wimbledon apple amd nvidia microsoft intel google steam',
  'president minister olympics tournament oscars'
].join(' ')
const times='今天 现在 当前 近日 目前 昨日 明日 今年 本月 这周 本周 昨天 昨晚 明天 此次 本届 最新 刚刚 近期 最近 下一次 下一届 下届 什么时候 何时 还能 出了没 了吗 实时 现任 '+
  'today tonight tomorrow yesterday latest current still upcoming when recently'
const issues=[
  '发布 发布会 发布日 发布日期 版本 稳定版本 稳定版 新版 更改 更新 新功能 升级 上线 亮相 上市 消息 进展 新闻 动态 赛事 比赛 赛程 时间表 冠军 比分 联赛 决赛 结果',
  '奖项 获奖 得主 上映 排片 片单 票价 开幕 闭幕 举行 举办 展会 发射 票房 关闭 关门 开门 营业 通车 政策 官方 排行榜',
  '价格 多少钱 报价 要价 发售 售价 开市 休市 开盘 收盘 行情 涨价 降价 调价 股价 汇率 机型 型号 新机 推出 支持 新模型 模型',
  'price prices release score news version winner launch update updates released win won launching happened'
].join(' ')
const others=[
  '是 请问 请 帮忙 查 查查 查询 看一看 看一下 看看 看下 查一下 告诉 说说 一下 下一任 下一代 这次 上次 上一届 已经 正式',
  '有 还有 什么 哪个 哪些 哪 位 款 谁 怎么样 怎么 多少 多长 多久 几点 哪里 在 的 了 呢 啊 吗 呀 吧 嘛 好看 好看的',
  '出 出来 有哪些 新 大 低 高 稳定 首次 首发 首席 日期 信息 变化 又 变 预告 一桶 一克 几号 几月 第几 兑换 兑',
  '中国 美国 英国 加拿大 法国 德国 意大利 韩国 日本 澳大利亚 欧洲 全球 世界 国际 中国大陆 国内 海外',
  'what who how where is was are will be does the of and in about on for at new a last next official stable most recent available supported',
  'us uk prime code pro max ultra mini air plus flash world cup league'
].join(' ')

const dictionary=new Map()
for(const [words,flag] of [[others,0],[subjects,1],[times,2],[issues,4]]){
  for(const word of words.split(' '))dictionary.set(word,flag)
}
const maxWordLength=Math.max(...Array.from(dictionary.keys(),word=>word.length))
// Economy comparisons and questions about a public office may have no
// explicit time word. Require one for general knowledge and product names.
const inherentlyCurrent=/现任|汇率|多少钱|开市|收盘|开盘|股价|金价|油价|涨价|赛程|下届|新机|发售|票价|总统是谁|首相是谁|总理是谁/u
const targets=/处理器|显卡|手机|火箭|航天|卫星|总统|首相|总理|国家主席|电影|美股|港股|油价|金价|奥运|世界杯|\b(?:president|olympics|minister|tournament)\b/iu
// Bounded by the caller (58 characters). Match the longest term at each
// character, accepting Latin names only as whole words, never fragments.
export function publicTopic(q){
  // Fixed public venues and game results, not flight numbers or arbitrary
  // personal names. Personal travel details never enter these templates.
  if(/^(?:今天|今日|现在|目前|明天)的?(?:(?:上海)?(?:浦东|虹桥)|(?:北京)?(?:大兴|首都)|(?:广州)?白云|(?:深圳)?宝安|(?:杭州)?萧山)(?:国际)?机场的?航班(?:有|有没有|是否有|出现)?(?:大面积)?(?:延误|取消)(?:吗|情况|了没)?$/u.test(q)||
     /^(?:梅西|C罗|姆巴佩|哈兰德|莱万)(?:昨天|昨晚|今天|刚才|上场比赛|这场比赛)(?:进了几个球|进球了吗|进了多少球|有进球吗)$/u.test(q))return true
  const s=q.toLowerCase()
  let flags=0
  for(let at=0;at<s.length;){
    if(s[at]===' '){at++;continue}
    const latin=/^[a-z]+/u.exec(s.slice(at))
    let word=latin?.[0]
    if(!word){
      for(let size=Math.min(maxWordLength,s.length-at);size>0;size--){
        const candidate=s.slice(at,at+size)
        if(dictionary.has(candidate)){word=candidate;break}
      }
    }
    if(!word||!dictionary.has(word))return false
    flags|=dictionary.get(word)
    at+=word.length
  }
  const current=(flags&2)||inherentlyCurrent.test(s)
  return Boolean((flags&1)&&current&&((flags&4)||targets.test(s)))
}
