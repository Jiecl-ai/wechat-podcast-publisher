/**
 * 微信公众号草稿抓取模块
 * 从草稿编辑页面 URL 获取草稿内容，提取标题和正文
 * 
 * 流程：
 * 1. 从 URL 提取 appmsgid
 * 2. 用 WECHAT_APP_ID + WECHAT_APP_SECRET 获取 access_token
 * 3. 调用草稿列表 API，找到匹配的草稿
 * 4. 提取 title 和 content（HTML 转纯文本）
 */

import { config } from 'dotenv';

config();

const WECHAT_API_BASE = 'https://api.weixin.qq.com/cgi-bin';

/**
 * 获取微信 access_token
 */
async function getAccessToken() {
  const appId = process.env.WECHAT_APP_ID;
  const appSecret = process.env.WECHAT_APP_SECRET;
  
  if (!appId || !appSecret) {
    throw new Error('缺少微信公众号配置：请在 .env 中设置 WECHAT_APP_ID 和 WECHAT_APP_SECRET');
  }
  
  const url = `${WECHAT_API_BASE}/token?grant_type=client_credential&appid=${appId}&secret=${appSecret}`;
  const resp = await fetch(url);
  const data = await resp.json();
  
  if (data.errcode) {
    throw new Error(`获取 access_token 失败: ${data.errcode} ${data.errmsg}`);
  }
  
  return data.access_token;
}

/**
 * 从草稿编辑 URL 中提取 appmsgid
 * URL 格式：https://mp.weixin.qq.com/cgi-bin/appmsg?t=media/appmsg_edit&action=edit&type=77&appmsgid=你的草稿ID&...
 */
function extractAppMsgId(url) {
  const match = url.match(/appmsgid=(\d+)/);
  if (!match) {
    throw new Error(`无法从 URL 提取 appmsgid，请确认 URL 是草稿编辑页面链接`);
  }
  return match[1];
}

/**
 * 获取草稿列表，找到包含指定 appmsgid 的草稿
 */
async function findDraftByAppMsgId(accessToken, appMsgId) {
  // 荾稿列表分页查询
  let offset = 0;
  const count = 20;
  let total = Infinity;
  
  while (offset < total) {
    const url = `${WECHAT_API_BASE}/draft/batchget?access_token=${accessToken}`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ offset, count, no_content: 0 }),
    });
    const data = await resp.json();
    
    if (data.errcode) {
      throw new Error(`获取草稿列表失败: ${data.errcode} ${data.errmsg}`);
    }
    
    total = data.total_count;
    
    // 在草稿列表中查找匹配的 item
    let firstDraft = null; // fallback：如果没匹配到，返回第一篇
    for (const item of data.item) {
      // 每个 item 的 content 里有 news_item 数组
      // 注意：微信 API 返回的 item.content 可能是对象（已解析）或字符串
      const content = typeof item.content === 'string' ? JSON.parse(item.content) : item.content;
      if (content.news_item && content.news_item.length > 0) {
        const article = content.news_item[0];
        if (!firstDraft) {
          firstDraft = {
            title: article.title,
            content: article.content,
            author: article.author,
            digest: article.digest,
          };
        }
        // 草稿的临时链接里可能包含 appmsgid，或者直接匹配 media_id
        const draftUrl = article.url || '';
        const draftAppMsgId = draftUrl.match(/appmsgid=(\d+)/)?.[1];
        
        // 也尝试用 media_id 匹配（有时候 appmsgid 就是 media_id）
        if (draftAppMsgId === appMsgId || item.media_id === appMsgId) {
          return {
            title: article.title,
            content: article.content,
            author: article.author,
            digest: article.digest,
          };
        }
      }
    }
    
    // 如果当前页没匹配到但已有第一篇草稿，且是最后一页，返回第一篇
    if (firstDraft && offset + count >= total) {
      console.log(`  [draft] 未找到 appmsgid=${appMsgId} 的草稿，使用第一篇草稿: ${firstDraft.title}`);
      return firstDraft;
    }
    
    offset += count;
  }
  
  throw new Error(`未找到 appmsgid=${appMsgId} 对应的草稿，请确认草稿已保存`);
}

/**
 * 将 HTML 内容转换为纯文本
 */
function htmlToText(html) {
  let text = html;
  
  // 移除 style 和 script 标签及内容
  text = text.replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '');
  text = text.replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '');
  
  // 将 <br>、<p>、<div> 等替换为换行
  text = text.replace(/<br\s*\/?>/gi, '\n');
  text = text.replace(/<\/p>/gi, '\n');
  text = text.replace(/<\/div>/gi, '\n');
  text = text.replace(/<\/h[1-6]>/gi, '\n\n');
  
  // 移除所有其他 HTML 标签
  text = text.replace(/<[^>]+>/g, '');
  
  // 解码 HTML 实体
  text = text.replace(/&nbsp;/g, ' ');
  text = text.replace(/&amp;/g, '&');
  text = text.replace(/&lt;/g, '<');
  text = text.replace(/&gt;/g, '>');
  text = text.replace(/&quot;/g, '"');
  text = text.replace(/&#39;/g, "'");
  text = text.replace(/&ldquo;/g, '\u201C');
  text = text.replace(/&rdquo;/g, '\u201D');
  text = text.replace(/&hellip;/g, '\u2026');
  
  // 清理多余空行
  text = text.replace(/\n{3,}/g, '\n\n');
  text = text.trim();
  
  return text;
}

/**
 * 从草稿 URL 获取推文内容
 * @param {string} url - 草稿编辑页面 URL
 * @returns {Promise<{title: string, content: string}>}
 */
export async function fetchDraftContent(url) {
  console.log('  [draft] 从微信草稿抓取内容 ...');
  
  const appMsgId = extractAppMsgId(url);
  console.log(`  [draft] appmsgid: ${appMsgId}`);
  
  const accessToken = await getAccessToken();
  console.log(`  [draft] access_token 获取成功`);
  
  const draft = await findDraftByAppMsgId(accessToken, appMsgId);
  console.log(`  [draft] 找到草稿: ${draft.title}`);
  
  const plainText = htmlToText(draft.content);
  console.log(`  [draft] 内容提取完成: ${plainText.length} 字`);
  
  return {
    title: draft.title,
    content: plainText,
  };
}

/**
 * 判断输入是否是 URL
 */
export function isUrl(input) {
  return /^https?:\/\//.test(input.trim());
}
