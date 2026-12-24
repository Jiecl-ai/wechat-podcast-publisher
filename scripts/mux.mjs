/**
 * 音频拼接 + MP4 封装模块
 * 1. 将多段 MP3 拼接成一个完整的音频文件
 * 2. 将封面图 + 音频合成为 MP4
 */

import ffmpegPath from 'ffmpeg-static';
import { execFileSync } from 'child_process';
import { existsSync, readFileSync, writeFileSync } from 'fs';

/**
 * 拼接多段音频文件为一个完整音频
 * @param {string[]} audioFiles - 音频文件路径列表
 * @param {string} outputPath - 输出路径 (podcast.mp3)
 */
export function concatAudio(audioFiles, outputPath) {
  console.log(`  [audio] 拼接 ${audioFiles.length} 段音频 ...`);
  
  // 创建 concat 列表文件
  const listFile = outputPath + '.txt';
  const listContent = audioFiles
    .map(f => `file '${f.replace(/'/g, "'\\''")}'`)
    .join('\n');
  writeFileSync(listFile, listContent, 'utf-8');
  
  const args = [
    '-y',
    '-f', 'concat',
    '-safe', '0',
    '-i', listFile,
    '-c', 'copy',
    outputPath,
  ];
  
  execFileSync(ffmpegPath, args, {
    encoding: 'utf-8',
    timeout: 120000,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  
  if (!existsSync(outputPath)) {
    throw new Error('音频拼接失败：文件未创建');
  }
  
  console.log(`  [audio] 拼接完成: ${outputPath}`);
  return outputPath;
}

/**
 * 将封面图 + 音频合成为 MP4
 * @param {string} coverPath - 封面图路径 (cover.jpg)
 * @param {string} audioPath - 音频路径 (podcast.mp3)
 * @param {string} outputPath - 输出路径 (podcast.mp4)
 */
export function muxMP4(coverPath, audioPath, outputPath) {
  console.log(`  [mp4] 封装 MP4 (封面 + 音频) ...`);
  
  const args = [
    '-y',
    // 输入1：封面图（循环显示）
    '-loop', '1',
    '-i', coverPath,
    // 输入2：音频
    '-i', audioPath,
    // 设置：视频编码、音频编码、时长跟随音频
    '-c:v', 'libx264',
    '-tune', 'stillimage',
    '-c:a', 'aac',
    '-b:a', '192k',
    '-pix_fmt', 'yuv420p',
    '-shortest',
    // 输出
    outputPath,
  ];
  
  execFileSync(ffmpegPath, args, {
    encoding: 'utf-8',
    timeout: 300000,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  
  if (!existsSync(outputPath)) {
    throw new Error('MP4 封装失败：文件未创建');
  }
  
  console.log(`  [mp4] 封装完成: ${outputPath}`);
  return outputPath;
}
