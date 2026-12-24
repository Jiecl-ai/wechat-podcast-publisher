/**
 * 封面生成模块
 * 使用 ffmpeg 生成 800x800 暖色调封面，仅包含标题文字
 */

import ffmpegPath from 'ffmpeg-static';
import { execFileSync } from 'child_process';
import { existsSync } from 'fs';

/**
 * 生成播客封面图
 * @param {string} title - 标题文字
 * @param {string} outputPath - 输出路径 (cover.jpg)
 */
export function generateCover(title, outputPath) {
  console.log(`  [cover] 生成封面: "${title}"`);
  
  // 暖色调渐变背景：深橙(#D2691E) → 琥珀(#F4A460)
  // 使用 ffmpeg 的 color 筛源 + drawtext 叠加文字
  // 分两步：先生成纯色背景，再叠加渐变和文字
  
  // 截断标题（避免太长）
  const displayTitle = title.length > 20 
    ? title.slice(0, 20) + '...' 
    : title;
  
  // 转义 drawtext 中的特殊字符
  const escapedTitle = displayTitle
    .replace(/\\/g, '\\\\')
    .replace(/:/g, '\\:')
    .replace(/'/g, "\\'")
    .replace(/%/g, '\\%');
  
  // 使用 Windows 系统自带字体
  const fontPath = 'C\\:/Windows/Fonts/msyh.ttc'; // 微软雅黑
  
  const args = [
    '-y',
    // 输入：纯色背景
    '-f', 'lavfi',
    '-i', `color=c=0xD2691E:s=800x800:d=1`,
    // 叠加渐变（使用 vignette 或 gradient filter）
    '-vf',
    [
      // 添加径向渐变效果：中心亮，边缘暗
      `geq=r='if(lt(p(X,Y),255),255,p(X,Y))':g='128+128*sin(X/800*PI/2)':b='64+64*cos(Y/800*PI/2)'`,
      // 叠加标题文字（居中）
      `drawtext=fontfile=${fontPath}:text='${escapedTitle}':fontsize=48:fontcolor=white:x=(w-text_w)/2:y=(h-text_h)/2:line_spacing=10:borderw=2:bordercolor=0x8B4513`,
      // 添加底部装饰条
      `drawbox=x=0:y=750:w=800:h=50:color=0x8B4513@0.6:t=fill`,
    ].join(','),
    '-frames:v', '1',
    '-q:v', '2',
    outputPath,
  ];
  
  console.log(`  [cover] 运行 ffmpeg ...`);
  const result = execFileSync(ffmpegPath, args, {
    encoding: 'utf-8',
    timeout: 30000,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  
  if (!existsSync(outputPath)) {
    throw new Error('封面生成失败：文件未创建');
  }
  
  console.log(`  [cover] 封面已生成: ${outputPath}`);
  return outputPath;
}
