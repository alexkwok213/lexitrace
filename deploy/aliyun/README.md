# LexiTrace 阿里云主站与 Vercel 网页提取

主站使用现有的 Supabase Auth、Postgres 和 Storage。无需复制数据库或执行新的 SQL。登录用户的写入沿用用户令牌与行级权限，访客留在各自浏览器。不同域名可能需要分别登录。切换前请确认旧站未同步的编辑已经保存，尤其是游客在其他域名下的文档。

## 准备海外服务

1. 在已关联的 Vercel 项目中核对生产环境的 Supabase 项目地址与本地一致。选择该项目独立的生产 `.vercel.app` 地址。域名切换后仍需可用，不能填国内主站地址。
2. 用 `openssl rand -hex 32` 生成一份随机值，在凭证管理器中保存，作为 Vercel 的服务端敏感环境变量 `LEXITRACE_RELAY_SECRET`。已有值就复用。请勿加 NEXT_PUBLIC 前缀。Vercel 不配置 LEXITRACE_HOSTED 或 LEXITRACE_RELAY_ORIGIN。
3. 在项目根目录核对 `.vercel/project.json` 后发布当前代码。只构建云端版本，勿上传本地数据、凭证文件和本地构建产物。未签名请求 POST /api/relay/import-url 应返回 401。若部署保护要求登录，请先准备支持服务间访问的独立地址。此接口只做提取，不写入文库。

## 建立候选站

本机要求 Node.js 22 或以上、已验证主机指纹的 SSH 和已有的 `.env.local`。服务器需已安装 Docker Compose v2、Nginx、ss 和 sha256sum，且 3178 端口空闲。

在项目根目录执行以下命令。签名密钥只从隐藏输入读取。

```bash
export LEXITRACE_SSH='用户名@已验证的服务器地址'
export LEXITRACE_RELAY_ORIGIN='https://项目生产别名.vercel.app'
read -rs LEXITRACE_RELAY_SECRET
export LEXITRACE_RELAY_SECRET
bash deploy/aliyun/stage.sh
unset LEXITRACE_RELAY_SECRET
```

脚本向 /opt/lexitrace/releases 下新建独立目录，只传送白名单内的项目文件和必要运行参数。它仅绑定 127.0.0.1:3178，自动检查访客隔离、登录服务连通性、海外提取和内网地址拦截。它不会改动已有站点、证书、Nginx、DNS 或数据库。检查失败会停止本次候选容器，保留诊断目录。runtime.env 保持 0600 权限，禁止公开、提交或打包。

手工部署归档时，在解压目录单独准备 runtime.env。仅填 compose.yaml 要求的两个 Supabase 公开参数、主站地址、独立海外地址和签名密钥。执行以下命令。

```bash
docker compose --env-file runtime.env -f deploy/aliyun/compose.yaml up -d --build --wait
docker compose --env-file runtime.env -f deploy/aliyun/compose.yaml exec -T web node --input-type=module < deploy/aliyun/verify.mjs
```

## 验证与切换

- 在 Supabase Auth 中核对主站和保留站点的登录回调白名单。先在两个站点用同一个测试账号验证导入、改名、划线及进度同步，再用第二个账号验证隔离。同步按钮会先尝试保存未提交内容。重新进入文库或返回标签页时会复查云端，间隔至少 15 秒。首次载入仍读取账号数据包。
- 在大陆节点对外服务前核对备案、接入及 HTTPS 证书。只为 read.bigfamily-ai.cn 增加单独的 Nginx 站点，检查同名配置与证书实际路径。先执行 nginx -t，再重载。通过 curl --resolve 验证 HTTPS、/api/health、/app、流式请求与原站登录，确认正常后才替换该子域的 DNS 记录。先保存旧记录类型、值与 TTL，勿影响根域、邮件及其他子域名。
- 回退时先恢复原 DNS 记录，保留原 Vercel 站点及同一 Supabase 项目。确认流量回切后，在候选目录执行 docker compose --env-file runtime.env -f deploy/aliyun/compose.yaml down。无需回滚数据库。
