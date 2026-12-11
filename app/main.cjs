'use strict';

const { app, BrowserWindow, Menu, Tray, ipcMain, nativeImage, screen } = require('electron');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const APP_DIR = __dirname;
const WEB_DIR = path.join(APP_DIR, 'web');

// 单实例锁：重复双击 AsteriskPet.exe 时直接唤起现有诗音窗口，避免重复多开
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

const VK_LBUTTON = 0x01;
const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
let win32Api = null;
if (process.platform === 'win32') {
  try {
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll');
    const dwmapi = koffi.load('dwmapi.dll');
    const kernel32 = koffi.load('kernel32.dll');
    win32Api = {
      GetAsyncKeyState: user32.func('short __stdcall GetAsyncKeyState(int vKey)'),
      GetWindowLongW: user32.func('int __stdcall GetWindowLongW(uintptr_t hWnd, int nIndex)'),
      SetWindowLongW: user32.func('int __stdcall SetWindowLongW(uintptr_t hWnd, int nIndex, int dwNewLong)'),
      SetWindowPos: user32.func(
        'int __stdcall SetWindowPos(uintptr_t hWnd, void* hWndInsertAfter, int X, int Y, int cx, int cy, uint32 uFlags)'
      ),
      GetForegroundWindow: user32.func('uintptr_t __stdcall GetForegroundWindow()'),
      GetWindow: user32.func('uintptr_t __stdcall GetWindow(uintptr_t hWnd, uint32 uCmd)'),
      IsWindowVisible: user32.func('int __stdcall IsWindowVisible(uintptr_t hWnd)'),
      GetWindowTextW: user32.func('int __stdcall GetWindowTextW(uintptr_t hWnd, _Out_ uint16* lpString, int nMaxCount)'),
      GetWindowThreadProcessId: user32.func(
        'uint32 __stdcall GetWindowThreadProcessId(uintptr_t hWnd, _Out_ uint32* lpdwProcessId)'
      ),
      OpenProcess: kernel32.func('void* __stdcall OpenProcess(uint32 dwDesiredAccess, int bInheritHandle, uint32 dwProcessId)'),
      QueryFullProcessImageNameW: kernel32.func(
        'int __stdcall QueryFullProcessImageNameW(void* hProcess, uint32 dwFlags, _Out_ uint16* lpExeName, _Inout_ uint32* lpdwSize)'
      ),
      CloseHandle: kernel32.func('int __stdcall CloseHandle(void* hObject)'),
      DwmSetWindowAttribute: dwmapi.func(
        'long __stdcall DwmSetWindowAttribute(void* hWnd, uint32 dwAttribute, const uint32* pvAttribute, uint32 cbAttribute)'
      ),
    };
  } catch {
    win32Api = null;
  }
}

function isLeftMouseDown() {
  if (!win32Api) return false;
  try {
    return (win32Api.GetAsyncKeyState(VK_LBUTTON) & 0x8000) !== 0;
  } catch {
    return false;
  }
}

// ===== Win32 原生离线前台窗口场景识别（0 截屏、0 联网、耗时 <0.1ms） =====
const TITLE_BUF = new Uint16Array(512);
const EXE_BUF = new Uint16Array(512);

const IGNORED_SYSTEM_PROCS = new Set([
  'asteriskpet.exe',
  'textinputhost.exe',
  'shellexperiencehost.exe',
  'startmenuexperiencehost.exe',
  'searchhost.exe',
  'searchapp.exe',
  'lockapp.exe',
  'dwm.exe',
  'emosdfunction.exe',
  'autocathost.exe',
  'nvcontainer.exe',
  'nvidia overlay.exe',
  'nvidia share.exe',
  'gamebar.exe',
  'screenclippinghost.exe',
  'ctfmon.exe',
  'widgets.exe',
]);

function inspectHwndInfo(hwnd) {
  if (!win32Api || !hwnd) return null;
  try {
    const pidOut = new Uint32Array(1);
    win32Api.GetWindowThreadProcessId(hwnd, pidOut);
    const pid = pidOut[0] >>> 0;
    if (!pid || pid === process.pid) {
      return { isSelf: true, pid, procName: 'asteriskpet.exe', title: '' };
    }

    const titleLen = win32Api.GetWindowTextW(hwnd, TITLE_BUF, TITLE_BUF.length);
    const title = titleLen > 0 ? Buffer.from(TITLE_BUF.buffer, 0, titleLen * 2).toString('utf16le').trim() : '';

    let procName = '';
    const hProc = win32Api.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
    if (hProc) {
      try {
        const sizeInOut = new Uint32Array([EXE_BUF.length]);
        const ok = win32Api.QueryFullProcessImageNameW(hProc, 0, EXE_BUF, sizeInOut);
        if (ok && sizeInOut[0] > 0) {
          const full = Buffer.from(EXE_BUF.buffer, 0, sizeInOut[0] * 2).toString('utf16le');
          procName = path.basename(full).toLowerCase();
        }
      } finally {
        win32Api.CloseHandle(hProc);
      }
    }

    if (procName === 'asteriskpet.exe') {
      return { isSelf: true, hwnd: String(hwnd), pid, procName, title };
    }
    return { isSelf: false, hwnd: String(hwnd), pid, procName, title };
  } catch {
    return null;
  }
}

const BROWSER_PROCS = new Set([
  'msedge.exe',
  'chrome.exe',
  'qqbrowser.exe',
  'quark.exe',
  'firefox.exe',
  'brave.exe',
  'opera.exe',
  'arc.exe',
  '360se.exe',
  '360chrome.exe',
  'vivaldi.exe',
]);

// 通过 Windows UIAutomation 异步直读浏览器地址栏 URL 与当前选中标签名（无黑框、仅在浏览器窗口触发）
function readBrowserContextAsync(hwndStr) {
  return new Promise((resolve) => {
    if (!hwndStr || process.platform !== 'win32') {
      resolve(null);
      return;
    }
    const scriptPath = path.join(APP_DIR, 'read-browser-url.ps1');
    if (!fs.existsSync(scriptPath)) {
      resolve(null);
      return;
    }
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, String(hwndStr)],
      { windowsHide: true, timeout: 1800, maxBuffer: 65536 },
      (err, stdout) => {
        if (err || !stdout) {
          resolve(null);
          return;
        }
        try {
          const parsed = JSON.parse(String(stdout).trim());
          resolve(parsed);
        } catch {
          resolve(null);
        }
      }
    );
  });
}

let hasObservedRealForeground = false;

