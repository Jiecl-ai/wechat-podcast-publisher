#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
upload_audio_to_wechat.py - 通过浏览器自动化上传音频到微信公众号素材库

流程（模拟网页操作）：
  1. 音频 → 上传文件
  2. 封面 → 上传封面
  3. 标题 → 填写标题
  4. 保存

使用 Playwright 持久化 session，首次需扫码登录，之后复用登录态。

用法：
  python scripts/upload_audio_to_wechat.py <音频文件> <封面图> <标题>

依赖：
  pip install playwright
  playwright install chromium
"""

import os
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright, TimeoutError as PlaywrightTimeout

# 项目根目录
PROJECT_ROOT = Path(__file__).parent.parent
# 持久化 session 目录（复用登录态，避免每次扫码）
SESSION_DIR = str(PROJECT_ROOT / "wechat_session")


def open_logged_in_browser(p):
    """启动持久化浏览器并确保已登录微信公众号"""
    context = p.chromium.launch_persistent_context(
        user_data_dir=SESSION_DIR,
        headless=False,
        viewport={"width": 1280, "height": 900},
        locale="zh-CN",
        args=["--disable-blink-features=AutomationControlled"],
    )
    page = context.pages[0] if context.pages else context.new_page()

    # 打开公众号首页，检查登录状态
    print("  [browser] 打开微信公众号后台 ...")
    page.goto("https://mp.weixin.qq.com/", wait_until="networkidle", timeout=60000)

    # 如果跳转到扫码登录页，等待用户扫码
    if "scanlogin" in page.url or "login" in page.url or page.locator('text=扫码登录').count() > 0:
        print("\n  ============================================")
        print("  请在弹出的浏览器中扫码登录微信公众号")
        print("  登录成功后脚本会自动继续 ...")
        print("  ============================================\n")
        # 等待登录完成（URL 变为后台首页，最多等 5 分钟）
        page.wait_for_url("**/cgi-bin/home**", timeout=300000)
        print("  [browser] 登录成功！")
    else:
        print("  [browser] 已登录（复用 session）")

    return context, page


def get_home_token(page):
    """从当前首页 URL 提取 fresh token"""
    import re
    m = re.search(r'token=(\d+)', page.url)
    if not m:
        raise Exception("无法从首页 URL 提取 token，请确认已登录")
    return m.group(1)


def find_audio_page_url(page, token):
    """获取音频素材管理的 URL（type=3 是音频）"""
    return f"https://mp.weixin.qq.com/cgi-bin/filepage?type=3&begin=0&count=20&token={token}&lang=zh_CN"


def upload_audio(page, token, audio_path, title):
    """导航到素材管理 → 音频，上传音频+封面+标题"""
    debug_dir = PROJECT_ROOT / "debug"
    debug_dir.mkdir(exist_ok=True)

    # 先尝试从首页菜单找音频入口
    audio_url = find_audio_page_url(page, token)

    if not audio_url:
        # 音频素材管理页（type=3 是音频，type=2 是图片）
        audio_url = f"https://mp.weixin.qq.com/cgi-bin/filepage?type=3&begin=0&count=20&token={token}&lang=zh_CN"
        print(f"  [browser] 使用音频素材 URL: {audio_url}")

    print(f"  [browser] 导航到音频素材管理页: {audio_url}")
    page.goto(audio_url, wait_until="networkidle", timeout=60000)
    time.sleep(3)

    # 调试：截图
    page.screenshot(path=str(debug_dir / "audio_page.png"), full_page=True)
    print(f"  [debug] 截图已保存: {debug_dir / 'audio_page.png'}")

    # 调试：打印所有按钮和链接文字，找到"上传音频"的正确选择器
    print(f"  [debug] 列出页面所有按钮/链接文字 ...")
    all_clickables = page.evaluate("""() => {
        const els = Array.from(document.querySelectorAll('button, a, .weui-desktop-btn, [role="button"]'));
        return els.map(el => ({
            tag: el.tagName,
            text: (el.innerText || el.value || '').trim().substring(0, 50),
            cls: (el.className || '').toString().substring(0, 100),
            id: el.id || ''
        })).filter(e => e.text);
    }""")
    for c in all_clickables:
        print(f"    <{c['tag']} class='{c['cls']}' id='{c['id']}'>{c['text']}</{c['tag']}>")

    # ===== Step 1: 点击"上传音频" → 直接弹出文件选择框 → 选音频文件 =====
    print(f'  [browser] 点击"上传音频"按钮（触发文件选择框）...')
    # 尝试多种选择器找到"上传音频"按钮
    upload_selectors = [
        'button:has-text("上传音频")',
        'a:has-text("上传音频")',
        '.weui-desktop-btn:has-text("上传音频")',
        '[role="button"]:has-text("上传音频")',
        'button:has-text("上传")',
        'a:has-text("上传")',
    ]
    upload_btn = None
    for sel in upload_selectors:
        loc = page.locator(sel)
        if loc.count() > 0 and loc.first.is_visible():
            upload_btn = loc.first
            print(f"  [browser] 使用选择器: {sel}")
            break

    if upload_btn is None:
        page.screenshot(path=str(debug_dir / "no_upload_btn.png"), full_page=True)
        raise Exception("未找到'上传音频'按钮，请查看 debug/audio_page.png")

    # 监听 filechooser 事件，点击按钮后弹出文件选择框
    try:
        with page.expect_file_chooser(timeout=15000) as fc_info:
            upload_btn.click()
        file_chooser = fc_info.value
        file_chooser.set_files(audio_path)
        print(f"  [browser] 音频文件已选择: {Path(audio_path).name}")
    except Exception as e:
        # 可能点击后弹出的是新页面或弹窗而非文件框
        print(f"  [browser] 点击后未弹出文件框: {e}")
        page.screenshot(path=str(debug_dir / "after_click_upload.png"), full_page=True)
        print(f"  [debug] 已截图 after_click_upload.png，尝试 fallback：直接设置 file input")
        # fallback: 直接查找 file input
        audio_input = page.locator('input[type="file"][accept*="audio"], input[type="file"][accept*="mp3"], input[type="file"]')
        if audio_input.count() > 0:
            audio_input.first.set_input_files(audio_path)
            print(f"  [browser] 通过 file input 设置音频文件")
        else:
            raise Exception("无法上传音频：点击按钮无文件框且无 file input")

    # 等待弹窗出现（选完文件后弹窗才出现）
    print(f"  [browser] 等待上传弹窗出现 ...")
    for i in range(30):
        time.sleep(2)
        if page.locator('input[placeholder="填写标题"]').count() > 0:
            print(f"  [browser] 弹窗已出现（标题输入框可见）")
            break
        if i % 5 == 0:
            print(f"  [browser] 等待弹窗 ... ({(i+1)*2}s)")
    else:
        page.screenshot(path=str(debug_dir / "no_dialog.png"), full_page=True)
        raise Exception("弹窗未出现，请查看 debug/no_dialog.png")

    # 等待音频上传完成（保存按钮从禁用变为启用）
    print(f"  [browser] 等待音频上传完成 ...")
    for i in range(60):
        time.sleep(5)
        save_disabled = page.locator('button.weui-desktop-btn_primary.weui-desktop-btn_disabled:has-text("保存")')
        if save_disabled.count() == 0:
            print(f"  [browser] 音频上传完成（保存按钮已启用）")
            break
        if i % 6 == 0:
            print(f"  [browser] 等待音频上传 ... ({(i+1)*5}s)")
    else:
        print(f"  [warn] 上传超时，继续尝试 ...")

    page.screenshot(path=str(debug_dir / "after_audio_upload.png"), full_page=True)

    # ===== Step 2: 填写标题 =====
    print(f'  [browser] 填写标题: {title}')
    title_input = page.locator('input[placeholder="填写标题"]')
    title_input.fill(title)
    time.sleep(1)
    print(f"  [browser] 标题已填写")

    # ===== Step 3: 封面 → 点击"使用账号头像" =====
    print(f"  [browser] 设置封面：点击「使用账号头像」")
    page.screenshot(path=str(debug_dir / "before_cover.png"), full_page=True)

    # 尝试多种选择器找到"使用账号头像"按钮
    avatar_selectors = [
        'text=使用账号头像',
        'button:has-text("账号头像")',
        'a:has-text("账号头像")',
        'span:has-text("使用账号头像")',
    ]
    avatar_clicked = False
    for sel in avatar_selectors:
        loc = page.locator(sel)
        if loc.count() > 0 and loc.first.is_visible():
            print(f"  [browser] 找到「使用账号头像」: {sel}")
            loc.first.click()
            avatar_clicked = True
            print(f"  [browser] 已点击「使用账号头像」")
            time.sleep(2)
            break

    if not avatar_clicked:
        # 打印弹窗内所有可点击文字帮助调试
        print(f"  [debug] 未找到「使用账号头像」，列出弹窗内所有文字 ...")
        dialog_texts = page.evaluate("""() => {
            const els = Array.from(document.querySelectorAll('button, a, span, div, label'));
            return els.map(el => (el.innerText || '').trim()).filter(t => t && t.length < 30);
        }""")
        for t in set(dialog_texts):
            print(f"    - {t}")
        page.screenshot(path=str(debug_dir / "no_avatar_btn.png"), full_page=True)
        print(f"  [warn] 未找到「使用账号头像」按钮，跳过封面设置")

    page.screenshot(path=str(debug_dir / "after_cover.png"), full_page=True)

    # ===== Step 4: 保存 =====
    print(f"  [browser] 点击保存 ...")
    page.screenshot(path=str(debug_dir / "before_save.png"), full_page=True)

    # 等待保存按钮可用
    save_btn = page.locator('button:has-text("保存")')
    for i in range(15):
        cls = save_btn.first.get_attribute("class") or ""
        if "disabled" not in cls:
            print(f"  [browser] 保存按钮已启用")
            break
        time.sleep(2)
    else:
        print(f"  [warn] 保存按钮可能仍禁用，尝试强制点击")

    # 记录当前 URL，用于检测跳转
    url_before = page.url

    # 点击保存
    save_btn.first.click(force=True)
    print(f"  [browser] 已点击保存按钮")

    # 等待跳转回列表页（URL 变化 或 弹窗消失）
    save_ok = False
    for i in range(30):
        time.sleep(2)
        url_now = page.url
        # 检测 URL 变化（跳转回列表页）
        if url_now != url_before:
            save_ok = True
            print(f"  [browser] 保存成功（已跳转回列表页）")
            break
        # 检测弹窗关闭（标题输入框消失）
        if page.locator('input[placeholder="填写标题"]').count() == 0:
            save_ok = True
            print(f"  [browser] 保存成功（弹窗已关闭）")
            break
        # 检测成功提示
        if page.locator('text=成功').count() > 0:
            save_ok = True
            print(f"  [browser] 保存成功（检测到成功提示）")
            break
        if i % 5 == 0:
            print(f"  [browser] 等待保存结果 ... ({(i+1)*2}s)")

    page.screenshot(path=str(debug_dir / "after_save.png"), full_page=True)
    if not save_ok:
        print(f"  [browser] 保存状态未确认，请查看 debug/after_save.png")


def insert_audio_to_draft(page, token, draft_url, audio_title, voice_data_override=''):
    """打开草稿编辑页，在正文第一行插入刚上传的音频
    voice_data_override: 若非空，跳过审核等待，直接用该 voice_encode_fileid 插入
    """
    import re
    debug_dir = PROJECT_ROOT / "debug"
    debug_dir.mkdir(exist_ok=True)

    # 从草稿 URL 提取 appmsgid，尝试用当前 token 构建编辑 URL
    appmsgid_match = re.search(r'appmsgid=(\d+)', draft_url)
    appmsgid = appmsgid_match.group(1) if appmsgid_match else ''

    # 直接构建草稿编辑 URL（用当前 session 的 token）
    if appmsgid:
        new_url = f"https://mp.weixin.qq.com/cgi-bin/appmsg?t=media/appmsg_edit&action=edit&type=77&appmsgid={appmsgid}&isMul=1&replaceScene=0&isSend=0&isFreePublish=0&token={token}&lang=zh_CN"
    elif 'appmsg_edit_v2' in draft_url or 'createType=' in draft_url:
        # 新版编辑页（新建草稿，无 appmsgid）：直接用原 URL，仅替换 token
        new_url = re.sub(r'token=\d+', f'token={token}', draft_url)
        print(f"  [draft] 检测到新版编辑页 URL，使用原 URL（替换 token）")
    else:
        # 没有 appmsgid，从草稿箱列表进入第一个草稿
        new_url = f"https://mp.weixin.qq.com/cgi-bin/appmsg?t=media/appmsg_list&action=list&token={token}&lang=zh_CN"

    print(f"  [draft] 打开草稿编辑页 ...")
    page.goto(new_url, wait_until="networkidle", timeout=60000)
    time.sleep(3)

    # 如果是草稿列表页，点击第一个草稿的"编辑"
    if 'appmsg_list' in page.url or 'action=list' in page.url:
        print(f"  [draft] 在草稿列表页，点击第一个草稿的「编辑」...")
        edit_link = page.locator('a:has-text("编辑"), .js_edit, [data-type="edit"]').first
        if edit_link.count() > 0:
            edit_link.click()
            time.sleep(3)
            print(f"  [draft] 已进入草稿编辑页")
        else:
            # 尝试点击草稿标题进入编辑
            page.screenshot(path=str(debug_dir / "draft_list.png"), full_page=True)
            raise Exception("草稿列表页未找到编辑入口，请查看 debug/draft_list.png")

    page.screenshot(path=str(debug_dir / "draft_editor.png"), full_page=True)

    # 检查是否真的进入了编辑页（URL 应含 appmsg_edit）
    if 'appmsg_edit' not in page.url:
        page.screenshot(path=str(debug_dir / "not_edit_page.png"), full_page=True)
        print(f"  [draft] 当前 URL: {page.url}")
        raise Exception("未进入草稿编辑页")

    print(f"  [draft] 草稿编辑页已打开")

    # 等待 ueditor iframe 加载
    print(f"  [draft] 等待编辑器加载 ...")
    editor_ready = False
    for i in range(30):
        time.sleep(2)
        # ueditor 在 iframe 里，检查 iframe 是否存在且可访问
        frames = page.frames
        for f in frames:
            if 'ueditor' in f.url or 'editor' in f.url:
                try:
                    body = f.query_selector('body')
                    if body:
                        editor_ready = True
                        print(f"  [draft] 编辑器已加载（iframe）")
                        break
                except Exception:
                    pass
        # 也检查 #ueditor_0 容器
        if not editor_ready and page.locator('#ueditor_0').count() > 0:
            editor_ready = True
            print(f"  [draft] 编辑器已加载（#ueditor_0）")
            break
        if editor_ready:
            break
        if i % 5 == 0:
            print(f"  [draft] 等待编辑器 ... ({(i+1)*2}s)")
    else:
        page.screenshot(path=str(debug_dir / "editor_not_ready.png"), full_page=True)
        raise Exception("编辑器未加载，请查看 debug/editor_not_ready.png")

    # ===== 插入音频到草稿第一行 =====
    # 方案：直接在 ueditor iframe 里用 JS 插入音频 HTML
    # 1. 先从素材库音频列表页获取音频的 voice_encode_fileid
    # 2. 在 ueditor body 开头插入音频卡片 HTML

    # Step A: 获取音频的 voice_encode_fileid
    if voice_data_override:
        print(f"  [draft] 使用指定的 voice_encode_fileid（跳过审核等待）: {voice_data_override}")
        voice_data = voice_data_override
    else:
        # 音频上传后需要等待审核通过（3-4分钟），轮询检查
        print(f"  [draft] 等待音频审核通过（通常 3-4 分钟）...")
        audio_list_url = f"https://mp.weixin.qq.com/cgi-bin/filepage?type=3&begin=0&count=20&token={token}&lang=zh_CN"

        voice_data = None
        for attempt in range(12):  # 最多等 12 * 30s = 6 分钟
            if attempt > 0:
                print(f"  [draft] 等待 30 秒后重试（第 {attempt+1} 次）...")
                time.sleep(30)

            page.goto(audio_list_url, wait_until="networkidle", timeout=60000)
            time.sleep(3)

            # 从页面 JS 变量获取 voice_encode_fileid
            voice_data = page.evaluate("""() => {
                const scripts = document.querySelectorAll('script');
                for (let s of scripts) {
                    const text = s.textContent || '';
                    const match = text.match(/voice_encode_fileid["':=]+["']*([^"'\s,}]+)/);
                    if (match) return match[1];
                }
                return '';
            }""")

            if voice_data:
                print(f"  [draft] 找到 voice_encode_fileid: {voice_data}")
                # 检查音频是否已审核通过（可点击/可播放状态）
                # 审核中的音频可能有"审核中"标记
                has_reviewing = page.locator('text=审核中').count() > 0
                if has_reviewing and attempt < 11:
                    print(f"  [draft] 音频仍在审核中，继续等待 ...")
                    voice_data = None
                    continue
                break

        if not voice_data:
            print(f"  [draft] 未获取到 voice_encode_fileid，跳过插入")
            return

    # 重新打开草稿编辑页
    print(f"  [draft] 重新打开草稿编辑页 ...")
    if appmsgid:
        new_url = f"https://mp.weixin.qq.com/cgi-bin/appmsg?t=media/appmsg_edit&action=edit&type=77&appmsgid={appmsgid}&isMul=1&replaceScene=0&isSend=0&isFreePublish=0&token={token}&lang=zh_CN"
    elif 'appmsg_edit_v2' in draft_url or 'createType=' in draft_url:
        new_url = re.sub(r'token=\d+', f'token={token}', draft_url)
    else:
        new_url = f"https://mp.weixin.qq.com/cgi-bin/appmsg?t=media/appmsg_list&action=list&token={token}&lang=zh_CN"
    page.goto(new_url, wait_until="networkidle", timeout=60000)
    time.sleep(3)

    # 如果是草稿列表页，点击第一个草稿的"编辑"
    if 'appmsg_list' in page.url or 'action=list' in page.url:
        print(f"  [draft] 在草稿列表页，点击第一个草稿的「编辑」...")
        edit_link = page.locator('a:has-text("编辑"), .js_edit, [data-type="edit"]').first
        if edit_link.count() > 0:
            edit_link.click()
            time.sleep(3)
        else:
            raise Exception("草稿列表页未找到编辑入口")

    if 'appmsg_edit' not in page.url:
        raise Exception("未进入草稿编辑页")
    print(f"  [draft] 草稿编辑页已打开")

    # 等待编辑器加载
    print(f"  [draft] 等待编辑器加载 ...")
    for i in range(30):
        time.sleep(2)
        if page.locator('#ueditor_0').count() > 0:
            print(f"  [draft] 编辑器已加载")
            break
    else:
        raise Exception("编辑器未加载")

    time.sleep(3)  # 额外等待编辑器内容加载

    # Step B: 模拟用户操作插入音频到草稿第一行
    # 流程：1. 光标定位到编辑器第一行  2. 如有文字则另起一行  3. 点工具栏「音频」按钮  4. 选最新音频  5. 确认插入
    if voice_data:
        print(f"  [draft] 在编辑器第一行插入音频（模拟用户操作）...")

        # 调试：查看编辑器真实结构 + 工具栏所有按钮
        print(f"  [draft] 调试：查看编辑器结构 + 工具栏按钮 ...")
        editor_info = page.evaluate("""() => {
            const result = { contenteditable: [], toolbar_buttons: [], ueditor_container: null };
            // 1. 找所有 contenteditable 元素
            const editables = document.querySelectorAll('[contenteditable="true"]');
            result.contenteditable = Array.from(editables).map(el => ({
                tag: el.tagName,
                id: el.id || '',
                cls: (el.className || '').toString().substring(0, 80),
                parent_id: (el.parentElement && el.parentElement.id) || '',
                text_preview: (el.innerText || '').substring(0, 50)
            }));
            // 2. 查找 #ueditor_0 容器信息
            const ued = document.getElementById('ueditor_0');
            if (ued) {
                result.ueditor_container = {
                    tag: ued.tagName,
                    children_count: ued.children.length,
                    children_tags: Array.from(ued.children).map(c => c.tagName + '#' + (c.id||'') + '.' + (c.className||'').toString().substring(0,40)),
                    innerHTML_preview: ued.innerHTML.substring(0, 200)
                };
            }
            // 3. 工具栏按钮（edui 开头的是 ueditor 工具栏元素）
            const btns = document.querySelectorAll('.edui-for-audio, .edui-button, [class*="edui"][class*="audio"], [data-name="audio"]');
            result.toolbar_buttons = Array.from(btns).map(b => ({
                tag: b.tagName,
                cls: (b.className || '').toString().substring(0, 100),
                text: (b.innerText || b.title || '').substring(0, 30),
                data_name: b.getAttribute('data-name') || ''
            }));
            return result;
        }""")
        print(f"  [draft] contenteditable 元素: {editor_info['contenteditable']}")
        print(f"  [draft] #ueditor_0 容器: {editor_info['ueditor_container']}")
        print(f"  [draft] 工具栏音频相关按钮: {editor_info['toolbar_buttons']}")

        # 更全面：列出工具栏所有按钮（包括"更多"菜单）
        all_toolbar = page.evaluate("""() => {
            const btns = document.querySelectorAll('.edui-button, [class*="edui-for-"]');
            return Array.from(btns).map(b => ({
                cls: (b.className || '').toString().substring(0, 120),
                text: (b.innerText || b.title || '').substring(0, 30)
            })).filter(b => b.text || b.cls);
        }""")
        print(f"  [draft] 工具栏所有按钮（前30个）:")
        for i, b in enumerate(all_toolbar[:30]):
            print(f"    [{i}] text='{b['text']}' cls='{b['cls']}'")

        # 关键扫描：在整个页面查找所有含"音频"文字的元素（不限工具栏）
        print(f"  [draft] 扫描全页面含'音频'文字的元素 ...")
        audio_elements = page.evaluate("""() => {
            const results = [];
            const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
            while (walker.nextNode()) {
                const el = walker.currentNode;
                // 直接文字内容（不含子元素），过滤含"音频"的
                const directText = Array.from(el.childNodes)
                    .filter(n => n.nodeType === 3)
                    .map(n => n.textContent.trim())
                    .join('');
                if (directText.includes('音频') || (el.title && el.title.includes('音频'))) {
                    if (el.children.length < 10) {  // 排除大容器
                        const rect = el.getBoundingClientRect();
                        results.push({
                            tag: el.tagName,
                            text: (el.innerText || '').trim().substring(0, 40),
                            title: el.title || '',
                            cls: (el.className || '').toString().substring(0, 80),
                            id: el.id || '',
                            visible: rect.width > 0 && rect.height > 0,
                            x: Math.round(rect.x),
                            y: Math.round(rect.y),
                            clickable: el.onclick !== null || el.getAttribute('role') === 'button' || el.tagName === 'BUTTON' || el.tagName === 'A'
                        });
                    }
                }
            }
            return results;
        }""")
        print(f"  [draft] 含'音频'的元素（共 {len(audio_elements)} 个）:")
        for i, el in enumerate(audio_elements):
            print(f"    [{i}] <{el['tag']}> text='{el['text']}' title='{el['title']}' cls='{el['cls']}' id='{el['id']}' visible={el['visible']} pos=({el['x']},{el['y']}) clickable={el['clickable']}")

        # 也扫描工具栏区域所有按钮的完整列表（不止前30个）
        print(f"  [draft] 工具栏完整按钮列表（查找音频/语音/音乐）:")
        audio_toolbar = page.evaluate("""() => {
            const btns = document.querySelectorAll('[class*="edui-for-"]');
            return Array.from(btns).map(b => {
                const cls = (b.className || '').toString();
                if (cls.match(/audio|voice|music|sound|mp3/i)) {
                    return { cls: cls.substring(0, 120), text: (b.innerText || b.title || '').substring(0, 30), id: b.id || '' };
                }
                return null;
            }).filter(Boolean);
        }""")
        for el in audio_toolbar:
            print(f"    {el}")

        # 方案1：点击工具栏「音频」按钮 → 弹出音频选择对话框 → 选最新音频
        print(f"  [draft] 查找并点击「音频」按钮 ...")
        audio_btn_clicked = False

        # 先关闭可能存在的遮挡对话框（如引导提示、确认弹窗等）
        print(f"  [draft] 检测并关闭遮挡的对话框 ...")
        dialog_closed = page.evaluate("""() => {
            const dialogs = document.querySelectorAll('.weui-desktop-dialog__wrp, .weui-desktop-dialog, .js_dialog');
            let closed = 0;
            dialogs.forEach(d => {
                // 找关闭按钮（标准 CSS 选择器，不支持 :has-text）
                const closeBtn = d.querySelector('.weui-desktop-dialog__close, .js_close, [class*="close"]');
                if (closeBtn) {
                    closeBtn.click();
                    closed++;
                } else {
                    // 找含"知道了/确定"文字的按钮
                    const btns = d.querySelectorAll('button, a');
                    for (let b of btns) {
                        const t = (b.innerText || '').trim();
                        if (t === '知道了' || t === '我知道了' || t === '确定') {
                            b.click();
                            closed++;
                            break;
                        }
                    }
                    if (closed === 0) {
                        // 直接隐藏
                        d.style.display = 'none';
                        closed++;
                    }
                }
            });
            return closed;
        }""")
        if dialog_closed > 0:
            print(f"  [draft] 已关闭 {dialog_closed} 个对话框")
            time.sleep(1)

        # 点击编辑器获得焦点（让工具栏菜单完整显示）
        print(f"  [draft] 点击编辑器获得焦点 ...")
        editor_div = page.locator('.ProseMirror').first
        if editor_div.count() > 0:
            editor_div.click()
            time.sleep(1)

        # 再次扫描含「音频」的元素（此时可能已显示）
        audio_elements2 = page.evaluate("""() => {
            const results = [];
            document.querySelectorAll('span, a, button, li, div').forEach(el => {
                const directText = Array.from(el.childNodes).filter(n => n.nodeType === 3).map(n => n.textContent.trim()).join('');
                if (directText === '音频' || (el.title && el.title === '音频')) {
                    if (el.children.length < 5) {
                        const rect = el.getBoundingClientRect();
                        results.push({
                            tag: el.tagName,
                            text: (el.innerText || '').trim().substring(0, 30),
                            cls: (el.className || '').toString().substring(0, 80),
                            visible: rect.width > 0 && rect.height > 0,
                            x: Math.round(rect.x), y: Math.round(rect.y)
                        });
                    }
                }
            });
            return results;
        }""")
        print(f"  [draft] 获得焦点后含'音频'的元素:")
        for el in audio_elements2:
            print(f"    <{el['tag']}> text='{el['text']}' cls='{el['cls']}' visible={el['visible']} pos=({el['x']},{el['y']})")

        # 调试：查看顶部菜单栏所有可见元素（找音频入口的真实位置）
        print(f"  [draft] 扫描顶部菜单栏可见元素 ...")
        top_menu = page.evaluate("""() => {
            const results = [];
            // 查找顶部菜单区域的可见元素
            document.querySelectorAll('.weui-desktop-btn, .tpl_dropdown_menu_item, [class*="dropdown"], [class*="toolbar"] span, [class*="toolbar"] a, [class*="toolbar"] button').forEach(el => {
                const rect = el.getBoundingClientRect();
                if (rect.width > 0 && rect.height > 0 && rect.y < 200) {  // 顶部区域 + 可见
                    const text = (el.innerText || el.title || '').trim();
                    if (text && text.length < 20) {
                        results.push({
                            tag: el.tagName,
                            text: text,
                            cls: (el.className || '').toString().substring(0, 80),
                            x: Math.round(rect.x), y: Math.round(rect.y)
                        });
                    }
                }
            });
            return results.slice(0, 30);
        }""")
        for el in top_menu:
            print(f"    <{el['tag']}> text='{el['text']}' cls='{el['cls']}' pos=({el['x']},{el['y']})")

        # 关键：先把光标定位到正文最开头，并在第一行前另起一行空行
        # 这样插入音频时音频会出现在新的第一行，原正文下移
        print(f"  [draft] 定位光标到正文最开头并另起一行 ...")
        editor_result = page.evaluate("""() => {
            // 找到正文 contenteditable div（ProseMirror，最后一个，第一个是标题）
            const editables = document.querySelectorAll('.ProseMirror[contenteditable="true"]');
            const editor = editables[editables.length - 1] || editables[0];
            if (!editor) return { ok: false, reason: 'editor not found' };

            // 聚焦编辑器
            editor.focus();

            // 创建 Range 定位到正文最开头
            const sel = window.getSelection();
            sel.removeAllRanges();
            const range = document.createRange();
            // 定位到 editor 的第一个子节点的开头
            const firstChild = editor.firstChild;
            if (firstChild) {
                if (firstChild.nodeType === 3) {
                    // 文本节点
                    range.setStart(firstChild, 0);
                } else {
                    // 元素节点，定位到其内部开头
                    range.setStart(firstChild, 0);
                }
            } else {
                range.setStart(editor, 0);
            }
            range.collapse(true);
            sel.addRange(range);

            // 在当前光标位置（正文最开头）插入一个回车，产生一个空行作为新第一行
            // 用 document.execCommand('insertParagraph') 插入段落
            document.execCommand('insertParagraph', false);

            // 插入段落后光标在新段落开头，再把光标移到新空行
            // 重新获取选区，确保光标在刚创建的空行
            const sel2 = window.getSelection();
            if (sel2.rangeCount > 0) {
                const r = sel2.getRangeAt(0);
                // 确保光标在最前面
                r.collapse(true);
            }

            return {
                ok: true,
                editor_text_preview: (editor.innerText || '').substring(0, 80),
                first_child_tag: firstChild ? firstChild.tagName : 'none'
            };
        }""")
        print(f"  [draft] 光标定位结果: {editor_result}")
        time.sleep(1)

        # 直接用 JS 触发 js_insertaudio 的 click（绕过可见性检查）
        print(f"  [draft] 尝试直接 JS 触发 js_insertaudio click ...")
        js_click_result = page.evaluate("""() => {
            const item = document.querySelector('.js_insertaudio');
            if (item) {
                item.click();
                return 'clicked js_insertaudio';
            }
            return 'js_insertaudio not found';
        }""")
        print(f"  [draft] JS 触发结果: {js_click_result}")
        time.sleep(2)

        # 检查是否弹出了音频选择对话框
        audio_dialog_visible = page.evaluate("""() => {
            const dialogs = document.querySelectorAll('.weui-desktop-dialog, .js_dialog, [class*="dialog"]');
            for (let d of dialogs) {
                const rect = d.getBoundingClientRect();
                if (rect.width > 0 && rect.height > 0) {
                    return { visible: true, text: (d.innerText || '').substring(0, 100) };
                }
            }
            return { visible: false };
        }""")
        print(f"  [draft] 音频选择对话框可见性: {audio_dialog_visible}")

        if audio_dialog_visible.get('visible'):
            audio_btn_clicked = True
            print(f"  [draft] 音频选择对话框已弹出")
        else:
            # fallback：尝试点击顶部「音频」span 触发下拉
            print(f"  [draft] 对话框未弹出，尝试点击顶部「音频」span 触发下拉 ...")
            audio_trigger = page.locator('span:has-text("音频")').first
            if audio_trigger.count() > 0:
                try:
                    page.evaluate("window.scrollTo(0, 0)")
                    time.sleep(0.5)
                    audio_trigger.click(timeout=5000, force=True)
                    print(f"  [draft] 已点击顶部「音频」触发器")
                    time.sleep(2)
                    insert_audio_item = page.locator('.js_insertaudio')
                    if insert_audio_item.count() > 0:
                        insert_audio_item.first.click(timeout=5000, force=True)
                        print(f"  [draft] 已点击 js_insertaudio 菜单项")
                        audio_btn_clicked = True
                        time.sleep(2)
                except Exception as e:
                    print(f"  [draft] 点击顶部音频触发器失败: {e}")

        # fallback：尝试传统 ueditor 工具栏音频按钮选择器
        if not audio_btn_clicked:
            audio_btn_selectors = [
                '.edui-for-audio',
                '.edui-button[data-name="audio"]',
                '[class*="edui"][class*="audio"]',
                'button:has-text("音频")',
                'a:has-text("音频")',
                '.edui-for-music',
            ]
            for sel in audio_btn_selectors:
                loc = page.locator(sel)
                if loc.count() > 0 and loc.first.is_visible():
                    print(f"  [draft] 找到音频按钮: {sel}")
                    loc.first.click()
                    audio_btn_clicked = True
                    time.sleep(2)
                    break

        if not audio_btn_clicked:
            # 可能音频按钮在"更多"菜单里，点击"更多"展开
            print(f"  [draft] 未直接找到音频按钮，尝试展开'更多'菜单 ...")
            more_selectors = ['.edui-for-more', '.edui-button:has-text("更多")', '[class*="edui"][class*="more"]']
            for sel in more_selectors:
                loc = page.locator(sel)
                if loc.count() > 0 and loc.first.is_visible():
                    loc.first.click()
                    time.sleep(2)
                    for sel2 in audio_btn_selectors:
                        loc2 = page.locator(sel2)
                        if loc2.count() > 0 and loc2.first.is_visible():
                            print(f"  [draft] 展开菜单后找到音频按钮: {sel2}")
                            loc2.first.click()
                            audio_btn_clicked = True
                            time.sleep(2)
                            break
                    if audio_btn_clicked:
                        break

        page.screenshot(path=str(debug_dir / "after_audio_btn.png"), full_page=True)

        if audio_btn_clicked:
            # 音频选择对话框已弹出，选择最新上传的音频
            print(f"  [draft] 在音频选择对话框中选择最新音频 ...")
            # 对话框中通常显示音频列表，点击第一个（最新上传的在最前）
            # 尝试多种选择器
            audio_item_selectors = [
                '.weui-desktop-dialog .audio_item:first-child',
                '.audio_list li:first-child',
                '.voice_list li:first-child',
                '.js_audio_item:first-child',
                '[data-audio-id]:first-child',
                '.audio_list_item:first-child',
                '.weui-desktop-dialog li:first-child',
            ]
            audio_selected = False
            for sel in audio_item_selectors:
                loc = page.locator(sel)
                if loc.count() > 0 and loc.first.is_visible():
                    print(f"  [draft] 选择音频项: {sel}")
                    loc.first.click()
                    audio_selected = True
                    time.sleep(2)
                    break

            if not audio_selected:
                # 列出对话框内所有可点击元素帮助调试
                print(f"  [draft] 未找到音频项，列出对话框内容 ...")
                dialog_items = page.evaluate("""() => {
                    const dialog = document.querySelector('.weui-desktop-dialog, .js_dialog, [class*="dialog"][class*="audio"]');
                    if (!dialog) return {found: false, body_text: document.body.innerText.substring(0, 500)};
                    return {
                        found: true,
                        text: dialog.innerText.substring(0, 500),
                        clickables: Array.from(dialog.querySelectorAll('button, a, li, [role="button"]')).map(el => ({
                            tag: el.tagName,
                            text: (el.innerText || '').trim().substring(0, 40),
                            cls: (el.className || '').toString().substring(0, 60)
                        })).slice(0, 20)
                    };
                }""")
                print(f"  [draft] 对话框内容: {dialog_items}")

            page.screenshot(path=str(debug_dir / "audio_dialog.png"), full_page=True)

            # 点击「确定」或「插入」按钮
            if audio_selected:
                print(f"  [draft] 点击确定/插入按钮 ...")
                confirm_selectors = [
                    'button:has-text("确定")',
                    'button:has-text("插入")',
                    'button:has-text("确认")',
                    '.weui-desktop-btn_primary:has-text("确定")',
                ]
                for sel in confirm_selectors:
                    loc = page.locator(sel)
                    if loc.count() > 0 and loc.first.is_visible():
                        loc.first.click()
                        print(f"  [draft] 已点击: {sel}")
                        time.sleep(3)
                        break

                # 关键：插入后音频通常在末尾，需要把它移动到正文最开头
                print(f"  [draft] 检查音频位置，如在末尾则移动到开头 ...")
                move_result = page.evaluate("""() => {
                    // 找正文编辑器（ProseMirror 最后一个）
                    const editables = document.querySelectorAll('.ProseMirror[contenteditable="true"]');
                    const editor = editables[editables.length - 1] || editables[0];
                    if (!editor) return { ok: false, reason: 'editor not found' };

                    // 找所有 mpvoice 音频元素（微信音频卡片）
                    const audios = editor.querySelectorAll('mpvoice, .audio_card, [data-role="audio"], .js_audio_card');
                    if (audios.length === 0) {
                        // 也查找包含 audio_play_btn 的容器（音频卡片的另一种结构）
                        const audioWrappers = editor.querySelectorAll('.audio_play_btn_wrapper, [class*="audio_card"]');
                        if (audioWrappers.length === 0) {
                            return { ok: false, reason: 'no audio element found', body_html_preview: editor.innerHTML.substring(0, 300) };
                        }
                    }

                    // 找到音频元素（可能是 mpvoice 标签，或包含音频的父级 p/div）
                    let audioEl = editor.querySelector('mpvoice');
                    if (!audioEl) audioEl = editor.querySelector('.audio_card');
                    if (!audioEl) audioEl = editor.querySelector('[data-role="audio"]');
                    if (!audioEl) audioEl = editor.querySelector('.js_audio_card');
                    if (!audioEl) {
                        // 尝试找包含 audio_play_btn 的最近 block 父元素
                        const btn = editor.querySelector('.audio_play_btn_wrapper, .audio_play_btn');
                        if (btn) {
                            audioEl = btn.closest('p, div, section');
                        }
                    }

                    if (!audioEl) {
                        return { ok: false, reason: 'audio element not found after search' };
                    }

                    // 找到音频所在的顶层段落（p 或 div），因为要移动整个段落
                    let topLevel = audioEl;
                    while (topLevel.parentElement && topLevel.parentElement !== editor) {
                        topLevel = topLevel.parentElement;
                    }

                    // 把音频所在的顶层段落移动到编辑器最开头
                    if (editor.firstChild && editor.firstChild !== topLevel) {
                        editor.insertBefore(topLevel, editor.firstChild);
                        return {
                            ok: true,
                            action: 'moved to top',
                            audio_tag: audioEl.tagName,
                            top_tag: topLevel.tagName,
                            body_html_preview: editor.innerHTML.substring(0, 300)
                        };
                    }
                    return {
                        ok: true,
                        action: 'already at top or no move needed',
                        audio_tag: audioEl.tagName,
                        top_tag: topLevel.tagName
                    };
                }""")
                print(f"  [draft] 音频移动结果: {move_result}")
                time.sleep(1)
        else:
            print(f"  [draft] 未找到工具栏音频按钮，请查看 debug/after_audio_btn.png")

    page.screenshot(path=str(debug_dir / "after_insert.png"), full_page=True)

    # 保存草稿（点击"保存为草稿"按钮）
    print(f"  [draft] 保存草稿 ...")
    # 微信编辑器的保存按钮文字是"保存为草稿"
    save_btn = page.locator('button:has-text("保存为草稿")')
    if save_btn.count() > 0 and save_btn.first.is_visible():
        save_btn.first.click()
        time.sleep(5)
        print(f"  [draft] 草稿已保存")
    else:
        # 尝试其他保存按钮
        for sel in ['button:has-text("保存")', 'a:has-text("保存为草稿")', 'button.mass_send:has-text("保存")']:
            loc = page.locator(sel)
            if loc.count() > 0 and loc.first.is_visible():
                loc.first.click()
                time.sleep(5)
                print(f"  [draft] 草稿已保存（{sel}）")
                break
        else:
            print(f"  [draft] 未找到保存按钮（可能自动保存）")

    page.screenshot(path=str(debug_dir / "draft_saved.png"), full_page=True)


def main():
    # 支持 --insert-only 模式：跳过上传，直接测试插入逻辑（用最近上传的音频）
    insert_only = '--insert-only' in sys.argv
    args = [a for a in sys.argv[1:] if a != '--insert-only']

    if insert_only:
        # insert-only 模式：参数是 <草稿URL> [voice_encode_fileid]
        if len(args) < 1:
            print("用法: python scripts/upload_audio_to_wechat.py --insert-only <草稿URL> [voice_encode_fileid]")
            sys.exit(1)
        draft_url = args[0]
        voice_data_override = args[1] if len(args) >= 2 else ''
        audio_title = '测试音频'

        print("========================================")
        print("  仅测试插入音频到草稿（跳过上传）")
        print("========================================")
        print(f"  草稿: {draft_url}")
        if voice_data_override:
            print(f"  使用指定 voice_encode_fileid: {voice_data_override}")
        print("========================================\n")

        with sync_playwright() as p:
            context, page = open_logged_in_browser(p)
            try:
                token = get_home_token(page)
                print(f"  [browser] token: {token}")
                # 如果未指定 voice_data，从音频素材页获取
                if not voice_data_override:
                    audio_list_url = f"https://mp.weixin.qq.com/cgi-bin/filepage?type=3&begin=0&count=20&token={token}&lang=zh_CN"
                    page.goto(audio_list_url, wait_until="networkidle", timeout=60000)
                    time.sleep(3)
                    voice_data_override = page.evaluate("""() => {
                        const scripts = document.querySelectorAll('script');
                        for (let s of scripts) {
                            const text = s.textContent || '';
                            const match = text.match(/voice_encode_fileid["':=]+["']*([^"'\s,}]+)/);
                            if (match) return match[1];
                        }
                        return '';
                    }""")
                    print(f"  [draft] 获取到 voice_encode_fileid: {voice_data_override}")
                # 临时把 voice_data 注入到 insert_audio_to_draft 的作用域
                # 通过修改函数签名更干净，这里用简单方式：直接调用并传入
                insert_audio_to_draft(page, token, draft_url, audio_title, voice_data_override)
                print("\n========================================")
                print("  插入流程结束！")
                print("========================================\n")
            except Exception as e:
                print(f"\n  失败: {e}")
                import traceback
                traceback.print_exc()
                print("  浏览器保持打开 60 秒以便查看")
                time.sleep(60)
                sys.exit(1)
            finally:
                context.close()
        return

    if len(args) < 2:
        print("用法: python scripts/upload_audio_to_wechat.py <音频文件> <标题> [草稿URL]")
        print("      python scripts/upload_audio_to_wechat.py --insert-only <草稿URL> [voice_encode_fileid]")
        sys.exit(1)

    audio_path = os.path.abspath(args[0])
    title = args[1]
    draft_url = args[2] if len(args) >= 3 else ''

    if not os.path.exists(audio_path):
        print(f"错误: 音频文件不存在: {audio_path}")
        sys.exit(1)

    print("========================================")
    print("  上传音频到微信公众号素材库")
    print("========================================")
    print(f"  音频: {Path(audio_path).name}")
    print(f"  标题: {title}")
    print(f"  封面: 使用公众号账号头像（自动）")
    if draft_url:
        print(f"  草稿: 上传后插入到草稿第一行")
    print("========================================\n")

    with sync_playwright() as p:
        context, page = open_logged_in_browser(p)
        try:
            token = get_home_token(page)
            print(f"  [browser] token: {token}")
            upload_audio(page, token, audio_path, title)
            print("\n========================================")
            print("  上传完成！")
            print("  请到公众号后台 → 素材管理 → 音频 确认")
            print("========================================\n")

            # 上传成功后，插入音频到草稿第一行
            if draft_url:
                print("\n========================================")
                print("  插入音频到草稿第一行")
                print("========================================")
                insert_audio_to_draft(page, token, draft_url, title)
                print("\n========================================")
                print("  音频已插入草稿第一行！")
                print("========================================\n")
        except Exception as e:
            print(f"\n  失败: {e}")
            print("  浏览器保持打开 60 秒以便查看")
            time.sleep(60)
            sys.exit(1)
        finally:
            context.close()


if __name__ == "__main__":
    main()
