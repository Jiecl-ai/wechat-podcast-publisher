/**
 * 在线音色选择服务
 *
 * 启动一个本地 HTTP 服务，弹出浏览器让用户在线试听并选择女声/男声，
 * 用户提交后脚本自动收到选择继续后续流程。
 *
 * 用法1（被 make_podcast.mjs 调用）：
 *   const { female, male } = await pickVoicesOnline({
 *     testText: '一段示例文本',   // 用什么文本合成试听样本（建议用本次播客的第一句话）
 *     workspaceDir: 'xxx',       // 试听样本生成目录
 *   });
 *
 * 用法2（独立运行，复用已有样本文件，不重新合成）：
 *   node scripts/voice_picker_online.mjs [--samples-dir=路径] [--port=8790]
 *
 *   默认 samples-dir 为 examples/test-online-voice/workspace/voice-samples
 *   提交选择后，结果会写入 samples-dir/.selected-voices.json 供读取
 */

import WebSocket from 'ws';
import { writeFile, mkdir } from 'fs/promises';
import { existsSync } from 'fs';
import { createServer } from 'http';
import { join, dirname } from 'path';
import { randomUUID } from 'crypto';
import { fileURLToPath } from 'url';
import { VOICE_LIST } from './voice_list.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const VOLC_WS_URL = 'wss://openspeech.bytedance.com/api/v1/tts/ws_binary';
const CLUSTER = 'volcano_tts';

/**
 * 启动在线选择服务
 * @param {{testText: string, workspaceDir: string, appId: string, accessToken: string, gender?: 'female'|'male'|'both'}} opts
 * @returns {Promise<{female: string, male: string}>}
 */
export async function pickVoicesOnline(opts) {
  const { testText, workspaceDir, appId, accessToken, gender = 'both' } = opts;

  // 确定需要选择哪些性别
  const needFemale = gender === 'female' || gender === 'both';
  const needMale = gender === 'male' || gender === 'both';

  await mkdir(workspaceDir, { recursive: true });

  // 1. 为每个候选音色生成试听样本
  console.log('\n[音色选择] 正在生成试听样本 ...');
  const voiceSamples = [];

  const tasks = [];
  if (needFemale) {
    for (const v of VOICE_LIST.female) {
      tasks.push({ ...v, gender: 'female' });
    }
  }
  if (needMale) {
    for (const v of VOICE_LIST.male) {
      tasks.push({ ...v, gender: 'male' });
    }
  }

  let done = 0;
  for (const v of tasks) {
    const file = join(workspaceDir, `${v.voice}.mp3`);
    process.stdout.write(`  [${done + 1}/${tasks.length}] ${v.name.padEnd(14)} ... `);
    try {
      if (existsSync(file)) {
        console.log('已存在，跳过');
      } else {
        await synthSample({
          text: testText,
          voice: v.voice,
          appId,
          accessToken,
          outputPath: file,
        });
        console.log('✓');
      }
      voiceSamples.push({ ...v, file: `${v.voice}.mp3` });
    } catch (e) {
      console.log(`✗ ${e.message.substring(0, 80)}`);
    }
    done++;
  }

  if (voiceSamples.length === 0) {
    throw new Error('没有可用的试听样本');
  }

  // 2. 启动 HTTP 服务让用户在线选择
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url, `http://localhost`);

      if (url.pathname === '/' || url.pathname === '/index.html') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(buildHtml(voiceSamples, { needFemale, needMale, testText }));
        return;
      }

      // 试听音频文件
      if (url.pathname.endsWith('.mp3')) {
        const fileName = url.pathname.slice(1);
        const filePath = join(workspaceDir, fileName);
        if (existsSync(filePath)) {
          import('fs').then(fs => {
            const stat = fs.statSync(filePath);
            res.writeHead(200, {
              'Content-Type': 'audio/mpeg',
              'Content-Length': stat.size,
              'Accept-Ranges': 'bytes',
            });
            fs.createReadStream(filePath).pipe(res);
          });
        } else {
          res.writeHead(404);
          res.end('not found');
        }
        return;
      }

      // 提交选择
      if (url.pathname === '/submit' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', () => {
          try {
            const data = JSON.parse(body);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: true }));

            const result = {};
            if (needFemale && data.female) result.female = data.female;
            if (needMale && data.male) result.male = data.male;

            server.close();
            resolve(result);
          } catch (e) {
            res.writeHead(400);
            res.end('bad request');
          }
        });
        return;
      }

      res.writeHead(404);
      res.end('not found');
    });

    // 找一个可用端口
    const PORT = 8790;
    server.listen(PORT, async () => {
      console.log(`\n[音色选择] 浏览器在线选择服务已启动`);
      console.log(`  访问地址: http://localhost:${PORT}/`);
      console.log(`  请在浏览器中试听各音色并选择，提交后自动继续 ...\n`);

      // 自动打开浏览器
      try {
        const { exec } = await import('child_process');
        exec(`start "" "http://localhost:${PORT}/"`);
      } catch (e) {}
    });

    server.on('error', (e) => {
      if (e.code === 'EADDRINUSE') {
        // 端口被占用，换一个
        server.listen(0, async () => {
          const addr = server.address();
          console.log(`\n[音色选择] 浏览器在线选择服务已启动`);
          console.log(`  访问地址: http://localhost:${addr.port}/`);
          console.log(`  请在浏览器中试听各音色并选择，提交后自动继续 ...\n`);
          try {
            const { exec } = await import('child_process');
            exec(`start "" "http://localhost:${addr.port}/"`);
          } catch (e) {}
        });
      } else {
        reject(e);
      }
    });
  });
}

