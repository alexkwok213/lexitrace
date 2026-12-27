# LexiTrace 标准构建、发布与回滚手册（脱敏版）

> ⚠️ **安全说明**：本文件随 Git 同步，**不含任何服务器 IP、凭据、密钥或环境变量值**。
> 执行实际部署前，必须直接用 `read_file` 读取本地台账 **`.vercel/ecs/status.md`**（该文件被 `.gitignore` 保护，`rg` 默认搜不到），获取当前 ECS 主机、历史版本路径与线上域名状态。

## 1. 本地门禁验证（每次发布前必跑）
```bash
cd lexitrace
node --import ./tests/ts-resolve.mjs --test tests/*.test.ts
npx tsc --noEmit
LEXITRACE_STANDALONE=1 npm run build
```
**通过标准**：
1. 单元测试 `fail 0`；
2. TypeScript 零报错；
3. `next build` 退出码为 `0`，且 `.next/standalone/server.js` 生成成功；核对 `/app` First Load JS 无异常暴涨。

## 2. 版本号与 Git 提交
1. 同步递增 `package.json`、`package-lock.json` 与 `src/lib/changelog.ts` 中的 `APP_VERSION` 与更新日志；
2. **先向用户展示 diff 摘要与发布命令，获得确认后再 `git push` 与部署**；
3. 推送至 `origin/main` 并记录短 commit hash。

## 3. 阿里云 ECS 国内主站部署（`systemd` + Next.js Standalone）
> ⚠️ 生产运行在 `systemd` 管理的 `lexitrace.service`（独立 Node 24 监听 `127.0.0.1:3178`），**不要**运行 Docker 或 `deploy/aliyun/stage.sh`（后者仅用于冷启动，会与现网冲突）。
> ⚠️ **绝对不要修改或覆盖** ECS 上的 `/opt/lexitrace/runtime.env`、`/opt/lexitrace/hkoup.env`、Nginx 配置或数据库。

### 打包与上线步骤（变量 `<ECS_HOST>` 从 `.vercel/ecs/status.md` 读取）
```bash
RELEASE_TAG="lexitrace-YYYYMMDD-vXXXX"

# 1. macOS 跨平台打包：禁用 AppleDouble 元数据，排除 macOS node_modules 与 .env*
COPYFILE_DISABLE=1 tar -czf "/tmp/${RELEASE_TAG}.tar.gz" \
  --exclude=".next/standalone/node_modules" --exclude="**/.env*" \
  --exclude="**/.DS_Store" --exclude="**/._*" \
  .next/standalone .next/static public/pdf.worker.min.mjs \
  dictionaries/ecdict-core.json.gz dictionaries/LICENSE-ECDICT.txt

# 2. 上传发布包与验收脚本
scp "/tmp/${RELEASE_TAG}.tar.gz" "root@<ECS_HOST>:/tmp/${RELEASE_TAG}.tar.gz"
scp deploy/aliyun/verify.mjs "root@<ECS_HOST>:/tmp/verify-${RELEASE_TAG}.mjs"
rm -f "/tmp/${RELEASE_TAG}.tar.gz"

# 3. 远端解压、复用上版 Linux node_modules（若 package.json 依赖有变更则需在远端重装）、原子切软链并重启
ssh "root@<ECS_HOST>" "
  set -euo pipefail
  PREV=\$(readlink -f /opt/lexitrace/current)
  REL=/opt/lexitrace/releases/${RELEASE_TAG}
  rm -rf \"\$REL\" && mkdir -p \"\$REL\"
  tar -xzf \"/tmp/${RELEASE_TAG}.tar.gz\" -C \"\$REL\" 2>/dev/null || tar -xzf \"/tmp/${RELEASE_TAG}.tar.gz\" -C \"\$REL\"
  cp -a \"\$PREV/node_modules\" \"\$REL/.next/standalone/node_modules\"
  mkdir -p \"\$REL/.next/standalone/.next\" \"\$REL/.next/standalone/public\" \"\$REL/.next/standalone/dictionaries\"
  cp -a \"\$REL/.next/static\" \"\$REL/.next/standalone/.next/static\"
  cp -a \"\$REL/public/pdf.worker.min.mjs\" \"\$REL/.next/standalone/public/\"
  cp -a \"\$REL/dictionaries/.\" \"\$REL/.next/standalone/dictionaries/\"
  chgrp -R lexitrace \"\$REL\" && chmod -R g+rX,o-rwx \"\$REL\"
  ln -sfn \"\$REL/.next/standalone\" /opt/lexitrace/current
  systemctl restart lexitrace
  rm -f \"/tmp/${RELEASE_TAG}.tar.gz\"
  sleep 2
  systemctl is-active lexitrace
  readlink -f /opt/lexitrace/current
  curl -fsS http://127.0.0.1:3178/api/health && echo
  set -a; source /opt/lexitrace/runtime.env; set +a
  BASE_URL=http://127.0.0.1:3178 /opt/lexitrace/bin/node \"/tmp/verify-${RELEASE_TAG}.mjs\"
  rm -f \"/tmp/verify-${RELEASE_TAG}.mjs\"
"
```

## 4. Vercel 海外站部署（海外访问 + 海外抓取中转）
```bash
cd lexitrace
npx vercel deploy --prod --yes
```
> 注：凡修改了网页抓取/解析代码（如 `src/lib/html-import.ts`、`src/lib/publish-date.ts`），**必须同步发布 Vercel 海外站**，因为国内主站抓取海外网址会转发至海外站的 `/api/relay/import-url`。

## 5. 双站线上验收与台账更新
1. 国内主站：`GET /api/health` 返回目标 `version` 且 `relay: true`；`GET /app` 返回 `HTTP 200`；`verify.mjs` 全绿。
2. 海外站：`GET /api/health` 返回目标 `version` 且 `relay: false`；`GET /app` 返回 `HTTP 200`。
3. 追加一条简洁记录到 `.vercel/ecs/status.md` 与 `docs/ai-memory/HANDOFF_LOG.md`。

## 6. 秒级回滚（ECS）
永远保留上一个 release 目录，出现异常时切回软链并重启即可：
```bash
ssh "root@<ECS_HOST>" "
  ln -sfn /opt/lexitrace/releases/<PREV_RELEASE_TAG>/.next/standalone /opt/lexitrace/current
  systemctl restart lexitrace
  curl -fsS http://127.0.0.1:3178/api/health
"
```
