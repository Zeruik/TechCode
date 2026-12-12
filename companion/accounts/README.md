# TechCode 账号服务与离线管理台

此 Worker 和手机接力分开部署。未配置时，只显示准备中，资料和管理路径统一拒绝访问。不要把后台挂在静态官网，也不要在公开站点部署 offline.html、资料导出文件或本地密钥。

## 部署前

1. 仓库根目录、companion、companion/accounts 分别执行 npm ci。回根目录执行 node companion/accounts/build.mjs 和 node --test companion/accounts/service.test.mjs tests/companion.test.mjs。
2. 在独立管理员设备的受保护目录运行 node companion/accounts/owner.mjs <绝对路径.techcode-owner>。管理员本人安全保管本机密钥和独立备份。仅将 OWNER_PUBLIC 交给服务；丢失密钥无法恢复历史密文。没有轮换迁移流程前不要替换公钥。
3. 在账号服务的域名建立两个独立 Cloudflare Access 应用，分别保护 /me 和 /admin 及全部下级路径，设置不同的 audience。用户仅开放测试邮箱。管理应用仅允许所有者的验证邮箱，限定 One-time PIN，强制重新验证，关闭其他 IdP 及绕过策略。必须用真实 OTP 会话核对 get-identity 的 idp.id 与 user_uuid。身份字段不匹配即拒绝，不要删除校验。验证应用会话、全局会话、登出后重新访问、旧浏览器重放及管理员换绑。
4. 在部署设置里安全配置 ACCESS_ISSUER（团队 https 地址，不带末尾斜杠）、ORIGIN（账号服务完整 https 源）、USER_AUD、ADMIN_AUD、OTP_IDP_ID、OWNER_EMAIL、OWNER_PUBLIC 和高熵 INDEX_SECRET（至少 32 随机字节，长期保管）。不要把值写进配置或提交到仓库。重新部署前确认保留绑定。从 companion/accounts 目录运行 cf deploy --dry-run，核对目标 techcode-accounts 和 Directory，再部署。
5. 用测试账号验证同意、保存、更新、隔离、导出、删除。管理员在 /admin 下载加密 JSON，在离线设备上用可信构建生成的 build/accounts/offline.html 选择 JSON 和本地密钥。密钥不得选择在任何网站。导出副本需单独管控及删除。资料只在受保护页面展示；登录不允许访问用户电脑。

## 开放限制

- 上线前确认隐私说明、备份保留期、导出副本删除规则、访问日志脱敏、身份策略及邮件会话实测，使用专用 HTTPS 地址。关闭未受保护的备用入口。
- 这是资料登记与查看功能，不包含线上操作用户电脑、自动关联手机、公开注册或管理模型密钥。
- 账号服务在请求处理期间接触提交明文，资料库只持久化密文、行号和带密钥的索引。邮箱服务和连接服务会处理验证和网络元数据。离线查看限制为 32 MiB 导出文件，开启大规模注册前需分卷。
- 官方说明 https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/ 和 https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/one-time-pin/ 。
