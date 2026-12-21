# QA Client：隔离域内的 Web 验证

默认模式为只读。下方 `launch.sh` 和 `probe.cjs` 原样运行只允许同源 GET；另见[受控写验](#同域受控-web-写验)。两种模式使用同一固定镜像和隔离条件，不提供常开写开关。

本声明只适用于 **RINTO-24 `rinto-24-dual`** 的临时 Web Client，不是 [Sandbox](../README.md) 的常驻组件，也不授权开验。独立 QA 获得该域独占窗口后，在同一台 Linux amd64 Sandbox 宿主使用本页；不要在个人机器、原实例或检索域运行。域内 `http://127.0.0.1:5414/documents` 不是宿主的回环地址。

## 唯一镜像及输入

- 直接使用 `gitea.kenton.wang/rinto/sandbox-node-24-10@sha256:f2a377c653b943b5e15668d35ae60479a6109a786b1baf70caea790c979a14a4`，本机 Linux/amd64 image ID `sha256:dcc283f4ee24517ac68390ec33cbefaa7e23d2eafb02136af11f683ea16f1b18`。这是 [Web 工具链的基底](../sandbox/Dockerfile)，不是 Web 服务镜像；直接调用 Node 24.10.0。禁用拉取，不用浮动标签、临时构建、发布资源或其他辅助容器。
- 镜像不含浏览器。沿用本域环境方核过的只读输入：`playwright-core` 1.62.1、Chromium Headless Shell 151.0.7922.34（1234）、所需动态库及三种字体。下方固定摘要覆盖目录内文件路径与内容、库清单及字体内容。缺失或不符即停，不能换镜像、临时安装、挂整个用户目录或把依赖写入镜像。
- 既有运行配对为前端 `068063febbcacd45fcae75a7d4ada522750b87ef`、后端 `d7f4c82d0f5a49b42b2f3f4a2bfdd2f422f96b63`。先对照环境交接和待验双仓 Head 的实际差异，分开记录运行版与声明版；不能仅凭新版 README 认定已部署。若需换版、网络身份变化或无法确认仍是同一现场，交回环境方，不自动重配。

## 只读启动

在工程外新建仅本人可读写的工作目录，将下面两段分别保存为 `launch.sh`、`probe.cjs`。先执行 `bash launch.sh check`（仅核宿主输入，不起容器）；确认无其他 Client、版本及窗口一致后执行 `bash launch.sh run`。命令无需令牌、配置文件或宿主服务端口。沿用环境方的非特权运行方式，**Chromium 内层 sandbox 未启用**；仅处理本域受控合成页面，不扩大系统权限。

```bash
set -euo pipefail
issue=01a28ef4-33eb-70d6-b8be-1f5af990ffaf
owner=a0e07e2e482ab995129b4d8e1286e4ae67562bd796563d64623f147ad9e59848
image=gitea.kenton.wang/rinto/sandbox-node-24-10@sha256:f2a377c653b943b5e15668d35ae60479a6109a786b1baf70caea790c979a14a4
id=sha256:dcc283f4ee24517ac68390ec33cbefaa7e23d2eafb02136af11f683ea16f1b18
test "$(docker image inspect -f '{{.Id}} {{.Os}}/{{.Architecture}}' "$image")" = "$id linux/amd64"
test "$(docker inspect -f '{{.Id}}' rinto-24-dual-ns)" = "$owner"
for part in ns web api db minio; do
  net="container:$owner"
  if [[ $part == ns ]]; then net=none; fi
  meta=$(docker inspect -f '{{index .Config.Labels "rinto.issue"}} {{index .Config.Labels "rinto.component"}} {{.State.Running}} {{.HostConfig.NetworkMode}} {{len .HostConfig.PortBindings}}' "rinto-24-dual-$part")
  test "$meta" = "$issue dual-$part true $net 0"
done
web=rinto-24-dual-web
pid=$(docker inspect -f '{{.State.Pid}}' "$web")
test "$(readlink "/proc/$pid/ns/net")" = 'net:[4026533861]'
test "$(awk 'NR>2 {print $1}' "/proc/$pid/net/dev")" = lo:
awk 'NR>1 {exit 1}' "/proc/$pid/net/route"
awk '$NF!="lo" {exit 1}' "/proc/$pid/net/ipv6_route"
dist=$(docker inspect -f '{{range .Mounts}}{{if and (eq .Destination "/qa/dist") (not .RW)}}{{.Source}}{{end}}{{end}}' "$web")
[[ $dist == */instances/"$issue"/qa-dual-author/pinned-dist ]]
root=${dist%/qa-dual-author/pinned-dist}
test "$(<"$root/qa-dual-author/state/namespace-id")" = "$owner"
pw=$(readlink -e "$root/frontend-068063fe/node_modules/playwright-core")
browser="$HOME/.cache/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-linux64"
tree_hash() (
  cd "$1" || exit 1
  test -z "$(find . -type l -print -quit)" || exit 1
  find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum | sha256sum | cut -c1-64
)
test "$(tree_hash "$pw")" = 56d9c79a81caabc7754771f96672d649425f27690565c25e832d95a15a830948
test "$(tree_hash "$browser")" = d85b20e3ed3723794da3bad9460bd9042f7c384c655b2cb98185bf8103df7a0c
extras=(/lib/x86_64-linux-gnu/{libsoftokn3.so,libnssckbi.so,libfreebl3.so,libfreeblpriv3.so,libfontconfig.so.1,libfreetype.so.6})
deps=$(ldd "$browser/chrome-headless-shell" "${extras[@]}")
[[ $deps != *'not found'* ]]
libs=$({ awk '$2=="=>" && $3~/^\/lib\/x86_64-linux-gnu\// && $1 !~ /^(libc|libpthread|libdl|libm|librt)\.so/{print $3}' <<<"$deps"; printf '%s\n' "${extras[@]}"; } | LC_ALL=C sort -u)
test "$(xargs -d '\n' sha256sum <<<"$libs" | sha256sum | cut -c1-64)" = dc8cce59759bfbfae00fe5e59d02f4f2b262b6905d84c547168a80da1a735ff5
fonts=("$HOME"/.local/share/fonts/NotoSansCJK-Regular.ttc /usr/share/fonts/truetype/{noto/NotoColorEmoji.ttf,dejavu/DejaVuSans.ttf})
test "$(sha256sum "${fonts[@]}" | cut -c1-64 | sha256sum | cut -c1-64)" = b9cbffa78d5955c825a6a5e53e60308b6a36b78e9edeeeefffb8e70af1de5d20
mounts=()
ro() {
  local src
  src=$(readlink -e "$1")
  test -r "$src"
  mounts+=(--mount "type=bind,src=$src,dst=/opt/$2,readonly")
}
ro "$pw" pw
ro "$browser" browser
while read -r f; do ro "$f" "runtime/${f##*/}"; done <<<"$libs"
for f in "${fonts[@]}"; do ro "$f" "fonts/${f##*/}"; done
printf 'checked %s %s\n' "$image" "$id"
if [[ ${1:-} == check ]]; then exit 0; fi
test "${1:-}" = run
test -r probe.cjs
prior=$(docker ps -aq --filter "label=rinto.issue=$issue" --filter label=rinto.component=dual-qa-readonly)
test -z "$prior"
docker run --pull=never --rm -i --network "container:$owner" \
  --label "rinto.issue=$issue" --label rinto.component=dual-qa-readonly \
  --user 10001:10001 --read-only --cap-drop ALL --security-opt no-new-privileges \
  --pids-limit=150 --memory=768m --cpus=1 --shm-size=96m --log-driver none \
  --tmpfs /tmp:rw,nosuid,nodev,noexec,size=96m,mode=1777 --env HOME=/tmp \
  "${mounts[@]}" "$image" /home/dev/.local/share/mise/installs/node/24.10.0/bin/node - < probe.cjs
```

```js
const { chromium } = require('/opt/pw')
const fs = require('node:fs'), assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const origin = 'http://127.0.0.1:5414'
let browser, blocked = 0, gets = 0, errors = 0
async function check() {
  assert.equal(fs.readlinkSync('/proc/self/ns/net'), 'net:[4026533861]')
  fs.writeFileSync('/tmp/fonts.conf', '<fontconfig><dir>/opt/fonts</dir><cachedir>/tmp/fonts-cache</cachedir></fontconfig>')
  browser = await chromium.launch({ executablePath: '/opt/browser/chrome-headless-shell',
    env: { HOME: '/tmp', PATH: '/usr/bin:/bin', LD_LIBRARY_PATH: '/opt/runtime',
      FONTCONFIG_FILE: '/tmp/fonts.conf', LANG: 'C.UTF-8' } })
  assert.equal(browser.version(), '151.0.7922.34')
  const page = await browser.newPage({ serviceWorkers: 'block', viewport: { width: 1440, height: 900 } })
  page.on('pageerror', () => errors++)
  await page.context().routeWebSocket('**/*', ws => ws.close())
  await page.context().route('**/*', route => {
    const req = route.request()
    if (req.method() !== 'GET' || new URL(req.url()).origin !== origin) {
      blocked++; return route.abort()
    }
    gets++; return route.continue()
  })
  const [js, cfg, nav] = await Promise.all([
    page.waitForResponse(r => r.url().startsWith(origin + '/assets/index-') && r.url().endsWith('.js')),
    page.waitForResponse(origin + '/config.json'),
    page.goto(origin + '/documents', { waitUntil: 'networkidle' })
  ])
  for (const r of [js, cfg, nav]) assert.equal(r.status(), 200)
  assert.match(cfg.headers()['cache-control'], /no-store/)
  const hash = createHash('sha256').update(await js.body()).digest('hex')
  assert.equal(hash, 'f83e70b1cf2e715e5d765f056c9823a584593c57902d3df2d9e6e128589e17d0')
  assert.equal(new URL(page.url()).origin, origin)
  // 独立 QA 在此加入已获准的只读页面步骤，保留同一 page 和网络守卫。
  assert.equal(blocked, 0); assert.equal(errors, 0)
  console.log('entry only', browser.version(), hash, { gets, blocked, errors })
}
check().catch(() => { console.log('STOP', { gets, blocked, errors }); process.exitCode = 1 })
  .finally(() => browser?.close())
```

## 只读窗口与证据

- `entry only` 只证明入口，不证明产品通过。对照本单 `ready` 交接逐篇从列表进入 `merge`、`discard`、`multi`，查看审阅区的乙稿、作者、稿 ID/v1、标题和 X（14 天），核提案已加载且未默认勾选。同一页面会话进入甲的「编辑正文」，不刷新或清缓存，核原题、X（7 天）以及 multi 的 Q（7 天）、Y（原值）。不改文字，退出后对照页面及同源 GET 回读：原头、绑定和乙稿不变，甲无持久稿，零 pending。异常即停，不重放。后续写验需另行协调，不在本只读示例中放开写请求。
- 只允许应用按原配置使用甲。不要读取配置正文、令牌、请求头、存储或乙的唯一凭据；不直连 API、数据库、MCP 或对象存储，不查看服务日志，不保存、选发、处置、解锁、停用、重签、重建或替换响应。不得加端口、隧道、宿主网、Docker socket、配置或业务卷挂载。
- 只输出必要的合成标识、前后值比对、状态码、方法计数和断言；需截图时在内存中裁到目标区域并遮蔽无关信息，走标准输出回收脱敏 PNG。不要留整页快照、HAR、trace、原始请求响应或错误堆栈。将核过的证据、实际镜像 ID、运行版、未测项记入本单 Draft Book。
- 成功或失败均核 `docker ps -a --filter label=rinto.issue=01a28ef4-33eb-70d6-b8be-1f5af990ffaf --filter label=rinto.component=dual-qa-readonly`。仅回收本人本次 Client 和临时文件；归属不明或有残留则报告，保留原五个服务、三篇乙稿和唯一凭据，乙保持启用。

## 同域受控 Web 写验

**本声明不开放写验。** 只读窗口不续用。独立 QA 须另获 `rinto-24-dual` 写验独占窗口，明确执行人、有效期、篇目、允许的步骤和停止点。停用乙由另行获准的环境方单独办理；未收到对应停用结果和现场交接前，不开始停用后步骤。Client 不操作身份、权限、凭据或回执，不重建、重签、重置或回滚样本。

1. **核对原现场。** 沿用上方唯一镜像、只读挂载、非特权限制及 `container:<owner>` 网络；不加端口、隧道、外网或服务。复核五服务、配对、实收 JS 和甲的当前身份与权限。仅从 `http://127.0.0.1:5414/documents` 进入下列原篇。首次对照 `ready` 的锁定头、绑定、乙稿 v1、甲无持久稿和零冲突；接续时按已核回执与现态继续，不从头重跑。

   | 篇名后缀 | 固定文档 ID |
   | --- | --- |
   | `merge` | `01a2971b-bb4b-771d-a5ad-07c7ea6708e7` |
   | `discard` | `01a2971f-a599-7428-ba65-68e0bc71987c` |
   | `multi` | `01a29728-4d55-76f8-a98f-6e5aef982994` |

2. **分离临时入口。** 在新的私有目录复制上面的两段示例，启动器中仅将 `dual-qa-readonly`（含残留检查）替换为 `dual-qa-write`，`probe.cjs` 替换为 `write-probe.cjs`。由独立 QA 在该临时探针中实现本窗口的真实页面步骤和下述一次性守卫。仍先 `bash launch.sh check`，核无其他 Client 后才 `bash launch.sh run`。不改只读原件，不改应用、响应或鉴权；不得直接构造请求、注入凭据、连数据库或使用 MCP。
3. **一次点击最多放行一个非 GET 请求。** 保持禁 WS、禁 Service Worker 和仅允许同源 GET 的默认规则。在导航前安装守卫和脱敏计数。每次仅为甲当前页面的下一次明确操作，按下表核准一条精确的同源方法、无查询路径和业务意图。核对实际篇、绑定、当前头、锁态及本步相关的稿版、选择或冲突 ID；仅在内存比对必要字段，不读取请求头、不留存原始载荷。在放行前即消耗许可，取消、超时、退出或窗口结束即作废。拒绝多发、错配、跨篇、跳转和其他写入，不自动重试。等响应完成并核页面及同源 GET 回读后，才可按委托准备下一步。

`D` 只代表 `/api/v1/documents/<当前获准的固定文档 ID>`。下表是允许范围上限，不是整组授权或自动执行顺序：

| 甲在页面上的动作 | 可单次放行 | 必核结果 |
| --- | --- | --- |
| 编辑本人工作稿并保存 | `PUT D/content`，仅 `native`、`manual`、`intent=proposal_only`，仅甲本人稿，不代消乙的项 | 本人稿和预期改动一致，未发布、未换头 |
| 勾选本篇指定提案，预览后明确发布 | `POST D/commit`，`action=preview` 与 `publish` 分别授权；发布须匹配该次预览的选择和 `preview_match` | 预览不落稿；发布后核新头、余稿和实际冲突。互斥提案不是已形成的冲突；禁止跨篇批量 |
| 对一条实际冲突合并后提交或仅舍弃该项 | `POST D/pending/<实际 ID>/resolve`，`decision=merge_publish` 或 `discard`；`action=preview` 与 `confirm` 各一次，确认绑定同一来源、承载稿 ID/版、决定、效果和 `preview_match` | 核作者、甲为操作人及单项回执。合并换头，舍弃不换头；核相邻项和余稿，不整稿清除、不自动解锁 |
| 显式尝试解锁 | `PUT D/publish-lock`，仅 `expected_locked=true`、`locked=false` | 有余稿或冲突时核预期 `409 unpublished_changes`、阻碍项和仍锁定；全员清零后另行确认，成功不换头 |
| 查看处理记录、按项回看 | 仍仅同源 GET，包括 `D/pending-resolutions` 列表或 `pending_id` 点查 | 核来源、操作人、决定及前后头，区分当时余量与现态；无须放开任何写入 |

**停止和回交。** 配对、身份、权限或前件变化，出现非预期请求、响应、页面异常或到达停止点，立即关闭写许可。断线、超时、5xx、回执缺失或不匹配一律停写，不从头再跑、不补点或重发；只在获准范围内按项只读核历史、头、稿和锁，查空不证明未执行。保留已确认结果与未知步骤，交回协调。仅离线域自动加载且已完成、不循环、不影响文档的 `GET /api/v1/chat/sessions` 503 可按已知限制单列，不操作聊天，不豁免其他异常。

沿用上方脱敏证据要求，另记每步方法、路径模板、尝试/放行次数、状态、前后读回及未验项。退出后用上方 `docker ps -a` 过滤命令将组件标签改为 `dual-qa-write` 核零残留，只回收本次 Client 和临时文件；保留五服务、三篇实际终态、原凭据和全部回执。
