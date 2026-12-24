/**
 * edge-tts 后端：免费的双人配音
 * 通过 Python edge-tts 包生成音频（比 npm 包连接更稳定）
 * 声音：晓晓（女）+ 云希（男）
 */

import { execFile } from 'child_process';
import { existsSync } from 'fs';
import { join } from 'path';
import { writeFile, mkdir } from 'fs/promises';

const VOICE_MAP = {
  A: process.env.EDGE_VOICE_FEMALE || 'zh-CN-XiaoxiaoNeural',
  B: process.env.EDGE_VOICE_MALE || 'zh-CN-YunxiNeural',
};

/**
 * 用 edge-tts 生成双人播客音频
 * @param {Array<{speaker: 'A'|'B', text: string}>} segments
 * @param {string} outputDir - workspace/podcast 目录
 * @returns {Promise<{audioFiles: string[]}>}
 */
export async function generateEdgeTTS(segments, outputDir) {
  const audioFiles = [];
  
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const voice = VOICE_MAP[seg.speaker] || VOICE_MAP.A;
    const filePath = join(outputDir, `seg_${String(i).padStart(3, '0')}_${seg.speaker}.mp3`);
    
    console.log(`  [edge-tts] 生成第 ${i + 1}/${segments.length} 段 (${seg.speaker}) ...`);
    
    await synthesizeWithPython(seg.text, voice, filePath);
    
    if (!existsSync(filePath)) {
      throw new Error(`音频文件未生成: ${filePath}`);
    }
    
    audioFiles.push(filePath);
  }
  
  return { audioFiles };
}

/**
 * 调用 Python edge-tts 合成单段音频
 */
function synthesizeWithPython(text, voice, outputPath) {
  return new Promise((resolve, reject) => {
    // 用 Python 脚本合成，通过 stdin 传入文本避免命令行转义问题
    const pythonScript = `
import edge_tts, asyncio, sys

async def main():
    text = sys.stdin.read()
    communicate = edge_tts.Communicate(text, "${voice}")
    await communicate.save(r"${outputPath.replace(/\\/g, '/')}")
    print("OK")

asyncio.run(main())
`;

    const proc = execFile('python', ['-c', pythonScript], {
      encoding: 'utf-8',
      timeout: 60000,
      maxBuffer: 1024 * 1024,
    }, (err, stdout, stderr) => {
      if (err) {
        reject(new Error(`edge-tts Python 调用失败: ${stderr || err.message}`));
      } else if (!existsSync(outputPath)) {
        reject(new Error(`edge-tts 未生成文件: ${outputPath}`));
      } else {
        resolve();
      }
    });

    // 通过 stdin 传入文本
    proc.stdin.write(text);
    proc.stdin.end();
  });
}
