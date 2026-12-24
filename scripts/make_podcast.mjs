#!/usr/bin/env node
/**
 * make_podcast.mjs - 主脚本
 * 一键将推文 TXT 生成双人播客 MP4
 * 
 * 用法：
 *   node scripts/make_podcast.mjs <输入文件.txt> <名称> --backend=volc --skip-review
 *   node scripts/make_podcast.mjs <输入文件.txt> <名称> --backend=volc --select-voice
 * 
 * 参数：
 *   --backend=volc      使用火山引擎（自然音质，需配置 API Key）
 *   --backend=edge      使用 edge-tts（免费，AI 感明显）
 *   --skip-review       跳过脚本人工审核
 *   --select-voice      交互式选择音色（仅 volc 后端）
 *   --voice-female=xxx  直接指定女声 voice_type
 *   --voice-male=xxx    直接指定男声 voice_type
 *   --upload            生成后自动上传到微信公众号
 */

import { config } from 'dotenv';
import { existsSync, writeFileSync } from 'fs';
import { mkdir } from 'fs/promises';
import { join, dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import * as readline from 'readline';

import { generatePodcastScript, readTweetFile } from './generate_script.mjs';
import { generateEdgeTTS } from './backend_edge.mjs';
import { generateVolcPodcast } from './backend_volc.mjs';
import { generateCover } from './generate_cover.mjs';
import { concatAudio, muxMP4 } from './mux.mjs';
import { selectVoice } from './voice_list.mjs';
import { pickVoicesOnline } from './voice_picker_online.mjs';
import { fetchDraftContent, isUrl } from './fetch_draft.mjs';

// 加载环境变量
config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const projectRoot = resolve(__dirname, '..');

// 解析命令行参数
function parseArgs() {
  const args = process.argv.slice(2);
  const positional = [];
  let backend = 'edge';
  let skipReview = false;
  let skipVoiceSelect = false;
  let voiceFemale = null;
  let voiceMale = null;
  let upload = false;
  let outputMp3 = false;
  let outputMp4 = false;
  let coverPath = null;
  let onlineVoice = false;    // 在线页面选音色（默认）
  let cliVoice = false;       // 命令行选音色

  for (const arg of args) {
    if (arg.startsWith('--backend=')) {
      backend = arg.split('=')[1];
    } else if (arg === '--skip-review') {
      skipReview = true;
    } else if (arg === '--skip-voice-select') {
      skipVoiceSelect = true;
    } else if (arg === '--select-voice') {
      // 兼容旧参数：命令行选音色
      cliVoice = true;
    } else if (arg === '--online-voice') {
      // 在线页面选音色（volc 后端默认行为）
      onlineVoice = true;
    } else if (arg === '--cli-voice') {
      // 强制使用命令行选音色（不弹浏览器）
      cliVoice = true;
      onlineVoice = false;
    } else if (arg.startsWith('--voice-female=')) {
      voiceFemale = arg.split('=')[1];
    } else if (arg.startsWith('--voice-male=')) {
      voiceMale = arg.split('=')[1];
    } else if (arg === '--upload') {
      upload = true;
    } else if (arg.startsWith('--cover=')) {
      coverPath = arg.split('=')[1];
    } else if (arg === '--mp3') {
      outputMp3 = true;
    } else if (arg === '--mp4') {
      outputMp4 = true;
    } else if (arg === '--help' || arg === '-h') {
      printHelp();
      process.exit(0);
    } else {
      positional.push(arg);
    }
  }
  
  if (positional.length < 2) {
    printHelp();
    process.exit(1);
  }
  
  // 默认输出 MP3
  if (!outputMp3 && !outputMp4) {
    outputMp3 = true;
  }
  
  // volc 后端默认弹在线选音色（除非 --skip-voice-select 或已用 --voice-female/--voice-male 指定，或 --cli-voice 改命令行）
  const needVoiceSelect = backend === 'volc' && !skipVoiceSelect && !voiceFemale && !voiceMale;
  // 默认在线选；--cli-voice 或 --select-voice 用命令行
  const useOnlineVoice = needVoiceSelect && !cliVoice;
  
  return { inputFile: positional[0], name: positional[1], backend, skipReview, needVoiceSelect, useOnlineVoice, voiceFemale, voiceMale, upload, outputMp3, outputMp4, coverPath };
}

function printHelp() {
  console.log(`
推文双人播客生成器

用法：
  node scripts/make_podcast.mjs <输入> <名称> [选项]

输入（支持两种）：
  1. 本地 TXT 文件路径
  2. 微信公众号草稿编辑页面 URL（自动抓取草稿内容，需配置 WECHAT_APP_ID / WECHAT_APP_SECRET）

选项：
  --backend=volc        使用火山引擎（真人音色，需 VOLC_APP_ID / VOLC_ACCESS_KEY）
  --backend=edge        使用 edge-tts（免费，AI 感明显）
  --skip-review         跳过对话脚本人工审核
  --skip-voice-select   跳过音色选择，使用 .env 中的默认音色
  --online-voice        在线页面选音色（volc 后端默认行为，弹浏览器试听选择）
  --cli-voice           命令行选音色（不弹浏览器，适合无图形界面环境）
  --voice-female=xxx    直接指定女声 voice_type（跳过选音色）
  --voice-male=xxx      直接指定男声 voice_type（跳过选音色）
  --mp3                 输出 MP3 格式（默认）
  --mp4                 输出 MP4 格式（含封面）
  --cover=路径          指定封面图（如公众号头像）；不指定则自动生成暖色调封面
  --upload              生成后自动上传音频+封面+标题到公众号素材库（浏览器自动化，首次需扫码）
  --help, -h            显示帮助

说明：
  - 使用 volc 后端时，默认弹出浏览器在线试听并选择女声和男声。
  - 加 --cli-voice 改为命令行编号选择；加 --skip-voice-select 跳过直接用默认。
  - 草稿链接示例：https://mp.weixin.qq.com/cgi-bin/appmsg?t=media/appmsg_edit&action=edit&type=77&appmsgid=你的草稿ID&...

示例：
  # 从本地文件生成（默认弹浏览器选音色）
  node scripts/make_podcast.mjs 推文.txt my-podcast --backend=volc --skip-review

  # 从微信草稿链接生成
  node scripts/make_podcast.mjs "https://mp.weixin.qq.com/cgi-bin/appmsg?...&appmsgid=你的草稿ID&..." my-podcast --backend=volc --skip-review

  # 命令行选音色（无图形界面）
  node scripts/make_podcast.mjs 推文.txt my-podcast --backend=volc --cli-voice --skip-review

  # 跳过选音色
  node scripts/make_podcast.mjs 推文.txt my-podcast --backend=volc --skip-voice-select --skip-review

  # 输出 MP4
  node scripts/make_podcast.mjs 推文.txt my-podcast --backend=volc --mp4 --skip-review
  `);
}

async function main() {
  const { inputFile, name, backend, skipReview, needVoiceSelect, useOnlineVoice, voiceFemale, voiceMale, upload, outputMp3, outputMp4, coverPath: customCover } = parseArgs();
  
  // 判断输入是 URL 还是本地文件
  const inputIsUrl = isUrl(inputFile);
  
  if (!inputIsUrl) {
    const inputPath = resolve(inputFile);
    if (!existsSync(inputPath)) {
      console.error(`错误：输入文件不存在: ${inputPath}`);
      process.exit(1);
    }
  }
  
  // 创建目录结构
  const exampleDir = join(projectRoot, 'examples', name);
  const workspaceDir = join(exampleDir, 'workspace', 'podcast');
  const distDir = join(exampleDir, 'dist');
  
  await mkdir(workspaceDir, { recursive: true });
  await mkdir(distDir, { recursive: true });
  
  console.log('\n========================================');
  console.log('  推文双人播客生成器');
  console.log('========================================');
  console.log(`  输入: ${inputIsUrl ? '微信草稿链接' : '本地文件'} - ${inputFile}`);
  console.log(`  名称: ${name}`);
  console.log(`  后端: ${backend}`);
  console.log(`  工作目录: ${workspaceDir}`);
  console.log(`  输出目录: ${distDir}`);
  console.log('========================================\n');
  
  // 音色选择放在 Step 2 之后（生成脚本后），这样可以用脚本首句作为试听样本
  let selectedVoiceFemale = voiceFemale;
  let selectedVoiceMale = voiceMale;
  
  // Step 1: 读取推文内容（支持本地文件和微信草稿链接）
  console.log('[1/5] 读取推文内容 ...');
  let title, content;
  if (inputIsUrl) {
    // 从微信草稿链接抓取内容（需要 WECHAT_APP_ID 和 WECHAT_APP_SECRET）
    const result = await fetchDraftContent(inputFile);
    title = result.title;
    content = result.content;
  } else {
    // 读取本地文件
    const result = readTweetFile(resolve(inputFile));
    title = result.title;
    content = result.content;
  }
  console.log(`  标题: ${title}`);
  console.log(`  内容长度: ${content.length} 字`);
  
  // Step 2: 生成播客对话脚本
  console.log('\n[2/5] 生成播客对话脚本 ...');
  const script = await generatePodcastScript(content, title);
  console.log(`  对话轮次: ${script.segments.length}`);
  
  // 保存脚本
  const scriptPath = join(workspaceDir, 'script.json');
  writeFileSync(scriptPath, JSON.stringify(script, null, 2), 'utf-8');
  console.log(`  脚本已保存: ${scriptPath}`);
  
  // 音色选择（volc 后端默认在线选，可切命令行）
  if (needVoiceSelect) {
    if (useOnlineVoice) {
      // 在线页面选音色：用脚本第一句话作为试听文本
      const testText = script.segments[0]?.text || '这是一段试听文本，用于测试音色效果。';
      console.log('\n[音色选择] 启动浏览器在线选音色 ...');
      const voiceWorkspace = join(exampleDir, 'workspace', 'voice-samples');
      const choice = await pickVoicesOnline({
        testText,
        workspaceDir: voiceWorkspace,
        appId: process.env.VOLC_APP_ID,
        accessToken: process.env.VOLC_ACCESS_KEY,
        gender: 'both',
      });
      selectedVoiceFemale = choice.female;
      selectedVoiceMale = choice.male;
      console.log(`  女声: ${selectedVoiceFemale}`);
      console.log(`  男声: ${selectedVoiceMale}`);
    } else {
      // 命令行选音色
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      console.log('\n请选择双人播客的音色：');
      selectedVoiceFemale = await selectVoice('female', rl);
      selectedVoiceMale = await selectVoice('male', rl);
      rl.close();
    }
  }

  // 脚本审核
  if (!skipReview) {
    console.log('\n--- 对话脚本预览 ---');
    for (const seg of script.segments) {
      const speakerName = seg.speaker === 'A' ? '女主持' : '男主持';
      console.log(`  ${speakerName}: ${seg.text}`);
    }
    console.log('---\n');
    console.log('如需修改，请编辑 script.json 后重新运行（加 --skip-review 跳过预览）');
    
    // 使用 readline 等待用户确认
    const readline = await import('readline');
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    await new Promise(resolve => {
      rl.question('确认继续生成音频？(Enter 继续 / Ctrl+C 取消) ', () => {
        rl.close();
        resolve();
      });
    });
  }
  
  // Step 3: 生成音频
  console.log('\n[3/5] 生成双人播客音频 ...');
  let audioFiles;
  if (backend === 'volc') {
    const volcOptions = {};
    if (selectedVoiceFemale) volcOptions.voiceFemale = selectedVoiceFemale;
    if (selectedVoiceMale) volcOptions.voiceMale = selectedVoiceMale;
    audioFiles = (await generateVolcPodcast(script.segments, workspaceDir, volcOptions)).audioFiles;
  } else {
    audioFiles = (await generateEdgeTTS(script.segments, workspaceDir)).audioFiles;
  }
  console.log(`  生成 ${audioFiles.length} 段音频`);
  
  // Step 4: 拼接音频 + 生成封面（MP4 时需要封面）
  console.log('\n[4/5] 拼接音频 ...');
  const podcastAudioPath = join(workspaceDir, 'podcast.mp3');
  concatAudio(audioFiles, podcastAudioPath);
  console.log(`  音频已拼接: ${podcastAudioPath}`);
  
  let coverPath = null;
  if (outputMp4) {
    console.log('  生成封面 ...');
    coverPath = join(workspaceDir, 'cover.jpg');
    generateCover(script.title, coverPath);
  }
  
  // Step 5: 输出最终文件
  let finalOutputPath;
  if (outputMp4) {
    console.log('\n[5/5] 封装 MP4 ...');
    const mp4Path = join(distDir, `${name}.mp4`);
    muxMP4(coverPath, podcastAudioPath, mp4Path);
    finalOutputPath = mp4Path;
  } else {
    console.log('\n[5/5] 复制 MP3 到输出目录 ...');
    const mp3Path = join(distDir, `${name}.mp3`);
    const { copyFileSync } = await import('fs');
    copyFileSync(podcastAudioPath, mp3Path);
    finalOutputPath = mp3Path;
  }
  
  console.log('\n========================================');
  console.log('  生成完成！');
  console.log('========================================');
  console.log(`  播客文件: ${finalOutputPath}`);
  if (coverPath) console.log(`  封面图:   ${coverPath}`);
  console.log(`  原始音频: ${podcastAudioPath}`);
  console.log('========================================\n');
  
  // 可选：上传到微信公众号素材库（音频+封面+标题，通过浏览器自动化）
  if (upload) {
    console.log('\n[upload] 上传音频到微信公众号素材库 ...');
    console.log(`  标题: ${script.title}`);
    console.log('  封面: 使用公众号账号头像（自动）');

    // 如果输入是草稿链接，上传后自动插入音频到草稿第一行
    const draftUrl = inputIsUrl ? inputFile : '';
    if (draftUrl) {
      console.log('  上传后将自动插入音频到草稿第一行');
    }

    try {
      const uploadScript = join(__dirname, 'upload_audio_to_wechat.py');
      const { execFileSync } = await import('child_process');
      const cmdArgs = [uploadScript, finalOutputPath, script.title];
      if (draftUrl) cmdArgs.push(draftUrl);
      execFileSync('python', cmdArgs, {
        cwd: projectRoot,
        encoding: 'utf-8',
        timeout: 900000,    // 15 分钟（含扫码登录 + 插入草稿）
        stdio: 'inherit',
      });
      console.log('  上传完成！可到公众号后台 → 素材管理 → 音频 查看');
      if (draftUrl) console.log('  音频已插入草稿第一行');
    } catch (e) {
      console.error('  上传失败:', e.message);
      const draftHint = draftUrl ? ` "${draftUrl}"` : '';
      console.log('  可手动运行: python scripts/upload_audio_to_wechat.py "' +
        finalOutputPath + '" "' + script.title + '"' + draftHint);
    }
  }
}

main().catch(err => {
  console.error('\n错误:', err.message);
  console.error(err.stack);
  process.exit(1);
});