/**
 * 合成试听样本
 */
async function synthSample({ text, voice, appId, accessToken, outputPath }) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(VOLC_WS_URL, {
      headers: { Authorization: `Bearer;${accessToken}` },
    });

    const audioChunks = [];
    let resolved = false;

    const timeout = setTimeout(() => {
      if (!resolved) {
        try { ws.close(); } catch (e) {}
        reject(new Error('超时(20s)'));
      }
    }, 20000);

    ws.on('open', () => {
      const payload = JSON.stringify({
        app: { appid: appId, token: accessToken, cluster: CLUSTER },
        user: { uid: 'voice_pick' },
        audio: {
          voice_type: voice,
          encoding: 'mp3',
          rate: 24000,
          speed_ratio: 1.0,
          volume_ratio: 1.0,
          pitch_ratio: 1.0,
        },
        request: {
          reqid: randomUUID(),
          text,
          operation: 'submit',
          text_type: 'plain',
        },
      });

      const payloadBuf = Buffer.from(payload, 'utf-8');
      const header = Buffer.from([0x11, 0x10, 0x10, 0x00]);
      const sizeBuf = Buffer.alloc(4);
      sizeBuf.writeUInt32BE(payloadBuf.length, 0);
      ws.send(Buffer.concat([header, sizeBuf, payloadBuf]));
    });

    ws.on('message', (data, isBinary) => {
      try {
        if (!isBinary) return;
        const buf = Buffer.from(data);
        if (buf.length < 4) return;
        const messageType = (buf[1] >> 4) & 0x0F;

        if (messageType === 0b1011) {
          const flags = buf[1] & 0x0F;
          let offset = 4;
          let sequence = 0;
          if (flags & 0b0001 || flags & 0b0010) {
            if (buf.length >= offset + 4) {
              sequence = buf.readInt32BE(offset);
              offset += 4;
            }
          }
          if (buf.length >= offset + 4) {
            const payloadSize = buf.readUInt32BE(offset);
            offset += 4;
            if (buf.length >= offset + payloadSize) {
              audioChunks.push(buf.slice(offset, offset + payloadSize));
            }
            if (sequence < 0) {
              clearTimeout(timeout);
              resolved = true;
              try { ws.close(); } catch (e) {}
            }
          }
        } else if (messageType === 0b1111) {
          let offset = 4;
          if (buf.length >= offset + 4) {
            const payloadSize = buf.readUInt32BE(offset);
            offset += 4;
            const errorJson = buf.slice(offset, offset + payloadSize).toString('utf-8');
            clearTimeout(timeout);
            resolved = true;
            try { ws.close(); } catch (e) {}
            reject(new Error(errorJson.substring(0, 80)));
          }
        } else if (messageType === 0b1001) {
          let offset = 4;
          if (buf.length >= offset + 4) {
            const payloadSize = buf.readUInt32BE(offset);
            offset += 4;
            const jsonStr = buf.slice(offset, offset + payloadSize).toString('utf-8');
            try {
              const resp = JSON.parse(jsonStr);
              if (resp.code && resp.code !== 3000) {
                clearTimeout(timeout);
                resolved = true;
                try { ws.close(); } catch (e) {}
                reject(new Error(`code=${resp.code}`));
                return;
              }
              if (resp.data) audioChunks.push(Buffer.from(resp.data, 'base64'));
              if (resp.sequence && resp.sequence < 0) {
                clearTimeout(timeout);
                resolved = true;
                ws.close();
              }
            } catch (e) {}
          }
        }
      } catch (e) {
        if (!resolved) {
          clearTimeout(timeout);
          resolved = true;
          try { ws.close(); } catch (ce) {}
          reject(e);
        }
      }
    });

    ws.on('close', async () => {
      clearTimeout(timeout);
      if (!resolved) resolved = true;
      if (audioChunks.length > 0) {
        try {
          await writeFile(outputPath, Buffer.concat(audioChunks));
          resolve();
        } catch (e) {
          reject(e);
        }
      } else {
        reject(new Error('无音频数据'));
      }
    });

    ws.on('error', (err) => {
      clearTimeout(timeout);
      if (!resolved) {
        resolved = true;
        reject(err);
      }
    });
  });
}

