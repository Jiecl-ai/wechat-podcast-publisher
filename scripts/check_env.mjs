#!/usr/bin/env node
/**
 * check_env.mjs - 环境检查 + 自动安装依赖
 *
 * 检查项目运行所需的所有依赖，缺失的自动安装。
 * 首次使用本技能时必须先运行此脚本。
 */

import { existsSync, readFileSync } from 'fs';
import { execSync } from 'child_process';
import { resolve } from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
// 智能查找项目根目录：
// - 如果脚本在 <project>/scripts/ 下，项目根是 scripts/ 的父目录
// - 如果脚本在 <project>/.trae/skills/<skill>/scripts/ 下，项目根是再往上 4 级
let projectRoot = resolve(__dirname, '..');
const possibleRoots = [
  resolve(__dirname, '..'),                                          // scripts/ 在项目根下
  resolve(__dirname, '..', '..', '..', '..', '..'),                  // .trae/skills/<skill>/scripts/
];
for (const root of possibleRoots) {
  if (existsSync(resolve(root, 'package.json')) || existsSync(resolve(root, '.env'))) {
    projectRoot = root;
    break;
  }
}
// 如果都没找到，默认用第一个
if (!existsSync(resolve(projectRoot, 'package.json'))) {
  for (const root of possibleRoots) {
    if (existsSync(resolve(root, 'package.json'))) {
      projectRoot = root;
      break;
    }
  }
}

const GREEN = '\x1b[32m';
const RED = '\x1b[31m';
const YELLOW = '\x1b[33m';
const RESET = '\x1b[0m';

function ok(msg) { console.log(`${GREEN}[OK]${RESET} ${msg}`); }
function fail(msg) { console.log(`${RED}[FAIL]${RESET} ${msg}`); }
function warn(msg) { console.log(`${YELLOW}[WARN]${RESET} ${msg}`); }
function info(msg) { console.log(`${msg}`); }

function runCmd(cmd, opts = {}) {
  try {
    return execSync(cmd, { encoding: 'utf-8', stdio: 'pipe', ...opts }).trim();
  } catch (e) {
    return null;
  }
}

function checkNode() {
  info('\n=== Node.js ===');
  const nodeVersion = runCmd('node --version');
  if (!nodeVersion) {
    fail('Node.js 未安装。请从 https://nodejs.org 下载安装');
    return false;
  }
  ok(`Node.js: ${nodeVersion}`);
  return true;
}

function checkNpmDeps() {
  info('\n=== npm 依赖 ===');
  const packageJsonPath = resolve(projectRoot, 'package.json');
  if (!existsSync(packageJsonPath)) {
    fail('package.json 不存在');
    return false;
  }
  const nodeModulesPath = resolve(projectRoot, 'node_modules');
  if (!existsSync(nodeModulesPath)) {
    warn('node_modules 不存在，正在安装依赖 ...');
    runCmd('npm install', { cwd: projectRoot, stdio: 'inherit' });
  }
  const pkg = JSON.parse(readFileSync(packageJsonPath, 'utf-8'));
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  let allOk = true;
  for (const dep of Object.keys(deps)) {
    if (existsSync(resolve(nodeModulesPath, dep))) {
      ok(`依赖: ${dep}`);
    } else {
      fail(`依赖缺失: ${dep}`);
      allOk = false;
    }
  }
  if (!allOk) {
    warn('正在重新安装依赖 ...');
    runCmd('npm install', { cwd: projectRoot, stdio: 'inherit' });
  }
  return true;
}

function checkPython() {
  info('\n=== Python ===');
  const pyVersion = runCmd('python --version') || runCmd('python3 --version');
  if (!pyVersion) {
    fail('Python 未安装。请从 https://python.org 下载安装 Python 3.10+');
    return false;
  }
  ok(`Python: ${pyVersion}`);
  return true;
}

function checkPipPackage(pkgName, importName = null) {
  const checkName = importName || pkgName;
  const result = runCmd(`python -c "import ${checkName}; print('${checkName} ok')"`);
  if (result && result.includes('ok')) {
    ok(`Python 包: ${pkgName}`);
    return true;
  } else {
    warn(`Python 包缺失: ${pkgName}，正在安装 ...`);
    const installResult = runCmd(`pip install ${pkgName}`, { stdio: 'inherit' });
    const recheck = runCmd(`python -c "import ${checkName}; print('ok')"`);
    if (recheck && recheck.includes('ok')) {
      ok(`Python 包: ${pkgName}（已安装）`);
      return true;
    }
    fail(`Python 包: ${pkgName}（安装失败）`);
    return false;
  }
}

