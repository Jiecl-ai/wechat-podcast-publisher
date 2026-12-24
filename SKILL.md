---
name: "wechat-podcast-publisher"
description: "根据微信公众号推文链接（草稿或正式）生成双人播客，上传到素材库，自动插入到草稿第一行。Invoke when user provides a WeChat article URL (draft or published) and wants to generate, upload, insert podcast into draft."
---

# 微信公众号推文双人播客发布技能

根据微信公众号推文链接（草稿或正式链接）自动生成双人播客，上传到素材库，插入到草稿第一行。

## 触发场景

用户提出以下任一需求时调用本技能：
- "根据这个推文链接生成双人播客" + 提供 URL
- "把播客上传到公众号素材库"
- "把音频插入到草稿第一行"
- 用户提供 `mp.weixin.qq.com` 开头的链接

## 前置准备

### 1. 环境检查（首次使用必须执行）

```bash
node scripts/check_env.mjs
```

该脚本会自动检查：
- Node.js + npm 依赖
- Python + pip 依赖（playwright、wxauto、pyautogui、pyperclip）
- Playwright 浏览器
- `.env` 配置文件
- 公众号 IP 白名单（提示）

缺失的依赖会自动安装。

### 2. 必须配置的 .env 字段

在项目根目录创建 `.env`：

```
# 火山引擎 TTS（生成真人音色双人播客，必填）
VOLC_APP_ID=你的火山引擎AppID
VOLC_ACCESS_KEY=你的火山引擎AccessKey

# 微信公众号（抓取草稿 + 上传素材，必填）
WECHAT_APP_ID=你的公众号AppID
WECHAT_APP_SECRET=你的公众号AppSecret

# 音色（可选，不填则每次运行时弹浏览器在线选择）
VOLC_VOICE_FEMALE=zh_female_sophie_conversation_wvae_bigtts
VOLC_VOICE_MALE=zh_male_xudong_conversation_wvae_bigtts
```

**火山引擎**：在 https://console.volcengine.com/speech/service/8 开通"语音合成大模型"，获取 AppID 和 Access Token。已测试授权可用的音色系列：
- **conversation_wvae 系列**（★强烈推荐，对话场景最自然）：魅力苏菲、快乐小东
- **mars 系列**：灿灿、知性女声、清新女声、阳光阿辰、温柔小哥等
- **moon 系列**：邻家女孩、深夜播客、渊博小叔、温暖阿虎等
- **uranus 2.0 系列**：Vivi 2.0、云舟 2.0 等（偏 AI 感）
- jupiter 系列未授权，已排除

**微信公众号**：
- AppID/Secret 在公众号后台 → 设置与开发 → 基本配置获取
- 服务器 IP 必须加入公众号 IP 白名单（否则 API 调用会失败）
- 素材库音频上传需要管理员账号登录（运营者无权限）

## 完整工作流

当用户提供一个微信推文链接时，按以下步骤执行：

### Step 1: 判断链接类型

- **草稿链接**：URL 含 `appmsg_edit` 和 `appmsgid=` → 抓取草稿内容生成播客，最后插入音频回该草稿
- **正式推文链接**：URL 含 `mp.weixin.qq.com/s` → 直接 HTTP 抓取已发布推文内容生成播客
- **草稿箱列表链接**：URL 含 `appmsg_list` → 列出草稿让用户选

### Step 2: 生成双人播客

```bash
node scripts/make_podcast.mjs "<推文链接或本地TXT>" <项目名称> --backend=volc --skip-review --upload
```

说明：
- `--backend=volc`：使用火山引擎真人音色（必须）
- `--skip-review`：跳过脚本人工审核（如需审核则去掉）
- `--upload`：生成后自动上传到素材库 + 插入到草稿（仅草稿链接生效）
- 默认输出 MP3 格式

**音色选择（在线页面，必经步骤）**：
- 使用 `--backend=volc` 时，脚本生成对话脚本后会**自动弹出浏览器在线选音色页面**
- 页面会列出全部已授权可用的真人音色（女声 15 个 + 男声 19 个），按推荐度排序
- 每个音色都用本次播客的第一句话作为试听样本（首次会逐个调用 TTS 合成样本，约 1-2 分钟；后续复用缓存）
- 用户在浏览器里：单击卡片选中 → 单击播放按钮试听 → 同时选定女声+男声 → 点"确认使用所选音色"提交
- 提交后页面自动关闭，脚本继续生成播客
- **强烈推荐**：女声「魅力苏菲」(conversation_wvae)、男声「快乐小东」(conversation_wvae) — 对话场景优化最自然
- 如果无图形界面（如 SSH 环境），加 `--cli-voice` 改为命令行编号选择
- 如果要跳过选音色直接用 .env 默认音色，加 `--skip-voice-select`

