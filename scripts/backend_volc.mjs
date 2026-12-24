/**
 * 火山引擎 TTS 后端（二进制 WebSocket 协议）
 * 接口：wss://openspeech.bytedance.com/api/v1/tts/ws_binary
 * 
 * 协议格式（大端序）：
 * - 报头 4 字节：版本(4b) + 报头大小(4b) + 消息类型(4b) + flags(4b) + 序列化(4b) + 压缩(4b) + 保留(8b)
 * - payload size 4 字节
 * - payload（JSON 或 raw bytes）
 * 
 * 客户端请求：消息类型 0b0001，序列化 JSON，报头 = [0x11, 0x10, 0x10, 0x00]
 * 服务端音频响应：消息类型 0b1011，flags 含 sequence 信息，payload 为 raw 音频
 * 服务端错误响应：消息类型 0b1111，payload 为 JSON 错误信息
 */

import WebSocket from 'ws';
import { writeFile } from 'fs/promises';
import { existsSync } from 'fs';
import { join } from 'path';
import { randomUUID } from 'crypto';

const VOLC_WS_URL = 'wss://openspeech.bytedance.com/api/v1/tts/ws_binary';

// cluster 统一用 volcano_tts（大模型音色也用这个）
const CLUSTER = 'volcano_tts';

/**
 * 用火山引擎生成双人播客音频
 * @param {Array<{speaker: 'A'|'B', text: string}>} segments
 * @param {string} outputDir
 * @param {{voiceFemale?: string, voiceMale?: string}} options - 可选，动态指定音色
 * @returns {Promise<{audioFiles: string[]}>}
 */
export async function generateVolcPodcast(segments, outputDir, options = {}) {
  const appId = process.env.VOLC_APP_ID;
  const accessToken = process.env.VOLC_ACCESS_KEY;

  if (!appId || !accessToken) {
    throw new Error('缺少火山引擎配置：请在 .env 中设置 VOLC_APP_ID 和 VOLC_ACCESS_KEY');
  }

  // 动态音色：优先用传入的，否则用环境变量
  const voiceFemale = options.voiceFemale || process.env.VOLC_VOICE_FEMALE || 'zh_female_wanwanxiaohe_moon_bigtts';
  const voiceMale = options.voiceMale || process.env.VOLC_VOICE_MALE || 'zh_male_M392_conversation_wvae_bigtts';

  const audioFiles = [];

  // 逐段生成音频（单条连接仅支持单次合成）
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const voice = seg.speaker === 'B' ? voiceMale : voiceFemale;
    const filePath = join(outputDir, `seg_${String(i).padStart(3, '0')}_${seg.speaker}.mp3`);

    console.log(`  [volc] 生成第 ${i + 1}/${segments.length} 段 (${seg.speaker}, voice=${voice}) ...`);

    await synthOneSegment({
      text: seg.text,
      voice,
      appId,
      accessToken,
      outputPath: filePath,
    });

    if (!existsSync(filePath)) {
      throw new Error(`音频文件未生成: ${filePath}`);
    }

    audioFiles.push(filePath);
  }

  return { audioFiles };
}

/**
 * 合成单段音频
 */