function checkPythonDeps() {
  info('\n=== Python 依赖 ===');
  const packages = [
    ['playwright', 'playwright'],
    ['pywin32', 'win32gui'],
    ['pyperclip', 'pyperclip'],
    ['pyautogui', 'pyautogui'],
    ['uiautomation', 'uiautomation'],
  ];
  let allOk = true;
  for (const [pkgName, importName] of packages) {
    if (!checkPipPackage(pkgName, importName)) allOk = false;
  }
  return allOk;
}

function checkPlaywrightBrowser() {
  info('\n=== Playwright 浏览器 ===');
  const result = runCmd('python -c "from playwright.sync_api import sync_playwright; p = sync_playwright().start(); b = p.chromium.launch(headless=True); b.close(); p.stop(); print(\'ok\')"');
  if (result && result.includes('ok')) {
    ok('Playwright Chromium 浏览器');
    return true;
  } else {
    warn('Playwright Chromium 未安装，正在安装 ...');
    runCmd('python -m playwright install chromium', { stdio: 'inherit' });
    return true;
  }
}

function checkWxauto() {
  info('\n=== wxauto（PC微信自动化，可选） ===');
  const result = runCmd('python -c "import wxauto; print(wxauto.__version__)"');
  if (result && !result.includes('Error') && !result.includes('Traceback')) {
    ok(`wxauto: ${result}`);
  } else {
    warn('wxauto 未安装，正在从 GitHub 安装 ...');
    runCmd('pip install git+https://github.com/cluic/wxauto.git', { stdio: 'inherit' });
  }
  return true;
}

function checkEnvFile() {
  info('\n=== .env 配置 ===');
  const envPath = resolve(projectRoot, '.env');
  if (!existsSync(envPath)) {
    fail('.env 文件不存在');
    // 复制 .env.example
    const examplePath = resolve(projectRoot, '.env.example');
    if (existsSync(examplePath)) {
      info('已从 .env.example 创建 .env，请填写实际配置后重新运行');
      runCmd(`copy "${examplePath}" "${envPath}"`);
    }
    return false;
  }
  const content = readFileSync(envPath, 'utf-8');
  const requiredKeys = ['VOLC_APP_ID', 'VOLC_ACCESS_KEY', 'WECHAT_APP_ID', 'WECHAT_APP_SECRET'];
  let allOk = true;
  for (const key of requiredKeys) {
    const regex = new RegExp(`^${key}=(.+)$`, 'm');
    const match = content.match(regex);
    if (match && match[1].trim() && !match[1].includes('你的')) {
      ok(`${key}: 已配置`);
    } else {
      fail(`${key}: 未配置或仍为占位符`);
      allOk = false;
    }
  }
  if (!allOk) {
    info('请编辑 .env 填写实际配置：');
    info('  VOLC_APP_ID: 火山引擎 AppID（https://console.volcengine.com/speech/service/8）');
    info('  VOLC_ACCESS_KEY: 火山引擎 AccessKey');
    info('  WECHAT_APP_ID: 公众号 AppID（后台 → 设置与开发 → 基本配置）');
    info('  WECHAT_APP_SECRET: 公众号 AppSecret');
  }
  return allOk;
}

function checkWechatIpWhitelist() {
  info('\n=== 微信公众号 IP 白名单 ===');
  const ip = runCmd('curl -s https://api.ipify.org') || runCmd('curl -s https://ifconfig.me');
  if (ip) {
    info(`当前公网 IP: ${ip}`);
    warn(`请确认此 IP 已加入公众号 IP 白名单：`);
    info('  公众号后台 → 设置与开发 → 基本配置 → IP 白名单');
  }
}

function main() {
  console.log('========================================');
  console.log('  微信公众号推文双人播客 - 环境检查');
  console.log('========================================');

  let allOk = true;
  if (!checkNode()) allOk = false;
  if (!checkNpmDeps()) allOk = false;
  if (!checkPython()) allOk = false;
  if (!checkPythonDeps()) allOk = false;
  checkPlaywrightBrowser();
  checkWxauto();
  if (!checkEnvFile()) allOk = false;
  checkWechatIpWhitelist();

  console.log('\n========================================');
  if (allOk) {
    console.log('  ✅ 环境检查通过！可以开始使用');
  } else {
    console.log('  ❌ 部分检查未通过，请按提示修复');
  }
  console.log('========================================\n');
}

main();
