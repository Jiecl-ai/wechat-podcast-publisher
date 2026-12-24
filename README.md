# wechat-podcast-publisher · 推文一键变双人播客

> 一句话：给一条微信公众号推文（或草稿）链接，自动改写成双人对话播客、合成真人音色音频、上传素材库，并插回草稿正文第一行。
>
> Turn a WeChat article link into a two-host podcast: dialogue script → TTS audio → uploaded to the WeChat media library → inserted at the top of the draft.

这是一个给 AI Agent 用的技能包：`SKILL.md` 指令 + 11 个可执行脚本 + `.env.example` 配置模板。不是 SaaS，没有服务器中转；所有密钥都由使用者自己申请、填在自己的 `.env` 里，仓库内不含任何真实密钥。

## 目录

- [效果对比](#效果对比)
- [三步快速上手](#三步快速上手)
- [输入与输出](#输入与输出)
- [平台与场景差异](#平台与场景差异)
- [已知局限与踩坑](#已知局限与踩坑)
- [反馈与参与](#反馈与参与)
- [关注](#关注)
- [许可与第三方](#许可与第三方)

## 效果对比

| | 用之前 | 用之后 |
|---|---|---|
| 改稿 | 人工把推文改写成对话稿 | 按推文内容自动分段，生成一男一女对话脚本（DeepSeek） |
| 录音 | 找两个声音分别录、再拼接 | 火山引擎真人音色一次合成，15 个女声 / 19 个男声可选 |
| 上架 | 手动上传素材库 → 打开草稿 → 把音频拖到正文第一行 | 一条命令完成上传 + 插入草稿第一行并保存 |
| 仍然省不掉 | 微信音频审核 3–4 分钟；首次管理员扫码登录；公众号 IP 白名单 | |

## 三步快速上手

前置：Node.js 18+、Python 3.10+、一个可用的微信公众号（需要管理员扫码）、火山引擎语音合成与 DeepSeek 的 API 凭据。

```bash
# 1. 拿下来、装依赖、填配置
git clone https://github.com/Jiecl-ai/wechat-podcast-publisher.git
cd wechat-podcast-publisher
npm install
cp .env.example .env          # 填火山引擎 / 公众号 / DeepSeek 三组配置

# 2. 环境自检（会检查 Node、Python 依赖、Playwright、.env）
node scripts/check_env.mjs

# 3. 跑一条推文
node scripts/make_podcast.mjs "<推文链接>" my-episode --backend=volc --upload
```

首次运行会弹出浏览器，要求用公众号**管理员**扫码登录（扫码时勾选「允许切换登录我的其他公众号、服务号、小程序」），登录态保存在 `wechat_session/`，之后复用。

完整流程、参数与每一步的判定标准见 [SKILL.md](SKILL.md)。

## 输入与输出

输入是一条微信公众号链接，自动识别三种类型：

| 链接类型 | 特征 | 行为 |
|---|---|---|
| 草稿链接 | URL 含 `appmsg_edit`、`appmsgid=` | 抓草稿正文生成播客，上传素材库后**插回该草稿第一行** |
| 正式推文 | URL 含 `mp.weixin.qq.com/s` | 直接抓已发布正文，生成播客（不插草稿） |
| 草稿箱列表 | URL 含 `appmsg_list` | 列出草稿，由你选一篇 |

输出：

1. 双人对话播客脚本（一男一女两角色，按推文内容自动分段）；
2. 双人播客音频 MP3（火山引擎真人音色）；
3. 音频 + 封面 + 标题上传到公众号素材库；
4. 草稿链接输入时，音频自动插入到草稿正文第一行并保存。

## 平台与场景差异

面向**微信公众号**：MP3（可选 MP4），双人对话体，一男一女两角色；音频直接插在草稿正文第一行，读者打开推文即可收听。适合「图文 + 音频版」同步发布、把已有推文二次利用成音频内容。

## 已知局限与踩坑

- **音频审核不可跳过**：上传后微信审核要等 3–4 分钟，脚本最多轮询 6 分钟。
- **首次必须管理员扫码**：运营者没有素材库上传权限。
- **草稿 URL 的 token 会过期**：必须用当前 session 的 token 重建。
- **音频默认插在末尾**：编辑器是 ProseMirror，要用 DOM 操作移到开头；`document.execCommand('insertParagraph')` 在这里无效。
- **火山引擎 cluster 必须是 `volcano_tts`**（不是 `volcano_mega_tts`）；`jupiter` 系列未授权会 403。
- **公众号 IP 白名单**：运行脚本的服务器公网 IP 必须加入白名单；`freepublish/batchget` 数据有滞后，发表记录要用 Playwright 从页面抓。
- **按量计费**：DeepSeek 生成脚本、火山引擎合成音频都会产生费用；仓库不提供代充或共享密钥。
- **发布前人工过一遍**：自动生成的对话稿可能出现语气生硬或事实表述偏差。

## 反馈与参与

- 报 Bug → [提交 issue](../../issues/new?template=bug_report.yml)
- 提需求 / 想要新平台 → [提交 issue](../../issues/new?template=feature_request.yml)
- 晒作品 → [提交 issue](../../issues/new?template=show_and_tell.yml)
- 想直接改：欢迎 PR，改之前先开 issue 对齐一下。

## 关注

微信公众号：**杰科力AI教学**（微信内搜索名称即可）。

## 许可与第三方

- 本仓库自有代码与文档采用 [MIT](LICENSE)，版权归 杰科力（Jiecl AI）所有。
- 第三方组件归各自作者：`fluent-ffmpeg`、`ffmpeg-static`、`edge-tts-node`、`openai`、`dotenv`、`ws`、`node-fetch`、Playwright、`wxauto` 等；使用前请阅读对应许可。
- `examples/` 中不放真实推文与成品音频，原因见该目录说明。
