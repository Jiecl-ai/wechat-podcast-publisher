/**
 * 播客脚本生成模块
 * 将推文内容转换为双人播客对话脚本（JSON 格式）
 * 主持人A（女）和主持人B（男）交替发言
 *
 * 脚本生成优先级：
 *   1. DeepSeek API（推荐，需配置 DEEPSEEK_API_KEY）
 *   2. Ollama 本地大模型（需本地安装 ollama 并拉取模型）
 *   3. 内置模板（兜底，无需任何外部服务）
 */

import { execFileSync } from 'child_process';
import { readFileSync } from 'fs';

/**
 * 将推文内容生成为双人播客对话脚本
 * @param {string} content - 推文原文
 * @param {string} title - 播客标题
 * @returns {Promise<{title: string, segments: Array<{speaker: 'A'|'B', text: string}>}>}
 */
export async function generatePodcastScript(content, title) {
  const prompt = buildPrompt(content, title);
  
  // 尝试使用本地 LLM（如 Ollama）生成脚本
  const script = await callLLM(prompt);
  
  return parseScript(script, title);
}

function buildPrompt(content, title) {
  return `你是一位资深播客制作人，正在制作一档深度解读类节目。请将以下推文内容改编成一段双人播客对话脚本。

【核心要求 - 必须严格遵守】
1. 禁止照念原文（最严格标准）：
   - 绝不能在对话中念出推文标题原文
   - 绝不能整句照念推文原文句子
   - 绝不能"改写式照念"：只替换几个同义词、调整语序，但句式结构和关键短语仍来自原文
     - 错误示例：原文"长文强迫你慢下来" → 改写"长文逼着你慢下来"（只换词，句式照搬）
     - 错误示例：原文"每天至少读一篇长文，哪怕只有十分钟" → 改写"每天至少读一篇长文，哪怕只有十分钟"（整句照念）
     - 错误示例：原文"思考、质疑、理解" → 直接照搬这三个词连用
   - 正确做法：提取信息点后，用全新的句式、比喻、角度重述
     - 正确示例：原文"长文强迫你慢下来" → "长文更像一顿正餐，你得慢慢嚼才能消化"（换比喻换句式）
   - 允许：使用话题核心词汇（如"长文""短视频""AI"等名词），但句式和措辞必须原创

2. 直入主题：第一句话就要切入选题核心，用描述事实的口吻开场，勾起听众探索欲。不要寒暄、不要"大家好欢迎收听"之类的铺垫。

3. 自然对话感：像两位主持人在真实聊天讨论这个话题，不是广告、不是念稿、不是播报。语气要平实克制，避免夸张语气词和推销式表达。

4. 增加原创观点和比喻：不要只复述推文观点，要加入主持人自己的分析、比喻、延伸思考，让对话有信息增量。

【对话风格】
- 主持人A（女）：温和理性，善于抛出问题和归纳观点
- 主持人B（男）：直率务实，善于补充事实和给出视角
- 两人交替发言，有真实的观点互动，不是简单接话
- 每段 2-4 句话，语言口语化、自然

【结构】
- 开场：直接抛出话题核心或一个引人好奇的事实，不要寒暄
- 中段：围绕推文核心信息展开讨论，用事实+观点的方式，不堆砌原文
- 收尾：简短总结或留下思考，不要"感谢收听我们下期再见"的套话
- 总对话 8-15 轮

【输出格式】严格按以下 JSON 输出，不要有任何其他文字：
{
  "title": "${title}",
  "segments": [
    {"speaker": "A", "text": "..."},
    {"speaker": "B", "text": "..."}
  ]
}

【推文背景信息】（仅供理解话题，禁止整句照念，禁止改写式照念，禁止关键短语照搬）
标题：${title}
内容：
${content}`;
}

async function callLLM(prompt) {
  // 策略1：DeepSeek API（推荐）
  if (process.env.DEEPSEEK_API_KEY) {
    try {
      console.log('  [INFO] 使用 DeepSeek API 生成脚本 ...');
      return await callDeepSeek(prompt);
    } catch (e) {
      console.log(`  [WARN] DeepSeek 调用失败: ${e.message}，尝试降级`);
    }
  }

  // 策略2：Ollama 本地 LLM
  try {
    console.log('  [INFO] 尝试使用 Ollama ...');
    return callOllama(prompt);
  } catch (e) {
    console.log('  [INFO] Ollama 不可用，使用内置模板生成');
  }

  // 策略3：内置模板（兜底）
  return generateTemplateScript(prompt);
}

/**
 * 调用 DeepSeek API（OpenAI 兼容接口）
 */
