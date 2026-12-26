# 定时天气

## 在手机里试一次

1. 把电脑和 Android 都更新到 3.2.0，允许手机向该对话发消息，并在电脑上选择可用的模型。手机打开「对话」，输入「每天早上 8 点，在本对话发当天上海天气」。
2. 点「核对计划」。确认城市、电脑时区、执行频率、授权范围和数据来源，点「确认创建」。如果对话只读，请先在电脑允许任务。创建成功后，右上角时钟里会出现一条计划。
3. 点「立即运行一次」检验结果。查看数据时间，区分当前天气和全天预报。计划的下次执行时间保持不变。点「暂停」后编辑，不会自动恢复。准备好后再点「继续执行」。
4. 安卓允许系统通知并开启后台接力后，到点可从通知回到该对话。电脑要保持唤醒、联网并运行 TechCode。连接到期请重新配对，任务仍可在电脑查看。

![在本对话里管理上海天气计划](releases/3.2.0/plan.png)

[在授权范围内使用手机](phone-queue.md) · [实际验证过哪些通知](construction-3.x.md)

## 电脑端和旧版本

在电脑上的目标对话选择允许修改，发送「每天 07:30 把上海当天的天气发到本对话」。将示例中的城市和时间改为你的选择。先核对确认卡上的目的对话、模型、思考档位、时区、城市和数据来源，点「允许一次」才会创建计划。只读模式请改用电脑上的「定时任务」入口。

两端更新到 3.1.4，在配对手机的「工作」对话发送「每天早上8点查上海天气」，点「核对计划」，检查电脑时区、费用、数据源和权限，再点「确认创建」。确认前不会保存。结果自动写回同一对话，无需操作浏览器。计划仅在电脑运行。使用本地模型时，手机离线也能执行。授权云模型按用量计费，配对授权失效后停用。

On Android and desktop 3.1.4, review and confirm a recurring weather report from Work mode on the initiating phone. Keep the computer awake. Reports return to the same chat without browser prompts. Cloud models use the approved account and require a valid pairing.

也可以在「定时任务」中从「每日天气」模板创建，或点「新建任务」后将内容写成「查询杭州今天的天气」。选择要写回的对话，检查表单中显示的城市，再保存。若没有显示 Open-Meteo 提示，先精简为一个城市、一项当天预报。旧版普通天气计划不会自动获得联网权限，需要编辑并确认。

- 「立即运行」只启动一次。暂停中的计划仍然保持暂停，编辑后也必须点「恢复」才会按时运行。
- 展开「任务说明与记录」查看编号、运行结果和失败原因。点击运行记录可返回原对话。删除计划会保留历史对话。
- 时间按电脑所在地计算，天气按目标城市的当地日期计算。桌面程序缩小到托盘后仍能执行。完全退出、休眠错过执行时间、上轮未结束或对话忙时跳过，不自动补发。电脑时区改变后，重新编辑并确认。
- 需要电脑网络和所选模型可用。断网、数据过期或无法唯一确定城市时会显示失败原因。恢复后可点击「立即运行」重试。手机可在授权范围内读取目标对话里的结果，从手机该对话的「定时任务」调整时间、暂停或继续。删除和修改任务正文请在电脑操作。

天气计划只给所选模型提供本次简短任务。地名和对应坐标用于向 [Open-Meteo](https://open-meteo.com/en/docs) 查询。结果区分当前的模型气温和当天的预报范围，实际天气可能不同。该接口仅限非商业使用，地名数据来自 [GeoNames](https://www.geonames.org/)。

## 手机上只查一次

两端都升级到 3.0.1 或更新版本后，在纯对话直接问「今天上海多少度」。3.1 还可以先问「明天会下雨吗」，再紧接着补充城市。系统只查这一次，不会建立计划。连接旧版电脑时，如果仍有「联网」入口，按提示确认本条查询。

电脑向 Open-Meteo 发送城市和匹配坐标，核对预报区域、当地时间、日期和单位后直接显示天气数据。若同时询问新闻，会另查 Bing，部分来源失败时会标明缺失项。检索不会附加历史、文件或长期笔记。普通网页资料可能交给所选模型整理。

写「不要联网」可以跳过本次查询。查看[按需联网说明](phone-queue.md)了解默认设置及查询范围。

「当前」和「全天预报」是两个时间范围。数据不一致时会保留原值并提醒复核。旧版本和不同城市请分别核对来源与日期。

## One-time phone lookup

Select 联网 in a paired chat, enter a city weather question and confirm the lookup. This creates no schedule. Desktop 3.0 checks the location, dates and units and displays the supplied values directly, without a generation request. A combined query can retrieve today's headlines separately from Bing and indicates missing data. Other searches may still send the query and evidence to the selected model. The current reading and daily forecast have different time ranges. Conflicting values stay visible with a warning. Neither the public lookup nor the warning authorizes extra tools.