function readForegroundWindowInfo(allowZOrderFallback = false) {
  if (!win32Api) return null;
  try {
    const fg = win32Api.GetForegroundWindow();
    if (fg) {
      const info = inspectHwndInfo(fg);
      if (info && info.isSelf) {
        if (!allowZOrderFallback) return info;
      } else if (info && !IGNORED_SYSTEM_PROCS.has(info.procName) && (info.title || info.procName)) {
        hasObservedRealForeground = true;
        return info;
      }
    }

    if (!allowZOrderFallback) return null;

    // 仅在刚启动尚未捕获过真实前景窗口时，沿 Z-order 跳过所有透明/工具覆盖层找第一个普通应用窗口
    if (petWin && !petWin.isDestroyed()) {
      const hwndBuf = petWin.getNativeWindowHandle();
      const ownHwnd = hwndBuf.length === 8 ? hwndBuf.readBigUInt64LE(0) : BigInt(hwndBuf.readUInt32LE(0));
      let cur = win32Api.GetWindow(ownHwnd, 2); // GW_HWNDNEXT
      let hops = 0;
      while (cur && hops < 60) {
        hops++;
        if (win32Api.IsWindowVisible(cur)) {
          const exStyle = win32Api.GetWindowLongW(cur, -20) >>> 0;
          const isToolOrTransparent = (exStyle & 0x00000080) !== 0 || (exStyle & 0x00000020) !== 0;
          if (!isToolOrTransparent) {
            const info = inspectHwndInfo(cur);
            if (info && !info.isSelf && info.title && !IGNORED_SYSTEM_PROCS.has(info.procName)) {
              return info;
            }
          }
        }
        cur = win32Api.GetWindow(cur, 2);
      }
    }
    return null;
  } catch {
    return null;
  }
}

// 精细匹配规则：[正则(匹配进程或窗口标题), 专属语音category, 备用通用category, 精准中文展示名]
const SPECIFIC_GAME_RULES = [
  [/(clannad|クラナド)/i, 'game_clannad', 'screen_game', '正在玩《CLANNAD》'],
  [/(hoi4\.exe|hearts of iron|钢铁雄心|钢4|paradox launcher)/i, 'game_hoi4', 'screen_game', '正在玩《钢铁雄心 4》'],
  [/(cs2\.exe|csgo\.exe|counter-strike|反恐精英)/i, 'game_cs2', 'screen_game', '正在玩《CS2》'],
  [/(^cf\.exe$|crossfire|穿越火线|cf\.qq\.com)/i, 'game_cf', 'screen_game', '正在玩《穿越火线》'],
  [/(300英雄|300heroes|jumpw)/i, 'game_300', 'screen_game', '正在玩《300 英雄》'],
  [/(pokemon|宝可梦|口袋妖怪|pokemmo)/i, 'game_pokemon', 'screen_game', '正在玩《宝可梦》'],
  [/(yuanshen\.exe|genshinimpact\.exe|原神|genshin impact)/i, 'game_genshin', 'screen_game', '正在玩《原神》'],
  [/(starrail\.exe|星穹铁道|honkai: star rail)/i, 'game_starrail', 'screen_game', '正在玩《崩坏：星穹铁道》'],
  [/(zenlesszonezero\.exe|绝区零|zenless zone zero)/i, 'game_zzz', 'screen_game', '正在玩《绝区零》'],
  [/(client-win64-shipping\.exe.*wuthering|鸣潮|wuthering waves)/i, 'game_wuthering', 'screen_game', '正在玩《鸣潮》'],
  [/(明日方舟|arknights|endfield|终末地)/i, 'game_arknights', 'screen_game', '正在玩《明日方舟》'],
  [/(bluearchive|碧蓝档案|蔚蓝档案)/i, 'game_bluearchive', 'screen_game', '正在玩《蔚蓝档案》'],
  [/(league of legends\.exe|leagueclientux\.exe|英雄联盟)/i, 'game_lol', 'screen_game', '正在玩《英雄联盟》'],
  [/(valorant|无畏契约)/i, 'game_valorant', 'screen_game', '正在玩《无畏契约》'],
  [/(r5apex\.exe|apex legends)/i, 'game_apex', 'screen_game', '正在玩《Apex 英雄》'],
  [/(tslgame\.exe|pubg|绝地求生)/i, 'game_pubg', 'screen_game', '正在玩《绝地求生》'],
  [/(naraka|永劫无间)/i, 'game_naraka', 'screen_game', '正在玩《永劫无间》'],
  [/(deltaforce|df_launcher|三角洲行动)/i, 'game_deltaforce', 'screen_game', '正在玩《三角洲行动》'],
  [/(b1-win64-shipping\.exe|黑神话|black myth)/i, 'game_wukong', 'screen_game', '正在玩《黑神话：悟空》'],
  [/(eldenring\.exe|艾尔登法环|elden ring|sekiro\.exe|只狼|darksouls|黑暗之魂)/i, 'game_eldenring', 'screen_game', '正在玩魂系大作'],
  [/(cyberpunk2077\.exe|赛博朋克)/i, 'game_cyberpunk', 'screen_game', '正在玩《赛博朋克 2077》'],
  [/(bg3\.exe|bg3_dx11\.exe|博德之门|witcher3\.exe|巫师3|persona|女神异闻录|metaphor|暗喻幻想)/i, 'game_bg3', 'screen_game', '正在玩 RPG 大作'],
  [/(monsterhunter|mhw|怪物猎人)/i, 'game_mh', 'screen_game', '正在玩《怪物猎人》'],
  [/(minecraft|hmcl|pcl2|pcl\.exe|我的世界|terraria\.exe|泰拉瑞亚)/i, 'game_minecraft', 'screen_game', '正在玩《我的世界》'],
  [/(stardew valley|星露谷|animal crossing|牧场物语|rimworld|环世界|factorio|戴森球)/i, 'game_stardew', 'screen_game', '正在玩模拟种田游戏'],
  [/(balatro\.exe|小丑牌|slaythespire|杀戮尖塔|hades\.exe|hades2\.exe|哈迪斯|deadcells\.exe|死亡细胞)/i, 'game_balatro', 'screen_game', '正在玩肉鸽卡牌游戏'],
  [/(mahjongsoul|雀魂|jantama)/i, 'game_mahjong', 'screen_game', '正在打《雀魂麻将》'],
  [/(osu!\.exe|^osu!|maimai|phigros|muse dash|musedash)/i, 'game_osu', 'screen_game', '正在打音游'],
  [/(krkr|kirikiri|bgi\.exe|siglusengine|artemis|majiro|ethornell|galgame|visual novel|千恋万花|魔女的夜宴|苍之彼方|夏日口袋|summer pockets|steins;gate|命运石之门|柚子社|key社)/i, 'game_galgame', 'screen_game', '正在推 Galgame'],
  [/(dota2\.exe|dota 2|hearthstone\.exe|炉石传说|overwatch\.exe|守望先锋|wow\.exe|魔兽世界|ffxiv|最终幻想14|dnf\.exe|剑网3|逆水寒|warframe|destiny2|rainbowsix|tarkov)/i, 'game_dota', 'screen_game', '正在玩热门网游'],
  [/(xiaoji|小鸡模拟器|mumuplayer|ldplayer|bluestacks|nox\.exe|yuzu|ryujinx|雷电模拟器|mumu模拟器)/i, 'app_emulator', 'screen_game', '正在用模拟器玩游戏'],
  [/(steam\.exe|steamwebhelper\.exe|epicgameslauncher\.exe|wegame\.exe|battle\.net\.exe|riotclient|hoyolauncher|hyp\.exe)/i, 'app_steam', 'screen_game', '正在逛 Steam / 游戏库'],
  [/(bh3\.exe|崩坏3|snowbreak|尘白禁区|gf2_exilium|少女前线2|nikke\.exe|战双帕弥什|无限暖暖|palworld|幻兽帕鲁|hollow_knight|空洞骑士|helldivers2|gta5|rdr2|vrchat)/i, 'screen_game', 'screen_game', '正在玩热门游戏'],
];

