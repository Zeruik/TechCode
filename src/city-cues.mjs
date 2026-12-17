// This local vocabulary is for deciding whether a short fragment resembles
// a public city, not coordinates or location discovery. Unknown words never
// become geocoder input on their own. The service still has to resolve one
// unambiguous place and validate its observation time.
const names=new Set((
  '北京 天津 上海 重庆 香港 澳门 台北 新北 台中 台南 高雄 基隆 桃园 新竹 嘉义 花莲 台东 宜兰 '+
  '石家庄 唐山 秦皇岛 邯郸 邢台 保定 张家口 承德 沧州 廊坊 衡水 雄安 '+
  '太原 大同 阳泉 长治 晋城 朔州 晋中 运城 忻州 临汾 吕梁 '+
  '呼和浩特 包头 乌海 赤峰 通辽 鄂尔多斯 呼伦贝尔 巴彦淖尔 乌兰察布 兴安 锡林浩特 阿拉善 '+
  '沈阳 大连 鞍山 抚顺 本溪 丹东 锦州 营口 阜新 辽阳 盘锦 铁岭 朝阳 葫芦岛 '+
  '长春 吉林 四平 辽源 通化 白山 松原 白城 延吉 延边 '+
  '哈尔滨 齐齐哈尔 鸡西 鹤岗 双鸭山 大庆 伊春 佳木斯 七台河 牡丹江 黑河 绥化 漠河 '+
  '南京 无锡 徐州 常州 苏州 南通 连云港 淮安 盐城 扬州 镇江 泰州 宿迁 昆山 常熟 江阴 太仓 '+
  '杭州 宁波 温州 嘉兴 湖州 绍兴 金华 衢州 舟山 台州 丽水 义乌 诸暨 海宁 乐清 慈溪 '+
  '合肥 芜湖 蚌埠 淮南 马鞍山 淮北 铜陵 安庆 黄山 滁州 阜阳 宿州 六安 亳州 池州 宣城 '+
  '福州 厦门 莆田 三明 泉州 漳州 南平 龙岩 宁德 晋江 '+
  '南昌 景德镇 萍乡 九江 新余 鹰潭 赣州 吉安 宜春 抚州 上饶 '+
  '济南 青岛 淄博 枣庄 东营 烟台 潍坊 济宁 泰安 威海 日照 临沂 德州 聊城 滨州 菏泽 '+
  '郑州 开封 洛阳 平顶山 安阳 鹤壁 新乡 焦作 濮阳 许昌 漯河 三门峡 南阳 商丘 信阳 周口 驻马店 济源 '+
  '武汉 黄石 十堰 宜昌 襄阳 鄂州 荆门 孝感 荆州 黄冈 咸宁 随州 恩施 仙桃 潜江 天门 '+
  '长沙 株洲 湘潭 衡阳 邵阳 岳阳 常德 张家界 益阳 郴州 永州 怀化 娄底 吉首 '+
  '广州 韶关 深圳 珠海 汕头 佛山 江门 湛江 茂名 肇庆 惠州 梅州 汕尾 河源 阳江 清远 东莞 中山 潮州 揭阳 云浮 '+
  '南宁 柳州 桂林 梧州 北海 防城港 钦州 贵港 玉林 百色 贺州 河池 来宾 崇左 '+
  '海口 三亚 三沙 儋州 琼海 文昌 万宁 东方 五指山 '+
  '成都 自贡 攀枝花 泸州 德阳 绵阳 广元 遂宁 内江 乐山 南充 眉山 宜宾 广安 达州 雅安 巴中 资阳 康定 西昌 马尔康 '+
  '贵阳 六盘水 遵义 安顺 毕节 铜仁 凯里 都匀 兴义 '+
  '昆明 曲靖 玉溪 保山 昭通 丽江 普洱 临沧 楚雄 红河 文山 西双版纳 景洪 大理 芒市 香格里拉 '+
  '拉萨 日喀则 昌都 林芝 山南 那曲 阿里 '+
  '西安 铜川 宝鸡 咸阳 渭南 延安 汉中 榆林 安康 商洛 '+
  '兰州 嘉峪关 金昌 白银 天水 武威 张掖 平凉 酒泉 庆阳 定西 陇南 临夏 合作 敦煌 '+
  '西宁 海东 格尔木 玉树 德令哈 银川 石嘴山 吴忠 固原 中卫 '+
  '乌鲁木齐 克拉玛依 吐鲁番 哈密 阿克苏 喀什 和田 昌吉 库尔勒 伊宁 博乐 阿勒泰 塔城 石河子 '+
  '东京 大阪 京都 奈良 福冈 札幌 横滨 名古屋 神户 首尔 釜山 仁川 平壤 新加坡 吉隆坡 曼谷 清迈 雅加达 马尼拉 河内 胡志明市 孟买 新德里 迪拜 多哈 '+
  '纽约 洛杉矶 旧金山 西雅图 波士顿 圣迭戈 圣何塞 华盛顿 芝加哥 奥斯汀 迈阿密 拉斯维加斯 费城 休斯顿 丹佛 温哥华 多伦多 渥太华 蒙特利尔 '+
  '伦敦 曼彻斯特 爱丁堡 都柏林 巴黎 里昂 柏林 慕尼黑 法兰克福 布鲁塞尔 阿姆斯特丹 维也纳 马德里 巴塞罗那 苏黎世 日内瓦 罗马 米兰 里斯本 雅典 赫尔辛基 哥本哈根 斯德哥尔摩 奥斯陆 莫斯科 '+
  '悉尼 墨尔本 珀斯 堪培拉 布里斯班 奥克兰 惠灵顿 开罗 开普敦 内罗毕 圣保罗 利马 布宜诺斯艾利斯'
).split(' '))
const english=new Set((
  'shanghai|beijing|chengdu|guangzhou|shenzhen|wuhan|nanjing|suzhou|hangzhou|harbin|changsha|tianjin|chongqing|xiamen|qingdao|'+
  'taipei|hong kong|macau|macao|seoul|tokyo|kyoto|osaka|singapore|bangkok|kuala lumpur|delhi|new delhi|mumbai|dubai|'+
  'paris|london|dublin|berlin|frankfurt|munich|madrid|barcelona|amsterdam|brussels|rome|milan|vienna|lisbon|stockholm|oslo|moscow|zurich|'+
  'new york|new york city|boston|san francisco|los angeles|chicago|miami|san diego|washington|seattle|denver|austin|portland|houston|'+
  'ottawa|toronto|vancouver|montreal|sydney|melbourne|auckland|brisbane|perth|cairo|nairobi|cape town|mexico city'
).split('|'))
export function knownCity(value){
  if(typeof value!=='string'||value.length>36)return
  const q=value.toLowerCase().trim()
  if(english.has(q)||names.has(q))return value.trim()
  const short=q.replace(/市$/u,'')
  if(names.has(short))return short
}