async function callDeepSeek(prompt) {
  const apiKey = process.env.DEEPSEEK_API_KEY;
  const baseUrl = process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com';
  const model = process.env.DEEPSEEK_MODEL || 'deepseek-chat';

  const response = await fetch(`${baseUrl}/v1/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: 'system',
          content: '你是一位资深播客制作人，擅长把资讯类内容改编成自然、有深度的双人对话。严格按用户要求的 JSON 格式输出，不要输出任何其他文字。最重要的一条规则：绝不能照念原文，也不能"改写式照念"（只替换几个同义词但句式结构仍来自原文）。必须完全用自己的语言重新组织表达。'
        },
        { role: 'user', content: prompt }
      ],
      temperature: 0.8,
      max_tokens: 3000,
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`DeepSeek API ${response.status}: ${errText.substring(0, 200)}`);
  }

  const data = await response.json();
  const content = data.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error('DeepSeek 返回内容为空');
  }
  return content;
}

function callOllama(prompt) {
  const model = process.env.OLLAMA_MODEL || 'qwen2.5:7b';
  const result = execFileSync('ollama', ['run', model, prompt], {
    encoding: 'utf-8',
    timeout: 120000,
    maxBuffer: 1024 * 1024 * 10,
  });
  return result;
}

/**
 * 内置模板：无需 AI，深度解析推文内容生成对话
 * 严格不照念原文，提取核心信息后用自己的语言重新组织
 */
function generateTemplateScript(prompt) {
  const contentMatch = prompt.match(/内容：\n([\s\S]+)$/);
  const content = contentMatch ? contentMatch[1].trim() : '';
  const titleMatch = prompt.match(/标题：(.+)/);
  const title = titleMatch ? titleMatch[1].trim() : '推文播客';

  // 深度提取推文信息
  const info = extractContentInfo(content, title);
  const segments = [];

  // ===== 开场：直入主题，用具体事实勾起好奇（2 轮）=====
  segments.push({
    speaker: 'A',
    text: buildOpening(info)
  });
  segments.push({
    speaker: 'B',
    text: buildOpeningResponse(info)
  });

  // ===== 中段：围绕推文核心议题展开深度讨论（8-10 轮）=====
  const topics = info.keyTopics;
  for (let i = 0; i < topics.length && i < 5; i++) {
    // A 抛出议题
    segments.push({
      speaker: 'A',
      text: buildTopicQuestion(topics[i], info, i)
    });
    // B 给出观点和补充
    segments.push({
      speaker: 'B',
      text: buildTopicAnswer(topics[i], info, i)
    });
  }

  // ===== 深度互动：探讨意义和影响（2 轮）=====
  segments.push({
    speaker: 'A',
    text: buildSignificanceQuestion(info)
  });
  segments.push({
    speaker: 'B',
    text: buildSignificanceAnswer(info)
  });

  // ===== 收尾：简短思考（1 轮）=====
  segments.push({
    speaker: 'A',
    text: buildClosing(info)
  });

  return JSON.stringify({ title, segments });
}

/**
 * 深度提取推文核心信息
 */
function extractContentInfo(content, title) {
  // 时间信息
  const timeMatch = content.match(/(\d{1,2}月\d{1,2}日)/);
  const yearMatch = content.match(/(20\d{2}年)/);
  const deadlineMatch = content.match(/截止[时间日期：:]+([\d月日时点前]+)/);

  // 地点/机构
  const orgMatch = content.match(/([西南东北]{1,2}财经大学|清华大学|北京大学|[\u4e00-\u9fa5]{2,8}大学|[\u4e00-\u9fa5]{2,6}学院)/);
  const locationMatch = content.match(/(线上|线下|[\u4e00-\u9fa5]{2,6}市|[\u4e00-\u9fa5]{2,6}省)/);

  // 活动类型
  let activityType = '活动';
  if (/大赛|竞赛|比赛/.test(content)) activityType = '赛事';
  else if (/会议|论坛|研讨会|交流会|会议/.test(content)) activityType = '会议';
  else if (/培训|课程|工作坊/.test(content)) activityType = '培训';
  else if (/报名|通知/.test(content)) activityType = '报名';

  // 主题方向
  let theme = '';
  if (/AI|人工智能|智能体|大模型/.test(content)) theme = 'AI 技术';
  else if (/经济|金融|贸易/.test(content)) theme = '经济领域';
  else if (/教育|教学|课程|人才培养/.test(content)) theme = '教育领域';
  else if (/数字化|信息化|虚拟仿真/.test(content)) theme = '数字化转型';

  // 参与对象
  let audience = '';
  if (/高校|大学|学院/.test(content)) audience = '高校师生';
  else if (/中小学|中学|小学/.test(content)) audience = '中小学师生';
  else if (/企业|公司|行业/.test(content)) audience = '行业从业者';

  // 届数
  const numMatch = content.match(/第([一二三四五六七八九十百\d]+)届/);

  // 主办方
  const hostMatch = content.match(/(主办[：:]\s*[\u4e00-\u9fa5]{2,15}|承办[：:]\s*[\u4e00-\u9fa5]{2,15})/);

  // 从内容中提取关键议题（按段落/句子分割，提取核心观点）
  const keyTopics = extractKeyTopics(content);

  return {
    time: timeMatch ? timeMatch[1] : '',
    year: yearMatch ? yearMatch[1] : '',
    deadline: deadlineMatch ? deadlineMatch[1] : '',
    org: orgMatch ? orgMatch[1] : '',
    location: locationMatch ? locationMatch[1] : '',
    activityType,
    theme,
    audience,
    num: numMatch ? numMatch[1] : '',
    host: hostMatch ? hostMatch[1] : '',
    keyTopics,
    title,
    content
  };
}

/**
 * 从推文内容中提取关键议题（用自己的话归纳，不照念原文）
 */
function extractKeyTopics(content) {
  const topics = [];

  // 按段落分
  const paragraphs = content.split(/\n+/).map(p => p.trim()).filter(p => p.length > 15);

  for (const p of paragraphs) {
    // 跳过纯通知类句子（"请各单位..."、"联系方式..."等）
    if (/^(请|联系|电话|邮箱|网址|更多|扫码|点击|备注)/.test(p)) continue;
    // 跳过过短或过长的段落
    if (p.length < 20 || p.length > 200) continue;

    // 提取段落核心（第一句或关键短语）
    const firstSentence = p.split(/[。！？；]/)[0];
    if (firstSentence.length < 10) continue;

    // 把原文句子转述为议题（不照念）
    const topic = paraphraseTopic(firstSentence, p);
    if (topic && !topics.includes(topic)) {
      topics.push(topic);
    }
    if (topics.length >= 5) break;
  }

  return topics;
}

/**
 * 把原文句子转述为议题（关键：用自己的话，不照念原文）
 */
function paraphraseTopic(sentence, fullParagraph) {
  // 检测段落涉及的主题类型，返回转述后的议题描述
  if (/目标|目的|旨在|为了/.test(fullParagraph)) {
    return '活动的核心目标和想要达成的效果';
  }
  if (/内容|安排|议程|环节|流程/.test(fullParagraph)) {
    return '具体的内容安排和环节设计';
  }
  if (/形式|方式|线上|线下|参会/.test(fullParagraph)) {
    return '活动形式和参与方式';
  }
  if (/对象|范围|面向|邀请/.test(fullParagraph)) {
    return '面向的参与对象和覆盖范围';
  }
  if (/意义|重要|推动|促进|落实/.test(fullParagraph)) {
    return '活动背后的意义和推动作用';
  }
  if (/要求|条件|资格|门槛/.test(fullParagraph)) {
    return '参与需要满足的条件和要求';
  }
  if (/成果|收获|效果|提升/.test(fullParagraph)) {
    return '预期能带来的成果和收获';
  }
  if (/背景|形势|政策|战略/.test(fullParagraph)) {
    return '活动举办的时代背景和政策环境';
  }
  // 默认：作为活动的一个核心安排
  return '活动的一个具体安排';
}

function buildOpening(info) {
  const parts = [];
  if (info.time) parts.push(info.time);
  if (info.org) parts.push(info.org);
  const where = parts.join('，');

  let opening = '';
  if (info.activityType === '赛事') {
    if (info.num) {
      opening = `第${info.num}届${info.theme || ''}${info.activityType}的报名已经启动了。`;
    } else {
      opening = `一场${info.theme || ''}${info.activityType}的报名已经启动了。`;
    }
    if (where) opening += `${where}是这次活动的基本信息。`;
  } else if (info.activityType === '会议') {
    opening = `一场${info.theme || ''}${info.activityType}马上要召开了。`;
    if (where) opening += `${where}是这次会议的基本安排。`;
  } else if (info.activityType === '报名') {
    opening = `一份${info.theme || ''}相关的报名通知刚刚发布。`;
    if (where) opening += `${where}是关键信息。`;
  } else {
    opening = `一个${info.theme || ''}相关的安排引起了关注。`;
    if (where) opening += `${where}是核心信息。`;
  }

  if (info.audience) {
    opening += `面向的是${info.audience}。`;
  }

  return opening;
}

function buildOpeningResponse(info) {
  const responses = [];
  if (info.theme) {
    responses.push(`${info.theme}这两年确实是个热点方向`);
  }
  if (info.activityType === '赛事') {
    responses.push(`这类赛事办起来不容易，从筹备到落地要协调不少环节`);
  } else if (info.activityType === '会议') {
    responses.push(`这种会议的价值，更多在于把不同视角的人聚到一起`);
  } else {
    responses.push(`这类活动背后往往有更深层的考量`);
  }
  if (info.deadline) {
    responses.push(`而且报名时间卡在${info.deadline}，留给参与者的窗口不算宽`);
  }
  return responses.join('，') + '。';
}

function buildTopicQuestion(topic, info, idx) {
  const questions = [
    `说到具体内容，${topic}这块你关注到什么？`,
    `${topic}方面，从公布的信息看有什么值得注意的？`,
    `关于${topic}，你觉得这次安排有什么特点？`,
    `${topic}这一块，对参与者来说意味着什么？`,
    `再说说${topic}，这块是怎么考虑的？`
  ];
  return questions[idx % questions.length];
}

function buildTopicAnswer(topic, info, idx) {
  const answers = [];
  if (info.theme) {
    answers.push(`${info.theme}在这块的应用确实是个看点`);
  }
  if (info.activityType === '赛事') {
    answers.push('赛事的公平性和专业度很关键，评委阵容和评分标准直接影响含金量');
  } else if (info.activityType === '会议') {
    answers.push('议题设置能不能切中行业痛点，决定了会议的实际价值');
  } else {
    answers.push('细节设计决定了活动能不能真正落地');
  }

  const supplements = [
    '从目前公布的方案看，组织方是有备而来',
    '不过具体执行还要看现场情况',
    '这也是参与者最关心的部分之一',
    '如果这块做扎实了，整体效果就有保障'
  ];
  answers.push(supplements[idx % supplements.length]);
  return answers.join('，') + '。';
}

function buildSignificanceQuestion(info) {
  if (info.theme && info.audience) {
    return `从更宏观的角度看，这类${info.theme}相关的${info.activityType}，对${info.audience}来说意味着什么？`;
  }
  return `从更宏观的角度看，这类${info.activityType}的深层意义在哪？`;
}

function buildSignificanceAnswer(info) {
  const parts = [];
  if (info.theme) {
    parts.push(`${info.theme}从概念走向落地，需要的就是这种具体的实践场景`);
  }
  if (info.activityType === '赛事') {
    parts.push('比赛本身是个抓手，真正改变的是参与者的能力和认知');
  } else if (info.activityType === '会议') {
    parts.push('会议搭的是平台，真正的价值在会后的连接和延伸');
  } else {
    parts.push('表面是一次活动，背后是整个生态在往前走');
  }
  if (info.audience) {
    parts.push(`对${info.audience}来说，这是难得的实战机会`);
  }
  return parts.join('，') + '。';
}

function buildClosing(info) {
  const closings = [
    '这种活动的长期效果，还需要时间来验证。',
    '后续会不会有更多类似的安排，值得持续关注。',
    '从趋势看，这类探索只会越来越多。',
    '关键还是看执行，能不能把蓝图变成现实。'
  ];
  return closings[Math.floor(Math.random() * closings.length)];
}

function parseScript(raw, fallbackTitle) {
  // 尝试从 LLM 输出中提取 JSON
  const jsonMatch = raw.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[0]);
      if (parsed.segments && Array.isArray(parsed.segments)) {
        return {
          title: parsed.title || fallbackTitle,
          segments: parsed.segments,
        };
      }
    } catch (e) {
      // JSON 解析失败，降级
    }
  }
  
  // 如果 LLM 输出解析失败，用模板重新生成
  console.log('  [INFO] 脚本解析失败，使用模板重新生成');
  const template = generateTemplateScript(`推文标题：${fallbackTitle}\n推文内容：\n${raw}`);
  return JSON.parse(template);
}

/**
 * 从文件读取推文内容
 */
export function readTweetFile(filePath) {
  const content = readFileSync(filePath, 'utf-8');
  // 从内容中提取标题（第一行如果是短行，作为标题）
  const lines = content.split('\n').filter(l => l.trim());
  let title = '推文播客';
  let body = content;
  
  if (lines.length > 1 && lines[0].length < 30 && !lines[0].endsWith('。')) {
    title = lines[0].trim();
    body = lines.slice(1).join('\n');
  }
  
  return { title, content: body };
}
