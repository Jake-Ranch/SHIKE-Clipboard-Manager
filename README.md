# 拾刻 · 剪贴板事件时间轴

> 复制一段带时间的话 → 端侧解析 → 弹卡问你一句"要记进时间轴吗" → 确认后落到**按真实时间坐标排布的时间轴**上 → 到点用站内提醒 / 邮件（配一张梗图）叫你一声。

一个手机优先的**纯前端单页应用**：无框架、无构建、无后端，数据只存在浏览器 `localStorage`。会算中文时间（"本周五下午两点""晚 6:30-9:00""12 月 15 日前"），但**不静默、不猜测、不替你决定**——不点确认，绝不入库。

<sub>Shike ("a moment picked up"): turn the sentence you just copied into a confirmed node on a real-time-axis timeline, then nudge you in time. Vanilla JS, no build, no backend, local-only storage.</sub>

---

## 目录

- [30 秒跑起来](#30-秒跑起来)
- [它解决什么问题](#它解决什么问题)
- [界面](#界面)
- [功能](#功能)
- [中文时间解析规则](#中文时间解析规则)
- [提醒策略](#提醒策略)
- [目录结构](#目录结构)
- [发信配置](#发信配置)
- [隐私与安全](#隐私与安全)
- [平台限制](#平台限制)
- [测试](#测试)
- [已知问题](#已知问题)
- [许可](#许可)

---

## 30 秒跑起来

**A. 单文件版（最省事）**：直接双击仓库根目录的 `拾刻.html`，浏览器打开即用。样式、脚本、梗图全部内联，不需要服务器。

单文件版里"读取剪贴板"按钮受浏览器安全策略限制（`file://` 下多数浏览器不给读剪贴板），这时点「手动粘贴」把话贴进去，流程完全一样。

**B. 多文件版（推荐）**：

```bash
cd app
node serve.js . 5310
# 打开 http://127.0.0.1:5310/index.html
```

`serve.js` 是个 20 行的静态服务器，只为让 `localhost` 能用剪贴板 API 与 Service Worker。

**演示参数**

| 参数 | 作用 |
|---|---|
| `?seed=1&now=2026-11-27T21:00:00+08:00` | 灌演示数据，并把"现在"钉死 |
| `?shot=1` | 关掉过渡动画（截图 / 录屏用） |
| `?sheet=confirm&text=...` | 直接对一段文本弹确认卡 |
| `?e2e=1` | 端到端自测，结果写进页面 title |
| `?ob=0` | 跳过首次邮箱引导 |

---

## 它解决什么问题

「本周五下午 2 点全员开组会」——你复制了，然后忘了。

开会通知、活动公告、比赛报名截止、临时改的答辩时间……每天都在产生"回头再说"的事，而日历要先打开它、再填六个框。

所以这个应用只做一件很小的事：**复制一下，就记下了**。不替你安排人生，只把说过的话收好，到点叫你一声。

---

## 界面

<table>
<tr>
<td align="center" width="33%"><img src="img/ui-timeline.png" width="270" alt="时间轴"><br><b>① 时间轴</b><br><sub>横轴是真实时间，「现在」一根红线，节点按时间戳落位，上下交替挂卡片</sub></td>
<td align="center" width="33%"><img src="img/ui-confirm.png" width="270" alt="确认卡"><br><b>② 确认卡</b><br><sub>字段全可改、原文高亮对照；不点「加入时间轴」绝不入库</sub></td>
<td align="center" width="33%"><img src="img/ui-remind.png" width="270" alt="提醒"><br><b>③ 到点提醒</b><br><sub>下一条 + 之后的排队；邮件会配一张梗图，说人话</sub></td>
</tr>
<tr>
<td align="center"><img src="img/ui-multi.png" width="270" alt="多时间备选"><br><b>④ 多时间备选</b><br><sub>一句话里有好几个时间（报名期、各场次），点一下换成它</sub></td>
<td align="center"><img src="img/ui-detail.png" width="270" alt="事件详情"><br><b>⑤ 事件详情</b><br><sub>原话溯源、提醒计划、变更记录；标记完成 / 取消随时能撤</sub></td>
<td align="center"><img src="img/ui-settings.png" width="270" alt="设置"><br><b>⑥ 设置</b><br><sub>采集、免打扰、通勤缓冲、发信配置、自检都在这一页</sub></td>
</tr>
</table>

更多截图见 [`shots/`](shots/)（真机尺寸 940×2300），一页纸介绍见 [`onepager.html`](onepager.html)。

<img src="img/onepager.png" width="760" alt="一页纸介绍">

---

## 功能

**采集**

- 读剪贴板（需用户手势，iOS 会弹"允许粘贴"）/ 手动粘贴框 / PWA 分享文本进来
- 同一段内容 30 分钟内不重复问；忽略过的内容静默 6 小时
- 敏感内容过滤：命中密码、验证码、私钥、卡号、身份证等关键词或模式时**不解析、不入库**

**解析（[`app/core.js`](app/core.js)，纯函数，无 DOM）**

- 中文日期：今天 / 明天 / 后天 / 本周五 / 下周三 / 12 月 15 日 / 11.26—12.2 / 月底 …
- 中文时刻：下午三点、晚 6:30-9:00、9 点半、14:00
- 地点（教九 227）、人物（全员 / 张三）
- 分型：`point` 会议型 · `project` 项目型 · `all_day` 全天 · `recurring` 周期 · `unknown`

**确认卡**

- 字段全部可改，原文高亮对照
- 一句话里有多个时间时，给出"备选时间"一键切换
- 提醒方案可现场改（提前 3/2/1 天、最后一周每天、只在最后 3 天、不提醒）
- 底部「忽略 / 加入时间轴」，不点确认绝不入库

**时间轴**

- 横轴是真实时间，节点按时间戳定位，放不下就横向滚动
- 卡片上下交替挂载，每天 0 点一条参考线，"现在"是一根竖着的红线
- 支持缩放刻度与「适应」全局视图

**提醒**

- 按事件类型排不同节奏（见下表），免打扰时段自动顺延到 08:00
- 每次触发滚动重排，最多预排 20 条
- 错过的提醒在你下次打开时合并成一封摘要
- 卡片可「标记完成 / 取消」，done / cancelled 后不再提醒并进归档，可一键恢复

**邮件**

- 两条路：本机 `mail-bridge.js`（163 SMTP 直发）或 EmailJS（纯前端可直连）
- 提醒邮件里配一张梗图（6 张内置，可整批替换或上传自己的）
- 可选 OpenAI 兼容的梗图生成接口（Key 只存本机）

**数据**

- 导出 `.ics` 日历（带真实结束时间）/ 导出 JSON 备份 / 一键清空
- PWA：可安装、可离线（Service Worker）、接收系统分享的文本

---

## 中文时间解析规则

业务正确性全在这几条上，也是这个项目最容易写错的地方：

1. **先扫出所有日期，再判角色**。一句话里可能有多个时间（"定于…""截止…""落款…"），先全部扫出来，再判哪个是事件时间、哪个是截止、哪个是落款；**落款日期必须排除**（位于文本尾部 70% 之后的孤立日期大概率是落款 / 发布日期）。
2. **时段词 +12**。晚 / 夜 / 下午 / 傍晚 / 晚上 → 小时 +12；时间段"晚 6:30-9:00"要同时产出 `start` 与 `end`，结束早于开始时再 +12。
3. **时刻跟着最近的日期走**。一句话里既有 12/5 又有 12/1 时，"上午 9 点"属于离它最近的那个日期。
4. **分型看引导词，别被名词带偏**。有截止语（前 / 截止 / 报名截止）→ `project`；有"定于 / 举行 / 施工"这类引导词 → 事件；"讨论一下开题**方案**"里的"方案"不能把普通消息带偏成项目。
5. **缺字段写"未知"**，不要填"待定""线上"这种假值。
6. `template === 'none'` → 一条提醒都不排。
7. **项目类只排未来 14 天**，别一次排满（iOS 单 App 本地通知上限 64 条）。

对应实现：`app/core.js` 里的 `scanDates` / `roleOf` / `findTime` / `classify` / `extractTitle` / `computeSchedule`。

---

## 提醒策略

| 类型 | 节奏 |
|---|---|
| 会议 / 面试 / 组会（`point`） | 开始前 30 分钟；有地点时按"30 + 通勤缓冲"提前，只给一条「该出发了」 |
| 全天 / 通知类（`all_day`） | 前一天 20:00 + 当天 08:00 |
| 作业 / 项目（`project`） | 截止前 3 / 2 / 1 天各一次（20:00）+ 截止前 6 小时；离得远（>9 天）先每周看一眼 |
| 周期（`recurring`） | 下一次前 15 分钟 |
| 未知（`unknown`） | 不排提醒 |

所有提醒落进免打扰（23:00-08:00）会顺延到 08:00。

数据模型（一条事件）：

```json
{
  "id": "evt_xxx", "kind": "point|project|recurring|all_day|unknown",
  "status": "active|done|cancelled",
  "title": "课题组组会", "start": "...+08:00", "end": "...+08:00",
  "deadline": null, "all_day": false,
  "location": "教九227", "attendees": ["全员"],
  "policy": { "template": "meeting", "offset_min": 30 },
  "schedule": [{ "fire_at": "...", "state": "pending|fired|missed|skipped", "reason": "T-30m" }],
  "next_fire_at": "...",
  "progress": { "percent": 0, "reports": [] },
  "audit": [{ "at": "...", "change": "initial", "detail": "..." }],
  "source": { "raw_text": "原话", "app": "微信", "fingerprint": "text:..." },
  "confirmed_by_user": true
}
```

`status` 是**停止提醒的开关**：`done` / `cancelled` 时把所有 pending 的 schedule 置为 `skipped`，卡片进归档区。

---

## 目录结构

```
.
├── 拾刻.html                 # 单文件构建产物（双开即用）
├── onepager.html             # 一页纸作品介绍（A4 打印版）
├── app/
│   ├── core.js               # 纯逻辑：日期/时刻/地点/分型/指纹/滤敏感/排程/ics，无 DOM，可直接搬
│   ├── app.js                # 界面：采集、时间轴、列表、提醒、邮件、梗图、设置、调度
│   ├── index.html            # 单页外壳
│   ├── styles.css            # 样式（手机优先，480 宽封顶）
│   ├── tests.js              # 21 条断言，浏览器与 Node 共用
│   ├── manifest.json / sw.js / icon.png   # PWA：可安装、可离线、可接收分享
│   ├── serve.js              # 20 行静态服务器
│   ├── build-single.js       # 把多文件版打成单文件 html
│   ├── mail-bridge.js        # 163 SMTP 发信网关（凭据只从本机配置/环境变量读）
│   ├── test-mail.js          # SMTP 连通性测试
│   ├── mail-config.example.json  # 配置模板（真实的 mail-config.json 不入库）
│   ├── gen_icon.py / gen_memes.py # 图标与梗图生成脚本
│   └── memes/                # 内置 6 张梗图
├── img/                      # 界面截图（ui-*.png）与一页纸素材
├── shots/                    # 真机尺寸截图
└── tools/run-tests.js        # Node 端测试跑批
```

---

## 发信配置

浏览器不能直连 SMTP，所以有两条路。

**A. 本机 SMTP 网关（推荐自用）**

```bash
cd app
cp mail-config.example.json mail-config.json   # 填入你自己的邮箱与授权码
node mail-bridge.js                            # -> http://127.0.0.1:5433/send
```

然后在应用「设置 → 邮箱提醒 → 163 发信网关」填 `http://127.0.0.1:5433/send`。

也可以完全不用配置文件，改用环境变量：

```bash
SHIKE_SMTP_PASS=你的授权码 node mail-bridge.js
```

> `mail-config.json` 已在 `.gitignore` 里。**授权码不要提交、不要贴进 issue。** 泄露了就去邮箱后台重置。

**B. EmailJS（纯前端、无需本机进程）**

在「设置 → 发信服务」填 Service ID / Template ID / Public Key。注意这类客户端 Key 是**暴露在前端**的，只能当作"允许被滥用的公开凭据"来用，务必在服务端限制额度与来源。

---

## 隐私与安全

- 数据（事件、原文、设置）**只存本机 `localStorage`**，没有账号、没有服务器、没有上报。
- 除发信与可选的梗图接口外，全程离线。
- 采集前先过一遍敏感内容过滤：命中密码 / 验证码 / 密钥 / 私钥 / 卡号 / 身份证等模式时直接不解析。
- 仓库内**不含任何真实凭据**：SMTP 授权码、邮箱地址、API Key 都只来自本机配置或环境变量。
- 导出的 `.ics` / JSON 里带原文，分享前请自己看一眼。

---

## 平台限制

| 想做的 | 纯网页 | 说明 |
|---|---|---|
| 前台读剪贴板 | ✅ | 需要用户手势；iOS 会弹「允许粘贴」 |
| **后台读剪贴板** | ❌ | 浏览器没这个权限。只有桌面壳（Tauri / Electron）、浏览器扩展或 Android 无障碍服务能做 |
| 系统通知 | ✅ | 需授权，仅在前台 / 刚打开时可弹 |
| **关掉页面后定时发邮件** | ❌ | 没有常驻进程。要真定时，得有后端定时任务或桌面壳 |
| 打开页面时补发摘要 | ✅ | 已实现：错过的合并成一封 |
| 安装成 App / 离线 | ✅ | PWA + Service Worker |
| 接收系统分享的文本 | ✅ | Android Chrome，manifest 的 `share_target` |
| 生成梗图 | ✅ / ❌ | 内置图可换；调外部图片 API 需要 Key，且多数服务不允许浏览器直连（CORS） |
| 发邮件 | 🟡 | 只能走允许 CORS 的客户端邮件服务（EmailJS 这类），或本机 SMTP 网关 |

**结论**：想在"后台"读剪贴板、想在"关掉页面后"发邮件，必须有一个不在浏览器里的执行体。桌面端（Tauri 2：500ms 轮询剪贴板 + 本地定时器）是最短路径。

---

## 测试

21 条断言覆盖解析、分型、排程、边界（多时间、落款排除、时间段 +12、报名区间、方案干扰等）。

```bash
node tools/run-tests.js
# 拾刻自检 21/21
```

跑通说明 `core.js` 的行为没坏。应用内「设置 → 自检 → 运行」跑的是同一份用例。

### 截图怎么来的

上图的截图不是拼的，是用无头 Chrome 按真机尺寸直接渲染页面拿的，可复现：

```bash
node app/serve.js app 5310
# 时间轴
chrome --headless=new --hide-scrollbars --force-device-scale-factor=2 \
  --window-size=480,1040 --virtual-time-budget=6000 \
  --screenshot=img/ui-timeline.png \
  "http://127.0.0.1:5310/index.html?seed=1&shot=1&ob=0"
# 提醒页 / 设置页 / 详情卡
#   &view=remind  &view=settings  &sheet=detail
```

`?seed=1` 灌演示数据、`?view=` 切页、`?sheet=` 直接开某张卡、`?now=` 钉死"现在"，六张图用的是同一份演示数据。

---

## 已知问题

- 一条消息只生成一个节点；"答辩 12/5 + 材料 12/1"目前是"一个主节点 + 一个备选"，还不能一键拆成两个。
- 邮件里的梗图用相对地址，收件箱里大概率加载不出来；要稳就得配图床。
- 提醒最密到"每天一次"，没做"每隔 2 小时"这种高频催办。
- 时间运算固定按 `+08:00` 墙钟处理（`core.js` 顶部 `TZ_MIN`），暂未适配其他时区。

---

## 许可

[MIT](LICENSE) © 拾刻 contributors