async function synthOneSegment({ text, voice, appId, accessToken, outputPath }) {
  return new Promise((resolve, reject) => {
    const authHeader = `Bearer;${accessToken}`;

    const ws = new WebSocket(VOLC_WS_URL, {
      headers: {
        Authorization: authHeader,
      },
    });

    const audioChunks = [];
    let resolved = false;

    const timeout = setTimeout(() => {
      if (!resolved) {
        try { ws.close(); } catch (e) {}
        reject(new Error('火山引擎 TTS 请求超时（30s）'));
      }
    }, 30000);

    ws.on('open', () => {
      // 构建请求 JSON
      const payload = JSON.stringify({
        app: {
          appid: appId,
          token: accessToken,
          cluster: CLUSTER,
        },
        user: {
          uid: 'podcast_maker',
        },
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
          text: text,
          operation: 'submit',
          text_type: 'plain',
        },
      });

      // 构建二进制报文：4字节报头 + 4字节payload长度 + payload
      const payloadBuf = Buffer.from(payload, 'utf-8');
      const header = Buffer.from([0x11, 0x10, 0x10, 0x00]); // 版本1+报头1+消息类型1+flags0+JSON+无压缩
      const sizeBuf = Buffer.alloc(4);
      sizeBuf.writeUInt32BE(payloadBuf.length, 0);

      const message = Buffer.concat([header, sizeBuf, payloadBuf]);
      ws.send(message);
    });

    ws.on('message', (data, isBinary) => {
      try {
        if (!isBinary) {
          // 忽略非二进制消息
          return;
        }

        const buf = Buffer.from(data);
        if (buf.length < 4) return;

        // 解析报头
        const byte0 = buf[0];
        const byte1 = buf[1];
        const byte2 = buf[2];
        const messageType = (byte1 >> 4) & 0x0F; // 消息类型（第二个字节高4位）

        if (messageType === 0b1011) {
          // Audio-only server response
          const flags = byte1 & 0x0F;
          let offset = 4; // 跳过报头

          // 如果 flags 含 sequence number，读 4 字节 sequence
          let sequence = 0;
          if (flags & 0b0001 || flags & 0b0010) {
            if (buf.length >= offset + 4) {
              sequence = buf.readInt32BE(offset);
              offset += 4;
            }
          }

          // 读 payload size
          if (buf.length >= offset + 4) {
            const payloadSize = buf.readUInt32BE(offset);
            offset += 4;

            // 读 payload（音频数据）
            if (buf.length >= offset + payloadSize) {
              const audioData = buf.slice(offset, offset + payloadSize);
              audioChunks.push(audioData);
            }

            // sequence < 0 表示最后一条消息
            if (sequence < 0) {
              clearTimeout(timeout);
              resolved = true;
              ws.close();
            }
          }
        } else if (messageType === 0b1111) {
          // Error message from server
          let offset = 4;
          if (buf.length >= offset + 4) {
            const payloadSize = buf.readUInt32BE(offset);
            offset += 4;
            const errorJson = buf.slice(offset, offset + payloadSize).toString('utf-8');
            clearTimeout(timeout);
            resolved = true;
            try { ws.close(); } catch (e) {}
            reject(new Error(`火山引擎错误: ${errorJson}`));
          }
        } else if (messageType === 0b1001) {
          // Full server response（已弃用，但可能仍会发送）
          let offset = 4;
          if (buf.length >= offset + 4) {
            const payloadSize = buf.readUInt32BE(offset);
            offset += 4;
            const jsonStr = buf.slice(offset, offset + payloadSize).toString('utf-8');
            try {
              const resp = JSON.parse(jsonStr);
              // 检查是否有错误
              if (resp.code && resp.code !== 3000) {
                clearTimeout(timeout);
                resolved = true;
                try { ws.close(); } catch (e) {}
                reject(new Error(`火山引擎错误[${resp.code}]: ${resp.message}`));
                return;
              }
              // 如果有音频数据
              if (resp.data) {
                audioChunks.push(Buffer.from(resp.data, 'base64'));
              }
              // sequence < 0 表示完成
              if (resp.sequence && resp.sequence < 0) {
                clearTimeout(timeout);
                resolved = true;
                ws.close();
              }
            } catch (e) {
              // JSON 解析失败，忽略
            }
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
      if (!resolved) {
        resolved = true;
      }

      if (audioChunks.length > 0) {
        try {
          await writeFile(outputPath, Buffer.concat(audioChunks));
          resolve();
        } catch (e) {
          reject(e);
        }
      } else if (!existsSync(outputPath)) {
        reject(new Error('未收到音频数据（连接已关闭）'));
      } else {
        resolve();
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