/**
 * 生成在线选择页面 HTML
 */
function buildHtml(samples, { needFemale, needMale, testText }) {
  const PLAY_ICON = '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>';
  const femaleList = samples.filter(s => s.gender === 'female');
  const maleList = samples.filter(s => s.gender === 'male');

  const renderCard = (v, i, prefix) => {
    const recClass = v.recommend === 2 ? 'recommend' : v.recommend === 1 ? 'recommend-soft' : '';
    const recTag = v.recommend === 2 ? '<span class="tag tag-hot">强烈推荐</span>'
                 : v.recommend === 1 ? '<span class="tag tag-rec">推荐</span>'
                 : '';
    return `
      <div class="voice-card ${recClass}" data-voice="${v.voice}" data-gender="${v.gender}">
        <div class="radio"><input type="radio" name="${prefix}-voice" value="${v.voice}" id="${prefix}-${i}"></div>
        <div class="num">${i + 1}</div>
        <div class="info">
          <div class="name">
            <label for="${prefix}-${i}">${v.name}</label>
            <span class="cat cat-${v.cat}">${v.catLabel || v.cat}</span>
            ${recTag}
          </div>
          <div class="desc">${v.desc}</div>
          <div class="voice-type">${v.voice}</div>
          <div class="progress-bar"><div class="progress-fill"></div></div>
        </div>
        <button class="play-btn" data-file="${v.file}">${PLAY_ICON}</button>
      </div>
    `;
  };

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>音色选择 - 播客生成</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
    background: linear-gradient(135deg, #f5f7fa 0%, #e8edf3 100%);
    color: #2c3e50;
    padding: 30px 20px;
    min-height: 100vh;
    line-height: 1.6;
  }
  .container {
    max-width: 1000px;
    margin: 0 auto;
    background: #fff;
    border-radius: 16px;
    box-shadow: 0 10px 40px rgba(0,0,0,0.08);
    padding: 40px;
  }
  h1 {
    font-size: 26px;
    color: #1a1a2e;
    margin-bottom: 8px;
  }
  .subtitle { color: #7f8c8d; margin-bottom: 20px; font-size: 14px; }
  .test-text {
    background: #fff8e1;
    border-left: 4px solid #ffa726;
    padding: 14px 18px;
    margin-bottom: 30px;
    border-radius: 6px;
    font-size: 14px;
    color: #5d4037;
  }
  .test-text strong { color: #e65100; }
  .section { margin-bottom: 32px; }
  .section-title {
    font-size: 18px;
    font-weight: 600;
    margin-bottom: 14px;
    padding-bottom: 8px;
    border-bottom: 2px solid #ecf0f1;
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .section-title .gender-icon {
    width: 28px; height: 28px;
    border-radius: 50%;
    display: flex; align-items: center; justify-content: center;
    color: #fff; font-size: 14px;
  }
  .icon-female { background: linear-gradient(135deg, #ff6b9d, #ee5a6f); }
  .icon-male { background: linear-gradient(135deg, #4facfe, #00c6fb); }

  .voice-card {
    display: flex;
    align-items: center;
    padding: 16px 18px;
    margin-bottom: 10px;
    border: 2px solid #ecf0f1;
    border-radius: 12px;
    transition: all 0.2s;
    cursor: pointer;
  }
  .voice-card:hover {
    border-color: #3498db;
    box-shadow: 0 4px 12px rgba(52, 152, 219, 0.15);
  }
  .voice-card.recommend {
    border-color: #ffa726;
    background: linear-gradient(135deg, #fffde7 0%, #fff 100%);
  }
  .voice-card.recommend-soft { border-color: #ffd54f; }
  .voice-card.selected {
    border-color: #27ae60;
    background: #e8f8f5;
    box-shadow: 0 4px 16px rgba(39, 174, 96, 0.2);
  }
  .voice-card.playing {
    border-color: #3498db;
  }
  .radio {
    width: 20px; height: 20px;
    margin-right: 14px;
    flex-shrink: 0;
    display: flex; align-items: center;
  }
  .radio input { width: 18px; height: 18px; cursor: pointer; }
  .num {
    width: 32px; height: 32px;
    border-radius: 50%;
    background: #ecf0f1;
    color: #7f8c8d;
    display: flex; align-items: center; justify-content: center;
    font-weight: 600;
    margin-right: 14px;
    flex-shrink: 0;
    font-size: 13px;
  }
  .voice-card.recommend .num {
    background: linear-gradient(135deg, #ffa726, #fb8c00);
    color: #fff;
  }
  .voice-card.selected .num {
    background: #27ae60;
    color: #fff;
  }
  .info { flex: 1; min-width: 0; }
  .name { font-size: 15px; font-weight: 600; margin-bottom: 2px; }
  .name label { cursor: pointer; }
  .voice-card.recommend .name::before {
    content: "★ ";
    color: #ffa726;
  }
  .desc { font-size: 12px; color: #7f8c8d; margin-bottom: 4px; }
  .voice-type {
    font-size: 10px;
    color: #95a5a6;
    font-family: 'Consolas', monospace;
    background: #f4f6f8;
    padding: 2px 6px;
    border-radius: 4px;
    display: inline-block;
  }
  .tag {
    font-size: 10px;
    padding: 2px 8px;
    border-radius: 10px;
    margin-left: 6px;
    font-weight: 500;
  }
  .tag-hot { background: #e91e63; color: #fff; }
  .tag-rec { background: #ffa726; color: #fff; }
  .cat {
    font-size: 10px;
    padding: 2px 8px;
    border-radius: 10px;
    margin-left: 6px;
    color: #fff;
    text-transform: uppercase;
    letter-spacing: 0.5px;
  }
  .cat-conversation { background: #e91e63; }
  .cat-mars { background: #9c27b0; }
  .cat-moon { background: #3f51b5; }
  .cat-uranus { background: #607d8b; }
  .play-btn {
    width: 42px; height: 42px;
    border-radius: 50%;
    border: none;
    background: linear-gradient(135deg, #3498db, #2980b9);
    color: #fff;
    cursor: pointer;
    display: flex; align-items: center; justify-content: center;
    margin-left: 12px;
    transition: all 0.2s;
    flex-shrink: 0;
  }
  .play-btn:hover { transform: scale(1.08); }
  .voice-card.recommend .play-btn {
    background: linear-gradient(135deg, #ffa726, #fb8c00);
  }
  .play-btn.playing { background: linear-gradient(135deg, #e74c3c, #c0392b); }
  .play-btn svg { width: 16px; height: 16px; fill: currentColor; }
  .progress-bar {
    width: 100%; height: 3px;
    background: #ecf0f1;
    border-radius: 2px;
    overflow: hidden;
    margin-top: 6px;
    display: none;
  }
  .voice-card.playing .progress-bar { display: block; }
  .progress-fill {
    height: 100%;
    background: linear-gradient(90deg, #3498db, #2ecc71);
    width: 0%;
    transition: width 0.1s linear;
  }
  .actions {
    position: sticky;
    bottom: 20px;
    margin-top: 30px;
    text-align: center;
    background: #fff;
    padding: 20px;
    border-radius: 12px;
    box-shadow: 0 -4px 20px rgba(0,0,0,0.08);
  }
  .submit-btn {
    background: linear-gradient(135deg, #27ae60, #2ecc71);
    color: #fff;
    border: none;
    padding: 14px 50px;
    border-radius: 30px;
    font-size: 16px;
    font-weight: 600;
    cursor: pointer;
    transition: all 0.2s;
  }
  .submit-btn:hover {
    transform: translateY(-2px);
    box-shadow: 0 8px 20px rgba(39, 174, 96, 0.4);
  }
  .submit-btn:disabled {
    background: #bdc3c7;
    cursor: not-allowed;
    transform: none;
    box-shadow: none;
  }
  .status { margin-top: 10px; font-size: 13px; color: #7f8c8d; }
  .status.error { color: #e74c3c; }
  .status.success { color: #27ae60; }
  .controls {
    display: flex; gap: 10px; margin-bottom: 20px; flex-wrap: wrap;
  }
  .ctrl-btn {
    background: #fff; border: 1.5px solid #bdc3c7;
    color: #2c3e50; padding: 6px 14px;
    border-radius: 16px; cursor: pointer; font-size: 12px;
    transition: all 0.2s;
  }
  .ctrl-btn:hover { border-color: #3498db; color: #3498db; }
</style>
</head>
<body>
<div class="container">
  <h1>播客音色在线选择</h1>
  <p class="subtitle">试听各音色样本，选择女声和男声后点击"确认使用"提交</p>

  <div class="test-text">
    <strong>试听文本：</strong>"${escapeHtml(testText)}"
  </div>

  <div class="controls">
    <button class="ctrl-btn" onclick="stopAll()">⏹ 停止播放</button>
  </div>

  ${needFemale ? `
  <div class="section">
    <div class="section-title">
      <span class="gender-icon icon-female">♀</span>
      女声主持 (共 ${femaleList.length} 个)
    </div>
    ${femaleList.map((v, i) => renderCard(v, i, 'female')).join('')}
  </div>
  ` : ''}

  ${needMale ? `
  <div class="section">
    <div class="section-title">
      <span class="gender-icon icon-male">♂</span>
      男声主持 (共 ${maleList.length} 个)
    </div>
    ${maleList.map((v, i) => renderCard(v, i, 'male')).join('')}
  </div>
  ` : ''}

  <div class="actions">
    <button class="submit-btn" id="submitBtn" onclick="submitChoice()" disabled>确认使用所选音色</button>
    <div class="status" id="status">请选择 ${needFemale ? '女声' : ''}${needFemale && needMale ? ' 和 ' : ''}${needMale ? '男声' : ''}</div>
  </div>
</div>

<script>
const PLAY_ICON = '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>';
const PAUSE_ICON = '<svg viewBox="0 0 24 24"><path d="M6 5h4v14H6zm8 0h4v14h-4z"/></svg>';

let currentAudio = null;
let currentBtn = null;
let currentCard = null;

function togglePlay(btn) {
  const card = btn.closest('.voice-card');
  const file = btn.dataset.file;

  if (currentAudio && currentBtn === btn) {
    currentAudio.pause();
    return;
  }

  if (currentAudio) {
    currentAudio.pause();
    currentAudio.currentTime = 0;
    currentBtn.innerHTML = PLAY_ICON;
    currentBtn.classList.remove('playing');
    currentCard.classList.remove('playing');
  }

  const audio = new Audio(file);
  audio.play();
  currentAudio = audio;
  currentBtn = btn;
  currentCard = card;

  btn.innerHTML = PAUSE_ICON;
  btn.classList.add('playing');
  card.classList.add('playing');

  audio.addEventListener('ended', () => {
    btn.innerHTML = PLAY_ICON;
    btn.classList.remove('playing');
    card.classList.remove('playing');
  });

  audio.addEventListener('timeupdate', () => {
    const fill = card.querySelector('.progress-fill');
    if (fill && audio.duration) {
      fill.style.width = (audio.currentTime / audio.duration * 100) + '%';
    }
  });
}

function stopAll() {
  if (currentAudio) {
    currentAudio.pause();
    currentAudio.currentTime = 0;
    currentBtn.innerHTML = PLAY_ICON;
    currentBtn.classList.remove('playing');
    currentCard.classList.remove('playing');
    currentAudio = null;
    currentBtn = null;
    currentCard = null;
  }
}

// 点击卡片选中
document.querySelectorAll('.voice-card').forEach(card => {
  card.addEventListener('click', (e) => {
    if (e.target.closest('.play-btn')) return;
    const radio = card.querySelector('input[type="radio"]');
    if (radio) {
      radio.checked = true;
      updateSelection();
    }
  });
});

document.querySelectorAll('.play-btn').forEach(btn => {
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    togglePlay(btn);
  });
});

function updateSelection() {
  const femaleChecked = document.querySelector('input[name="female-voice"]:checked');
  const maleChecked = document.querySelector('input[name="male-voice"]:checked');

  document.querySelectorAll('.voice-card').forEach(c => c.classList.remove('selected'));

  const needFemale = ${needFemale};
  const needMale = ${needMale};

  if (needFemale && femaleChecked) {
    femaleChecked.closest('.voice-card').classList.add('selected');
  }
  if (needMale && maleChecked) {
    maleChecked.closest('.voice-card').classList.add('selected');
  }

  const btn = document.getElementById('submitBtn');
  const status = document.getElementById('status');

  let ok = true;
  let msg = [];
  if (needFemale && !femaleChecked) { ok = false; msg.push('女声'); }
  if (needMale && !maleChecked) { ok = false; msg.push('男声'); }

  if (ok) {
    btn.disabled = false;
    const fname = femaleChecked?.closest('.voice-card').querySelector('.name label').textContent;
    const mname = maleChecked?.closest('.voice-card').querySelector('.name label').textContent;
    status.className = 'status success';
    status.textContent = '已选择: ' + (needFemale ? '女声=' + fname : '') + (needFemale && needMale ? '，' : '') + (needMale ? '男声=' + mname : '');
  } else {
    btn.disabled = true;
    status.className = 'status';
    status.textContent = '请选择 ' + msg.join(' 和 ');
  }
}

document.querySelectorAll('input[type="radio"]').forEach(r => {
  r.addEventListener('change', updateSelection);
});

async function submitChoice() {
  const female = document.querySelector('input[name="female-voice"]:checked')?.value;
  const male = document.querySelector('input[name="male-voice"]:checked')?.value;

  const btn = document.getElementById('submitBtn');
  const status = document.getElementById('status');
  btn.disabled = true;
  btn.textContent = '提交中 ...';
  status.className = 'status';
  status.textContent = '正在提交选择 ...';

  try {
    const res = await fetch('/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ female, male }),
    });
    if (res.ok) {
      btn.textContent = '✓ 已提交';
      status.className = 'status success';
      status.textContent = '选择已提交，请回到终端查看后续生成进度 ...';
      stopAll();
    } else {
      throw new Error('提交失败');
    }
  } catch (e) {
    btn.disabled = false;
    btn.textContent = '确认使用所选音色';
    status.className = 'status error';
    status.textContent = '提交失败: ' + e.message;
  }
}

function escapeHtml(s) { return s; }
</script>
</body>
</html>`;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

// ============================================================
// 独立运行入口：复用已有样本文件，启动在线选择服务
// 用法：node scripts/voice_picker_online.mjs [--samples-dir=路径] [--port=8790]
// ============================================================
async function runStandalone() {
  const args = process.argv.slice(2);
  let samplesDir = 'examples/test-online-voice/workspace/voice-samples';
  let port = 8790;

  for (const arg of args) {
    if (arg.startsWith('--samples-dir=')) {
      samplesDir = arg.split('=')[1];
    } else if (arg.startsWith('--port=')) {
      port = parseInt(arg.split('=')[1], 10);
    } else if (arg === '--help' || arg === '-h') {
      console.log(`
在线音色选择服务（独立模式）

用法：
  node scripts/voice_picker_online.mjs [选项]

选项：
  --samples-dir=路径   试听样本文件所在目录（默认 examples/test-online-voice/workspace/voice-samples）
  --port=端口号        HTTP 服务端口（默认 8790）
  --help, -h           显示帮助

说明：
  - 复用已有样本文件，不重新调用 TTS 合成
  - 提交选择后，结果写入 samples-dir/.selected-voices.json
  - 同时打印到终端 stdout
      `);
      process.exit(0);
    }
  }

  // 解析为绝对路径
  const { resolve } = await import('path');
  samplesDir = resolve(samplesDir);

  if (!existsSync(samplesDir)) {
    console.error(`错误：样本目录不存在: ${samplesDir}`);
    process.exit(1);
  }

  // 扫描已有 mp3 文件，匹配音色列表
  const { readdirSync } = await import('fs');
  const files = readdirSync(samplesDir).filter(f => f.endsWith('.mp3'));

  if (files.length === 0) {
    console.error(`错误：样本目录中没有 mp3 文件: ${samplesDir}`);
    process.exit(1);
  }

  // 构建 voiceSamples：基于 VOICE_LIST 过滤出有样本文件的音色
  const voiceSamples = [];
  for (const gender of ['female', 'male']) {
    for (const v of VOICE_LIST[gender]) {
      const fileName = `${v.voice}.mp3`;
      if (files.includes(fileName)) {
        voiceSamples.push({ ...v, gender, file: fileName });
      }
    }
  }

  if (voiceSamples.length === 0) {
    console.error('错误：未匹配到任何音色样本');
    process.exit(1);
  }

  const femaleCount = voiceSamples.filter(s => s.gender === 'female').length;
  const maleCount = voiceSamples.filter(s => s.gender === 'male').length;
  console.log(`\n========================================`);
  console.log('在线音色选择服务（独立模式）');
  console.log('========================================');
  console.log(`样本目录: ${samplesDir}`);
  console.log(`可用样本: ${voiceSamples.length} 个（女声 ${femaleCount}，男声 ${maleCount}）`);

  // 启动 HTTP 服务
  const testText = '本次试听文本（来自已生成的样本文件）';
  startServer({
    voiceSamples,
    samplesDir,
    port,
    testText,
    needFemale: true,
    needMale: true,
    onChoice: async (choice) => {
      // 写入文件供其他脚本读取
      const resultPath = join(samplesDir, '.selected-voices.json');
      try {
        await writeFile(resultPath, JSON.stringify(choice, null, 2), 'utf-8');
        console.log(`\n[完成] 选择已保存到: ${resultPath}`);
      } catch (e) {
        console.error('写入结果文件失败:', e.message);
      }
      console.log('\n========================================');
      console.log('已选音色');
      console.log('========================================');
      if (choice.female) console.log(`  女声: ${choice.female}`);
      if (choice.male) console.log(`  男声: ${choice.male}`);
      console.log('========================================');
      console.log('\n服务即将退出 ...');
      setTimeout(() => process.exit(0), 800);
    },
  });
}

/**
 * 启动 HTTP 服务（独立模式和模块调用共用）
 */
function startServer({ voiceSamples, samplesDir, port, testText, needFemale, needMale, onChoice }) {
  const server = createServer((req, res) => {
    const url = new URL(req.url, `http://localhost`);

    if (url.pathname === '/' || url.pathname === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(buildHtml(voiceSamples, { needFemale, needMale, testText }));
      return;
    }

    // 试听音频文件
    if (url.pathname.endsWith('.mp3')) {
      const fileName = url.pathname.slice(1);
      const filePath = join(samplesDir, fileName);
      if (existsSync(filePath)) {
        import('fs').then(fs => {
          const stat = fs.statSync(filePath);
          res.writeHead(200, {
            'Content-Type': 'audio/mpeg',
            'Content-Length': stat.size,
            'Accept-Ranges': 'bytes',
          });
          fs.createReadStream(filePath).pipe(res);
        });
      } else {
        res.writeHead(404);
        res.end('not found');
      }
      return;
    }

    // 提交选择
    if (url.pathname === '/submit' && req.method === 'POST') {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        try {
          const data = JSON.parse(body);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true }));

          const result = {};
          if (needFemale && data.female) result.female = data.female;
          if (needMale && data.male) result.male = data.male;

          if (onChoice) onChoice(result);
        } catch (e) {
          res.writeHead(400);
          res.end('bad request');
        }
      });
      return;
    }

    res.writeHead(404);
    res.end('not found');
  });

  server.listen(port, async () => {
    console.log(`\n[音色选择] 浏览器在线选择服务已启动`);
    console.log(`  访问地址: http://localhost:${port}/`);
    console.log(`  请在浏览器中试听各音色并选择，提交后自动继续 ...\n`);

    // 自动打开浏览器
    try {
      const { exec } = await import('child_process');
      exec(`start "" "http://localhost:${port}/"`);
    } catch (e) {}
  });

  server.on('error', (e) => {
    if (e.code === 'EADDRINUSE') {
      console.log(`\n[提示] 端口 ${port} 被占用，尝试随机端口 ...`);
      server.listen(0, async () => {
        const addr = server.address();
        console.log(`\n[音色选择] 浏览器在线选择服务已启动`);
        console.log(`  访问地址: http://localhost:${addr.port}/`);
        console.log(`  请在浏览器中试听各音色并选择，提交后自动继续 ...\n`);
        try {
          const { exec } = await import('child_process');
          exec(`start "" "http://localhost:${addr.port}/"`);
        } catch (e) {}
      });
    } else {
      console.error('服务器错误:', e.message);
      process.exit(1);
    }
  });

  return server;
}

// 判断是否作为独立脚本运行
const isMainModule = import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}`
  || process.argv[1]?.endsWith('voice_picker_online.mjs');

if (isMainModule) {
  runStandalone().catch(e => {
    console.error('运行错误:', e);
    process.exit(1);
  });
}