function classifyActivity(procName, rawTitle) {
  const proc = (procName || '').toLowerCase();
  const title = (rawTitle || '').toLowerCase();
  const combined = `${proc} ${title}`;

  // 0. Antigravity 桌面端优先识别（避免窗口标题里出现其他关键词被误分）
  if (proc === 'antigravity.exe') {
    return { category: 'app_antigravity', fallbackCategory: 'screen_code', label: '正在用 Antigravity 开发' };
  }

  // 1. 专属诗音 / eden* / Live2D 彩蛋
  if (/(诗音|shion|eden\*|asterisk|langcore|live2d)/i.test(title)) {
    return { category: 'screen_shion', fallbackCategory: 'screen_shion', label: '在看诗音相关内容' };
  }

  // 2. 电脑本地语音工作台 / GPT-SoVITS（专属调侃彩蛋）
  if (/(localtts|gpt-sovits|本地语音工作台|127\.0\.0\.1:987|shion_ui)/i.test(combined)) {
    return { category: 'app_localtts', fallbackCategory: 'screen_create', label: '正在用本地语音工作台' };
  }

  // 3. 热门与本机游戏精准识别
  for (const [pattern, cat, fb, label] of SPECIFIC_GAME_RULES) {
    if (pattern.test(combined)) {
      return { category: cat, fallbackCategory: fb, label };
    }
  }

  // 4. 收藏夹特色网站与市面热门站点精准识别（同时兼容中文网页标题 + 地址栏 URL 域名）
  if (/(ctf-wiki|\bctf\b|anquanke|安全客|t00ls|exploit-db|渗透|靶场|web安全|网安|xiaodi8)/i.test(combined)) {
    return { category: 'site_sec_ctf', fallbackCategory: 'screen_code', label: '正在钻研 CTF / 网安' };
  }
  if (/(fofa|zoomeye|钟馗之眼|hunter\.qianxin|鹰图|ip探针|iculture|reg007|whoer|ngrok)/i.test(combined)) {
    return { category: 'site_sec_search', fallbackCategory: 'screen_code', label: '正在用空间测绘工具' };
  }
  if (/(52pojie|吾爱破解|逆向|ida64|x64dbg|cheat engine|frida)/i.test(combined)) {
    return { category: 'site_52pojie', fallbackCategory: 'screen_code', label: '正在看吾爱破解 / 逆向' };
  }
  if (/(lmarena|chatbot arena)/i.test(combined)) {
    return { category: 'app_lmarena', fallbackCategory: 'screen_code', label: '正在逛 LMArena 测模型' };
  }
  if (/(chatgpt|openai|claude|deepseek|gemini|豆包|doubao|copilot|kimi|通义千问|codex|minimax|ollama|lm studio)/i.test(combined)) {
    return { category: 'app_ai_chat', fallbackCategory: 'screen_code', label: '正在和 AI 助手交流' };
  }
  if (/(github|gitee|gitlab)/i.test(combined)) {
    return { category: 'site_github', fallbackCategory: 'screen_code', label: '正在逛 GitHub / 开源库' };
  }
  if (/(csdn|菜鸟教程|runoob|w3schools|sql之母|sqlmother|stackoverflow|bookstack|书栈网|leetcode|力扣)/i.test(combined)) {
    return { category: 'site_csdn', fallbackCategory: 'screen_code', label: '正在看技术博客教程' };
  }
  if (/(哔哩哔哩|bilibili|b站|acfun)/i.test(combined) || proc === 'bilibili.exe') {
    return { category: 'site_bilibili', fallbackCategory: 'screen_video', label: '正在刷 B 站' };
  }
  if (/(抖音|douyin|tiktok)/i.test(combined)) {
    return { category: 'site_douyin', fallbackCategory: 'screen_video', label: '正在刷抖音' };
  }
  if (/(youtube)/i.test(combined) && !/youtube music/i.test(combined)) {
    return { category: 'site_youtube', fallbackCategory: 'screen_video', label: '正在看 YouTube' };
  }
  if (/(age动漫|agemys|樱花动漫|trace\.moe|bangumi|番组计划|dandanplay|弹弹play|番剧|新番)/i.test(combined)) {
    return { category: 'site_anime', fallbackCategory: 'screen_video', label: '正在追番看动漫' };
  }
  if (/(电影天堂|dytt|电影先生|dyxs|豆瓣|douban|蜂鸟影院|爱奇艺|iqiyi|腾讯视频|v\.qq|优酷|youku|芒果tv|netflix|斗鱼|douyu|虎牙|huya|twitch)/i.test(combined)) {
    return { category: 'site_movie', fallbackCategory: 'screen_video', label: '正在挑电影 / 追剧' };
  }
  if (/(知乎|zhihu)/i.test(combined)) {
    return { category: 'site_zhihu', fallbackCategory: 'screen_browser', label: '正在逛知乎' };
  }
  if (/(微博|weibo|今日头条|toutiao|搜狐|sohu|百家号)/i.test(combined)) {
    return { category: 'site_weibo', fallbackCategory: 'screen_browser', label: '正在看新闻热搜' };
  }
  if (/(小红书|xiaohongshu)/i.test(combined)) {
    return { category: 'site_xiaohongshu', fallbackCategory: 'screen_browser', label: '正在刷小红书' };
  }
  if (/(贴吧|tieba|\bnga\b|小鸡词典|jikipedia)/i.test(combined)) {
    return { category: 'site_tieba', fallbackCategory: 'screen_browser', label: '正在逛论坛贴吧' };
  }
  if (/(pixiv|wallhaven|必应每日高清壁纸|pexels|花瓣)/i.test(combined)) {
    return { category: 'site_pixiv', fallbackCategory: 'screen_browser', label: '正在看插画壁纸站' };
  }
  if (/(淘宝|taobao|天猫|tmall|京东|jd\.com|拼多多|pinduoduo|闲鱼)/i.test(combined)) {
    return { category: 'site_shopping', fallbackCategory: 'screen_browser', label: '正在逛网购挑东西' };
  }
  if (/(chaoxing|超星|学习通|ocs\.exe|ocs desktop)/i.test(combined)) {
    return { category: 'app_chaoxing', fallbackCategory: 'site_study_exam', label: '正在刷超星网课' };
  }
  if (/(百度文库|wenku|人人文库|renrendoc|道客巴巴|doc88|考研|专升本|软考|高等数学|真题)/i.test(combined)) {
    return { category: 'site_study_exam', fallbackCategory: 'screen_work', label: '正在刷题备考' };
  }
  if (/(文案狗|wenangou|光厂|vjshi|易撰|yizhuan|句子控|juzikong|创客贴|chuangkit|巨量创意|梅花网|写作猫|xiezuocat|墨星写作|找台词|33台词|新媒体)/i.test(combined)) {
    return { category: 'site_media_create', fallbackCategory: 'screen_create', label: '正在找自媒体文案素材' };
  }
  if (/(书格|shuge|古诗文|gushiwen|小说|xiaoshuo|书屋|翠微居|起点|qidian|晋江)/i.test(combined)) {
    return { category: 'site_novel', fallbackCategory: 'screen_browser', label: '正在看小说 / 文学' };
  }
  if (/(耳聆网|ear0|语音合成|azure.*语音)/i.test(combined)) {
    return { category: 'site_audio_res', fallbackCategory: 'screen_create', label: '正在找音效语音素材' };
  }
  if (/(aconvert|临时邮箱|24mail|异次元软件|iplaysoft|短链接|视频去水印)/i.test(combined)) {
    return { category: 'site_tools', fallbackCategory: 'screen_work', label: '正在用效率小工具' };
  }
  if (/(美团|meituan|饿了么|ele\.me|大众点评)/i.test(combined)) {
    return { category: 'site_meituan', fallbackCategory: 'screen_browser', label: '正在看美团外卖' };
  }
  if (/(助学贷款|cdb\.com\.cn|银行|支付宝|alipay|缴费)/i.test(combined)) {
    return { category: 'site_finance', fallbackCategory: 'screen_work', label: '正在办理重要事务' };
  }
  if (/(幻想次元|hxcy|萌娘百科|moegirl|bilibili999|\bacg\b)/i.test(combined)) {
    return { category: 'site_acg_forum', fallbackCategory: 'screen_browser', label: '正在逛二次元社区' };
  }
  if (/(无修正|無修正|成人|理论片|gaott|18\+|nsfw|hentai|pornhub|e-hentai|nhentai)/i.test(combined)) {
    return { category: 'site_secret_tease', fallbackCategory: 'screen_browser', label: '在看神秘网页…' };
  }

  // 5. 本机专属软件 & 主流桌面应用精准识别
  if (/(antigravity\.exe|antigravity)/i.test(combined)) {
    return { category: 'app_antigravity', fallbackCategory: 'screen_code', label: '正在用 Antigravity 开发' };
  }
  if (/(^code\.exe$|^cursor\.exe$|windsurf\.exe|trae\.exe|devenv\.exe|idea64\.exe|pycharm64\.exe|webstorm64\.exe|clion64\.exe|goland64\.exe|rider64\.exe|visual studio)/i.test(combined)) {
    return { category: 'app_vscode', fallbackCategory: 'screen_code', label: '正在写代码' };
  }
  if (/(windowsterminal\.exe|^wt\.exe$|powershell\.exe|pwsh\.exe|^cmd\.exe$|git-bash|mintty|wsl\.exe|tabby|xshell|finalshell)/i.test(proc)) {
    return { category: 'app_terminal', fallbackCategory: 'screen_code', label: '正在敲终端命令' };
  }
  if (/(photoshop\.exe|adobe photoshop)/i.test(combined)) {
    return { category: 'app_photoshop', fallbackCategory: 'screen_create', label: '正在用 Photoshop 修图' };
  }
  if (/(blender\.exe|cinema 4d|maya\.exe|3dsmax|zbrush|mikumikudance)/i.test(combined)) {
    return { category: 'app_blender', fallbackCategory: 'screen_create', label: '正在用 Blender 建模' };
  }
  if (/(renpy|ren'py)/i.test(combined)) {
    return { category: 'app_renpy', fallbackCategory: 'screen_create', label: '正在用 RenPy 做游戏' };
  }
  if (/(magpie\.exe|magpie)/i.test(combined)) {
    return { category: 'app_magpie', fallbackCategory: 'screen_game', label: '正在用 Magpie 画面超分' };
  }
  if (/(clash-verge|clash verge|wireguard|v2rayn|mihomo)/i.test(combined)) {
    return { category: 'app_clash', fallbackCategory: 'screen_work', label: '正在调整网络代理' };
  }
  if (/(baidunetdisk|百度网盘|pan\.baidu\.com|quark\.exe.*网盘|夸克网盘)/i.test(combined)) {
    return { category: 'app_baidudisk', fallbackCategory: 'screen_work', label: '正在用网盘传输文件' };
  }
  if (/(^qq\.exe$|^tim\.exe$)/i.test(proc)) {
    return { category: 'app_qq', fallbackCategory: 'screen_chat', label: '正在聊 QQ' };
  }
  if (/(wechat\.exe|weixin\.exe|微信)/i.test(combined)) {
    return { category: 'app_wechat', fallbackCategory: 'screen_chat', label: '正在聊微信' };
  }
  if (/(telegram\.exe|discord\.exe|kook\.exe|slack\.exe)/i.test(proc)) {
    return { category: 'app_telegram', fallbackCategory: 'screen_chat', label: '正在逛 Telegram / Discord' };
  }
  if (/(feishu\.exe|lark\.exe|dingtalk\.exe|wxwork\.exe|wemeetapp\.exe|zoom\.exe)/i.test(proc)) {
    return { category: 'screen_chat', fallbackCategory: 'screen_work', label: '正在沟通协作' };
  }
  if (/(qqmusic\.exe|qq音乐)/i.test(combined)) {
    return { category: 'app_qqmusic', fallbackCategory: 'screen_music', label: '正在用 QQ 音乐听歌' };
  }
  if (/(cloudmusic\.exe|网易云音乐|spotify\.exe|foobar2000|lx-music|kugou|kuwo|youtube music)/i.test(combined)) {
    return { category: 'app_cloudmusic', fallbackCategory: 'screen_music', label: '正在听音乐' };
  }
  if (/(z-library|zlibrary|calibre|kindle|koodo|neatreader)/i.test(combined)) {
    return { category: 'app_zlibrary', fallbackCategory: 'screen_work', label: '正在逛 Z-Library 找书' };
  }
  if (/(mailmaster|网易邮箱|proton\.me|tuta\.com|outlook\.exe|foxmail|thunderbird)/i.test(combined)) {
    return { category: 'app_mail', fallbackCategory: 'screen_work', label: '正在查收邮件' };
  }
  if (/(^uu\.exe$|uubooster|uu加速器|uu远程|todesk|sunlogin|向日葵|parsec)/i.test(combined)) {
    return { category: 'app_uu', fallbackCategory: 'screen_game', label: '正在用 UU 加速 / 远控' };
  }
  if (/(jianyingpro\.exe|剪映|capcut|premiere|afterfx\.exe|resolve\.exe|达芬奇|obs64\.exe)/i.test(combined)) {
    return { category: 'app_jianying', fallbackCategory: 'screen_create', label: '正在剪辑视频' };
  }
  if (/(jijidown|唧唧|jianpian|荐片|potplayermini|mpv\.exe|vlc\.exe)/i.test(combined)) {
    return { category: 'app_jijidown', fallbackCategory: 'screen_video', label: '正在看本地影片 / 下载' };
  }
  if (/(winword\.exe|excel\.exe|powerpnt\.exe|^wps\.exe$|^et\.exe$|^wpp\.exe$|onenote\.exe|obsidian\.exe|notion\.exe|typora\.exe|acrobat\.exe|foxit|sumatrapdf\.exe|notepad\.exe)/i.test(proc)) {
    return { category: 'app_office', fallbackCategory: 'screen_work', label: '正在处理文档笔记' };
  }
  if (/(clipstudiopaint\.exe|^sai2?\.exe$|krita\.exe|aseprite\.exe|illustrator\.exe|figma\.exe|unity\.exe|unrealeditor\.exe|godot|fl64\.exe|comfyui|stable diffusion)/i.test(combined)) {
    return { category: 'screen_create', fallbackCategory: 'screen_create', label: '正在画画创作' };
  }

  // 6. 通用浏览器
  if (/(msedge\.exe|chrome\.exe|firefox\.exe|brave\.exe|opera\.exe|arc\.exe|360se\.exe|qqbrowser\.exe|quark\.exe|vivaldi\.exe)/i.test(proc)) {
    return { category: 'screen_browser', fallbackCategory: 'screen_browser', label: '正在浏览网页' };
  }

  // 7. 桌面放空 / 文件整理
  if (proc === 'explorer.exe' || !proc) {
    return {
      category: 'screen_desktop',
      fallbackCategory: 'screen_desktop',
      label: title && title !== 'program manager' ? '正在整理文件' : '在桌面放空',
    };
  }

  return { category: 'screen_browser', fallbackCategory: 'screen_browser', label: '正在专注电脑' };
}

let lastObservedRaw = { hwnd: '', procName: '', title: '' };
let lastObservedActivity = {
  category: 'screen_desktop',
  fallbackCategory: 'screen_desktop',
  label: '在桌面放空',
  changedAt: Date.now(),
  updatedAt: Date.now(),
};

function updateActivityState(classified) {
  const now = Date.now();
  if (classified.category !== lastObservedActivity.category) {
    lastObservedActivity = {
      category: classified.category,
      fallbackCategory: classified.fallbackCategory || classified.category,
      label: classified.label,
      changedAt: now,
      updatedAt: now,
    };
  } else {
    lastObservedActivity.fallbackCategory = classified.fallbackCategory || classified.category;
    lastObservedActivity.label = classified.label;
    lastObservedActivity.updatedAt = now;
  }
  return lastObservedActivity;
}

function pollForegroundActivity(allowZOrderFallback = false) {
  const info = readForegroundWindowInfo(allowZOrderFallback);
  if (!info || info.isSelf) return lastObservedActivity;
  lastObservedRaw = { hwnd: info.hwnd || '', procName: info.procName || '', title: info.title || '' };
  const classified = classifyActivity(info.procName, info.title);
  return updateActivityState(classified);
}

// 保持 Electron 原生纯净 transparent + frame:false + thickFrame:false 透明管道，
// 不强行篡改 GWL_STYLE 或发送 SWP_FRAMECHANGED，从根源杜绝 Win11 顶部白色标题栏残留框！
function applyWin32FramelessFix(targetWin) {
  if (!win32Api || !targetWin || targetWin.isDestroyed()) return;
  try {
    const hwndBuf = targetWin.getNativeWindowHandle();
    const hwnd = hwndBuf.length === 8 ? hwndBuf.readBigUInt64LE(0) : BigInt(hwndBuf.readUInt32LE(0));
    const DWMWA_WINDOW_CORNER_PREFERENCE = 33;
    const DWMWA_BORDER_COLOR = 34;
    const cornerDoNotRound = new Uint32Array([1]);
    const borderNone = new Uint32Array([0xfffffffe]);
    win32Api.DwmSetWindowAttribute(hwnd, DWMWA_WINDOW_CORNER_PREFERENCE, cornerDoNotRound, 4);
    win32Api.DwmSetWindowAttribute(hwnd, DWMWA_BORDER_COLOR, borderNone, 4);
  } catch {
    // 忽略平台不兼容错误
  }
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
};

function startStaticServer() {
  return new Promise((resolve, reject) => {
    const webRoot = path.resolve(WEB_DIR);
    const server = http.createServer((req, res) => {
      const reqPath = decodeURIComponent((req.url || '/').split('?')[0]);
      const rel = (reqPath === '/' ? 'index.html' : reqPath).replace(/^[/\\]+/, '');
      const fullPath = path.resolve(webRoot, rel);
      if (!fullPath.startsWith(webRoot) || !fs.existsSync(fullPath)) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
      const stat = fs.statSync(fullPath);
      if (stat.isDirectory()) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }

      const ext = path.extname(fullPath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      const range = req.headers.range;

      // 支持 Range 分段请求，保证 MP3 音频 seek 与重播零卡顿
      if (range && (ext === '.mp3' || ext === '.wav' || ext === '.ogg')) {
        const parts = range.replace(/bytes=/, '').split('-');
        const start = Math.max(0, parseInt(parts[0], 10) || 0);
        const end = parts[1] ? Math.min(stat.size - 1, parseInt(parts[1], 10)) : stat.size - 1;
        res.writeHead(206, {
          'Content-Range': `bytes ${start}-${end}/${stat.size}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': end - start + 1,
          'Content-Type': contentType,
          'Cache-Control': 'no-cache',
        });
        fs.createReadStream(fullPath, { start, end }).pipe(res);
        return;
      }

      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': stat.size,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-cache',
      });
      fs.createReadStream(fullPath).pipe(res);
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

// ===== 持久化本地偏好设置 =====
function getSettingsPath() {
  return path.join(app.getPath('userData'), 'asterisk-pet-settings.json');
}

const DEFAULT_SETTINGS = {
  alwaysOnTop: true,
  followCursor: true,
  expressionId: 'default',
  volume: 0.85,
  muted: false,
  autoChatter: true,
  screenWatch: true,
  screenWatchPace: 'normal', // 'active' | 'normal' | 'chill'
  ambientSakura: false,
  bounds: null,
  stats: null,
};

let settings = { ...DEFAULT_SETTINGS };
let saveSettingsTimer = null;

function loadSettingsFromDisk() {
  try {
    const p = getSettingsPath();
    if (fs.existsSync(p)) {
      const parsed = JSON.parse(fs.readFileSync(p, 'utf-8'));
      if (parsed && typeof parsed === 'object') {
        settings = { ...DEFAULT_SETTINGS, ...parsed };
      }
    }
  } catch {
    settings = { ...DEFAULT_SETTINGS };
  }
}

function scheduleSaveSettings() {
  if (saveSettingsTimer) clearTimeout(saveSettingsTimer);
  saveSettingsTimer = setTimeout(() => {
    saveSettingsTimer = null;
    try {
      const p = getSettingsPath();
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, JSON.stringify(settings, null, 2), 'utf-8');
    } catch {
      // 忽略写入异常
    }
  }, 260);
}

function loadVoiceManifest() {
  try {
    const vp = path.join(WEB_DIR, 'voices', 'voices.json');
    if (fs.existsSync(vp)) {
      const list = JSON.parse(fs.readFileSync(vp, 'utf-8'));
      if (Array.isArray(list)) return list;
    }
  } catch {
    // 忽略
  }
  return [];
}

let petWin = null;
let tray = null;
let serverHandle = null;
let clickThroughLocked = false;
let dragging = false;
let dragOffset = { x: 0, y: 0 };
let quittingNow = false;
let voiceManifest = [];

function getDefaultBounds() {
  const work = screen.getPrimaryDisplay().workArea;
  const height = Math.round(Math.min(680, Math.max(480, work.height * 0.62)));
  const width = Math.round(height * 0.78);
  return {
    x: work.x + work.width - width - 32,
    y: work.y + work.height - height - 12,
    width,
    height,
  };
}

function getSafeInitialBounds() {
  const def = getDefaultBounds();
  const saved = settings.bounds;
  if (!saved || typeof saved.x !== 'number' || typeof saved.y !== 'number') {
    return def;
  }
  const w = Math.round(Math.min(760, Math.max(260, Number(saved.width) || def.width)));
  const h = Math.round(Math.min(980, Math.max(330, Number(saved.height) || def.height)));
  const cx = saved.x + w / 2;
  const cy = saved.y + h / 2;
  const matched = screen.getAllDisplays().some((d) => {
    const wa = d.workArea;
    return cx >= wa.x && cx <= wa.x + wa.width && cy >= wa.y && cy <= wa.y + wa.height;
  });
  if (!matched) return def;
  return { x: Math.round(saved.x), y: Math.round(saved.y), width: w, height: h };
}

function sendCommand(type, value) {
  if (petWin && !petWin.isDestroyed()) {
    petWin.webContents.send('pet:command', { type, value });
  }
}

function requestGracefulQuit() {
  if (quittingNow) {
    app.quit();
    return;
  }
  quittingNow = true;
  if (petWin && !petWin.isDestroyed()) {
    sendCommand('goodbye-quit');
    setTimeout(() => {
      app.quit();
    }, 3100);
  } else {
    app.quit();
  }
}

function buildVoiceSubmenu() {
  const origList = voiceManifest.filter((v) => v.source === 'original_game_voice');
  const appList = voiceManifest.filter((v) => String(v.id || '').startsWith('app_'));
  const gameList = voiceManifest.filter((v) => String(v.id || '').startsWith('game_'));
  const siteList = voiceManifest.filter((v) => String(v.id || '').startsWith('site_'));
  const screenList = voiceManifest.filter((v) => String(v.id || '').startsWith('screen_'));
  const dailyList = voiceManifest.filter(
    (v) =>
      v.source !== 'original_game_voice' &&
      !String(v.id || '').startsWith('app_') &&
      !String(v.id || '').startsWith('game_') &&
      !String(v.id || '').startsWith('site_') &&
      !String(v.id || '').startsWith('screen_')
  );

  const toItem = (v) => ({
    label: `${v.source === 'original_game_voice' ? '✨ ' : '♪ '}${v.title}`,
    click: () => sendCommand('play-voice', v.id),
  });

  const items = [
    { label: '👀 看看我现在在干嘛', click: () => sendCommand('peek-screen') },
    { label: '💬 随机和诗音聊一句', click: () => sendCommand('random-chat') },
    { type: 'separator' },
  ];
  if (origList.length) items.push({ label: `✨ 《eden*》原版原声典藏（${origList.length}条）`, submenu: origList.map(toItem) });
  if (dailyList.length) items.push({ label: `🌸 日常互动与原味性格（${dailyList.length}条）`, submenu: dailyList.map(toItem) });
  if (appList.length) items.push({ label: `💻 电脑软件专属评价（${appList.length}条）`, submenu: appList.map(toItem) });
  if (gameList.length) items.push({ label: `🎮 热门游戏专属评价（${gameList.length}条）`, submenu: gameList.map(toItem) });
  if (siteList.length) items.push({ label: `🌐 收藏夹与热门网站（${siteList.length}条）`, submenu: siteList.map(toItem) });
  if (screenList.length) items.push({ label: `👀 通用屏幕场景（${screenList.length}条）`, submenu: screenList.map(toItem) });
  return items;
}

function buildMenu() {
  const exprItems = [
    ['默认微笑', 'default'],
    ['开心笑眼', 'happy'],
    ['俏皮眨眼', 'amused'],
    ['鼓腮害羞', 'shy'],
    ['星芒惊喜', 'surprised'],
    ['专注凝视', 'focused'],
    ['慵懒困倦', 'sleepy'],
    ['得意坏笑', 'smug'],
  ].map(([label, id]) => ({
    label,
    type: 'radio',
    checked: settings.expressionId === id,
    click: () => {
      settings.expressionId = id;
      sendCommand('expression', id);
      scheduleSaveSettings();
      refreshTrayMenu();
    },
  }));

  const volumeItems = [
    ['100% 清晰', 1.0],
    ['85% 舒适（默认）', 0.85],
    ['55% 轻柔', 0.55],
    ['30% 低声伴读', 0.3],
  ].map(([label, vol]) => ({
    label,
    type: 'radio',
    checked: !settings.muted && Math.abs(settings.volume - vol) < 0.08,
    click: () => {
      settings.volume = vol;
      settings.muted = false;
      sendCommand('volume', vol);
      scheduleSaveSettings();
      refreshTrayMenu();
    },
  }));
  volumeItems.push(
    { type: 'separator' },
    {
      label: '静音',
      type: 'checkbox',
      checked: settings.muted,
      click: (item) => {
        settings.muted = item.checked;
        sendCommand('mute', settings.muted);
        scheduleSaveSettings();
        refreshTrayMenu();
      },
    }
  );

  const watchSubmenu = [
    {
      label: '👀 立刻看看我在干嘛',
      click: () => sendCommand('peek-screen'),
    },
    { type: 'separator' },
    {
      label: '开启自动看屏陪伴',
      type: 'checkbox',
      checked: settings.screenWatch,
      click: (item) => {
        settings.screenWatch = item.checked;
        sendCommand('screen-watch', { enabled: settings.screenWatch, pace: settings.screenWatchPace });
        scheduleSaveSettings();
        refreshTrayMenu();
      },
    },
    { type: 'separator' },
    ...[
      ['活跃（约 1~2 分钟看一眼）', 'active'],
      ['适中（约 2.5~4 分钟，默认）', 'normal'],
      ['偶尔（约 5~8 分钟看一眼）', 'chill'],
    ].map(([label, pace]) => ({
      label,
      type: 'radio',
      checked: settings.screenWatchPace === pace,
      click: () => {
        settings.screenWatch = true;
        settings.screenWatchPace = pace;
        sendCommand('screen-watch', { enabled: true, pace });
        scheduleSaveSettings();
        refreshTrayMenu();
      },
    })),
  ];

  return Menu.buildFromTemplate([
    { label: '🌸 诗音 Shion · 42层 Live2D 桌宠', enabled: false },
    { type: 'separator' },
    {
      label: '👀 看看我现在在干嘛',
      click: () => sendCommand('peek-screen'),
    },
    { label: `🎵 诗音语音点播（${voiceManifest.length}条日语）`, submenu: buildVoiceSubmenu() },
    { label: '😊 切换常驻表情', submenu: exprItems },
    {
      label: '🍅 诗音陪伴番茄钟',
      submenu: [
        {
          label: '开始 25 分钟专注',
          click: () => sendCommand('pomodoro', { action: 'start', sec: 1500, mode: 'focus', label: '25 分钟专注' }),
        },
        {
          label: '开始 15 分钟短专注',
          click: () => sendCommand('pomodoro', { action: 'start', sec: 900, mode: 'focus', label: '15 分钟短专注' }),
        },
        {
          label: '开始 5 分钟休息',
          click: () => sendCommand('pomodoro', { action: 'start', sec: 300, mode: 'break', label: '5 分钟休息' }),
        },
        { type: 'separator' },
        {
          label: '停止当前计时',
          click: () => sendCommand('pomodoro', { action: 'stop' }),
        },
      ],
    },
    { label: '🔊 语音音量', submenu: volumeItems },
    { type: 'separator' },
    { label: '👀 时不时看屏陪伴设置', submenu: watchSubmenu },
    {
      label: '🫧 空闲自动轻声闲聊',
      type: 'checkbox',
      checked: settings.autoChatter,
      click: (item) => {
        settings.autoChatter = item.checked;
        sendCommand('auto-chatter', settings.autoChatter);
        scheduleSaveSettings();
        refreshTrayMenu();
      },
    },
    {
      label: '🌸 樱花微飘氛围特效',
      type: 'checkbox',
      checked: settings.ambientSakura,
      click: (item) => {
        settings.ambientSakura = item.checked;
        sendCommand('sakura', settings.ambientSakura);
        scheduleSaveSettings();
        refreshTrayMenu();
      },
    },
    {
      label: '🧭 鼠标跟随转头',
      type: 'checkbox',
      checked: settings.followCursor,
      click: (item) => {
        settings.followCursor = item.checked;
        sendCommand('follow', settings.followCursor);
        scheduleSaveSettings();
        refreshTrayMenu();
      },
    },
    {
      label: '📌 窗口始终置顶',
      type: 'checkbox',
      checked: settings.alwaysOnTop,
      click: (item) => {
        settings.alwaysOnTop = item.checked;
        if (petWin && !petWin.isDestroyed()) {
          petWin.setMenu(null);
  petWin.setMenuBarVisibility(false);
  petWin.setAlwaysOnTop(settings.alwaysOnTop, 'screen-saver');
        }
        scheduleSaveSettings();
        refreshTrayMenu();
      },
    },
    {
      label: '🔒 完全穿透锁定（防误触）',
      type: 'checkbox',
      checked: clickThroughLocked,
      click: (item) => {
        clickThroughLocked = item.checked;
        if (petWin && !petWin.isDestroyed()) {
          petWin.setIgnoreMouseEvents(clickThroughLocked, { forward: !clickThroughLocked });
        }
        refreshTrayMenu();
      },
    },
    { type: 'separator' },
    {
      label: '重置位置与大小',
      click: () => {
        if (petWin && !petWin.isDestroyed()) {
          const def = getDefaultBounds();
          petWin.setBounds(def);
          settings.bounds = def;
          scheduleSaveSettings();
        }
      },
    },
    { label: '提示：摸头/戳脸互动｜直接拖动移位｜滚轮缩放', enabled: false },
    { type: 'separator' },
    {
      label: '退出诗音桌宠',
      click: () => requestGracefulQuit(),
    },
  ]);
}

function refreshTrayMenu() {
  if (tray) tray.setContextMenu(buildMenu());
}

app.on('second-instance', () => {
  if (petWin && !petWin.isDestroyed()) {
    petWin.show();
    petWin.setMenu(null);
  petWin.setMenuBarVisibility(false);
  petWin.setAlwaysOnTop(settings.alwaysOnTop, 'screen-saver');
    sendCommand('peek-screen');
  }
});

app.whenReady().then(async () => {
  loadSettingsFromDisk();
  voiceManifest = loadVoiceManifest();

  const { server, port } = await startStaticServer();
  serverHandle = server;

  const bounds = getSafeInitialBounds();
  petWin = new BrowserWindow({
    ...bounds,
    title: '',
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    thickFrame: false,
    hasShadow: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    skipTaskbar: true,
    alwaysOnTop: settings.alwaysOnTop,
    webPreferences: {
      preload: path.join(APP_DIR, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  petWin.setMenu(null);
  petWin.setMenuBarVisibility(false);
  petWin.setAlwaysOnTop(settings.alwaysOnTop, 'screen-saver');
  petWin.once('ready-to-show', () => {
    applyWin32FramelessFix(petWin);
    petWin.show();
  });
  petWin.webContents.on('did-finish-load', () => {
    applyWin32FramelessFix(petWin);
  });

  await petWin.loadURL(`http://127.0.0.1:${port}/index.html?mode=pet`);

  // 系统托盘
  const iconPath = path.join(APP_DIR, 'tray-icon.png');
  const icon = fs.existsSync(iconPath)
    ? nativeImage.createFromPath(iconPath).resize({ width: 32, height: 32 })
    : nativeImage.createEmpty();
  tray = new Tray(icon);
  tray.setToolTip('诗音 Shion · 42层 Live2D 独立桌宠（摸头/戳脸/看屏陪伴）');
  refreshTrayMenu();
  tray.on('click', () => {
    if (petWin && !petWin.isDestroyed()) {
      petWin.show();
      petWin.setMenu(null);
  petWin.setMenuBarVisibility(false);
  petWin.setAlwaysOnTop(settings.alwaysOnTop, 'screen-saver');
    }
  });

  // 每 1.5 秒静默巡检前台窗口活动，精确记忆“最近一次非诗音窗口”
  pollForegroundActivity();
  setInterval(() => {
    pollForegroundActivity();
  }, 1500);

  // 设置读写 & 屏幕感知 IPC
  ipcMain.handle('pet:get-settings', () => ({ ...settings }));

  // 点击「👀 看看我在干嘛」时：若最近窗口是浏览器且未匹配到具体站点，异步直读浏览器地址栏 URL 与标签页标题！
  ipcMain.handle('pet:peek-screen', async () => {
    pollForegroundActivity(!hasObservedRealForeground);
    if (
      lastObservedRaw.hwnd &&
      BROWSER_PROCS.has(lastObservedRaw.procName) &&
      lastObservedActivity.category === 'screen_browser'
    ) {
      const browserCtx = await readBrowserContextAsync(lastObservedRaw.hwnd);
      if (browserCtx) {
        const mergedTitle = `${lastObservedRaw.title} ${browserCtx.title || ''} ${browserCtx.tabTitle || ''} ${browserCtx.url || ''}`.trim();
        if (mergedTitle) {
          const better = classifyActivity(lastObservedRaw.procName, mergedTitle);
          if (better.category !== 'screen_browser') {
            updateActivityState(better);
          } else if (browserCtx.url) {
            try {
              const u = browserCtx.url.startsWith('http') ? browserCtx.url : `https://${browserCtx.url}`;
              const host = new URL(u).hostname.replace(/^www\./, '');
              if (host) {
                updateActivityState({
                  category: 'screen_browser',
                  fallbackCategory: 'screen_browser',
                  label: `正在浏览 ${host}`,
                });
              }
            } catch {
              // 忽略非法 URL
            }
          }
        }
      }
    }
    const act = lastObservedActivity;
    const hour = new Date().getHours();
    const isLateNight = hour >= 23 || hour < 5;
    return {
      category: act.category,
      fallbackCategory: act.fallbackCategory || act.category,
      label: act.label,
      staySec: Math.round((Date.now() - act.changedAt) / 1000),
      isLateNight,
    };
  });

  ipcMain.on('pet:save-settings', (_ev, patch) => {
    if (!patch || typeof patch !== 'object') return;
    settings = { ...settings, ...patch };
    scheduleSaveSettings();
    refreshTrayMenu();
  });

  ipcMain.on('pet:set-always-on-top', (_ev, enabled) => {
    settings.alwaysOnTop = Boolean(enabled);
    if (petWin && !petWin.isDestroyed()) {
      petWin.setMenu(null);
  petWin.setMenuBarVisibility(false);
  petWin.setAlwaysOnTop(settings.alwaysOnTop, 'screen-saver');
    }
    scheduleSaveSettings();
    refreshTrayMenu();
  });

  ipcMain.on('pet:set-click-through', (_ev, locked) => {
    clickThroughLocked = Boolean(locked);
    if (petWin && !petWin.isDestroyed()) {
      petWin.setIgnoreMouseEvents(clickThroughLocked, { forward: !clickThroughLocked });
    }
    refreshTrayMenu();
  });

  ipcMain.on('pet:reset-bounds', () => {
    if (petWin && !petWin.isDestroyed()) {
      const def = getDefaultBounds();
      petWin.setBounds(def);
      settings.bounds = def;
      scheduleSaveSettings();
    }
  });

  ipcMain.on('pet:request-quit', () => {
    requestGracefulQuit();
  });

  ipcMain.on('pet:ready-to-quit', () => {
    app.quit();
  });

  // 像素级 + UI 区域鼠标穿透控制（严格去重，避免鼠标每移动1px反复刷新 Win32 样式导致透明窗体残留框！）
  let lastIgnoreMouseState = null;
  ipcMain.on('pet:ignore-mouse', (_ev, ignore) => {
    if (!petWin || petWin.isDestroyed() || dragging) return;
    if (clickThroughLocked) {
      if (lastIgnoreMouseState !== 'locked') {
        lastIgnoreMouseState = 'locked';
        petWin.setIgnoreMouseEvents(true, { forward: false });
      }
      return;
    }
    const next = Boolean(ignore);
    if (lastIgnoreMouseState === next) return;
    lastIgnoreMouseState = next;
    petWin.setIgnoreMouseEvents(next, { forward: true });
  });

  ipcMain.on('pet:context-menu', () => {
    if (petWin && !petWin.isDestroyed()) {
      buildMenu().popup({ window: petWin });
    }
  });

  ipcMain.on('pet:start-drag', () => {
    if (!petWin || petWin.isDestroyed()) return;
    const cursor = screen.getCursorScreenPoint();
    const b = petWin.getBounds();
    dragging = true;
    dragOffset = { x: cursor.x - b.x, y: cursor.y - b.y };
    petWin.setIgnoreMouseEvents(false);
  });

  ipcMain.on('pet:scale-by', (_ev, deltaY) => {
    if (!petWin || petWin.isDestroyed()) return;
    const b = petWin.getBounds();
    const factor = deltaY < 0 ? 1.07 : 0.93;
    const nextW = Math.round(Math.min(760, Math.max(260, b.width * factor)));
    const nextH = Math.round(nextW / 0.78);
    const nextX = Math.round(b.x + (b.width - nextW) / 2);
    const nextY = Math.round(b.y + (b.height - nextH));
    const nextBounds = { x: nextX, y: nextY, width: nextW, height: nextH };
    petWin.setBounds(nextBounds);
    settings.bounds = nextBounds;
    scheduleSaveSettings();
  });

  // 60Hz 全局光标跟踪与平滑拖拽轮询
  setInterval(() => {
    if (!petWin || petWin.isDestroyed()) return;
    const cursor = screen.getCursorScreenPoint();
    const b = petWin.getBounds();

    if (dragging) {
      if (!isLeftMouseDown()) {
        dragging = false;
        settings.bounds = petWin.getBounds();
        scheduleSaveSettings();
      } else {
        petWin.setPosition(cursor.x - dragOffset.x, cursor.y - dragOffset.y);
      }
    }

    if (settings.followCursor) {
      const cx = b.x + b.width * 0.5;
      const cy = b.y + b.height * 0.28;
      const nx = Math.max(-1, Math.min(1, (cursor.x - cx) / Math.max(260, b.width * 1.1)));
      const ny = Math.max(-1, Math.min(1, (cursor.y - cy) / Math.max(260, b.height * 0.7)));
      petWin.webContents.send('pet:global-cursor', { nx, ny });
    }
  }, 16);
});

app.on('before-quit', () => {
  if (serverHandle) {
    try {
      serverHandle.close();
    } catch {}
  }
});

app.on('window-all-closed', () => {
  app.quit();
});