**也可独立启动在线选音色服务**（复用已有样本，不重新合成）：
```bash
node scripts/voice_picker_online.mjs [--samples-dir=路径] [--port=8790]
```
提交后选择结果写入 `samples-dir/.selected-voices.json`。

### Step 3: 上传到素材库（已包含在 Step 2）

`make_podcast.mjs --upload` 会自动调用 `scripts/upload_audio_to_wechat.py`：
1. 启动 Playwright 浏览器（首次需扫码登录，之后复用 session）
2. 上传音频文件
3. 设置封面：点击「使用账号头像」按钮
4. 填写标题：根据播客内容自动生成
5. 保存上传
6. 等待音频审核通过（3-4 分钟，轮询最多 6 分钟）
7. 获取 voice_encode_fileid

**重要**：音频上传必须用管理员账号登录（不是运营者），且扫码登录时必须勾选「允许切换登录我的其他公众号、服务号、小程序」授权选项。

### Step 4: 插入音频到草稿第一行（仅草稿链接）

如果输入是草稿链接，`upload_audio_to_wechat.py` 会自动：
1. 重新打开草稿编辑页（用当前 session 的 token 重建 URL）
2. 关闭遮挡对话框
3. 触发顶部「音频」下拉菜单 → 点击 `js_insertaudio`
4. 在音频选择对话框选最新上传的音频 → 点「插入」
5. **将音频元素从末尾移动到正文最开头**（用 DOM 操作）
6. 保存草稿

**关键修复点**：
- 草稿 URL 里的 token 会过期，必须用当前 session 的 token 重建
- 编辑器是 ProseMirror，不是 ueditor iframe
- 插入后音频默认在末尾，必须用 DOM 操作移到开头
- 用 `document.execCommand('insertParagraph')` 在 ProseMirror 中不生效，直接用 DOM 操作

## 脚本清单

| 脚本 | 作用 |
|------|------|
| `scripts/check_env.mjs` | 环境检查 + 自动安装依赖 |
| `scripts/make_podcast.mjs` | 主脚本：抓取内容 → 生成播客 → 上传 → 插入草稿 |
| `scripts/fetch_draft.mjs` | 从草稿链接抓取内容 |
| `scripts/generate_script.mjs` | 生成双人播客对话脚本 |
| `scripts/voice_list.mjs` | 音色列表（女声 15 + 男声 19，已授权可用） |
| `scripts/voice_picker_online.mjs` | 在线音色选择服务（弹浏览器试听选择） |
| `scripts/backend_volc.mjs` | 火山引擎 TTS 后端 |
| `scripts/backend_edge.mjs` | edge-tts 后端（备选，AI 感明显） |
| `scripts/mux.mjs` | 音频拼接 + MP4 封装 |
| `scripts/generate_cover.mjs` | 生成封面图 |
| `scripts/upload_audio_to_wechat.py` | 上传音频到素材库 + 插入草稿 |

## 常见问题

1. **403 错误（resource not granted）**：火山引擎 cluster 必须用 `volcano_tts`，不能是 `volcano_mega_tts`；jupiter 系列需单独授权
2. **音色 AI 感重**：优先用 conversation_wvae 系列（魅力苏菲/快乐小东），其次 mars/moon 系列；避免 uranus 2.0 系列
3. **草稿页要求重新登录**：草稿 URL 里的 token 过期，必须用当前 session 的 token 重建
4. **音频插入位置错误**：插入后音频在末尾，必须用 DOM 操作移到正文开头
5. **音频上传权限错误**：必须用管理员账号登录，运营者无权限
6. **API 返回的最新推文不准**：`freepublish/batchget` 可能滞后，必须用 Playwright 从"发表记录"页面抓取

## 工作目录结构

```
项目根目录/
├── .env                          # 配置文件
├── .trae/skills/wechat-podcast-publisher/
│   ├── SKILL.md
│   └── scripts/                  # 技能脚本（复制到项目根 scripts/ 使用）
├── scripts/                      # 实际执行的脚本
├── wechat_session/               # Playwright 持久化 session（首次扫码后复用）
├── examples/<项目名>/
│   ├── dist/                     # 最终输出（MP3/MP4）
│   └── workspace/podcast/        # 中间文件
└── debug/                        # 调试截图
```
