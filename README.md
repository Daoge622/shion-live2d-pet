<div align="center">

# 🌸 诗音 Shion · 42 层 2K Live2D 独立透明桌宠 (v3.0)

**一张立绘 × 42 层 2K Live2D 物理渲染 × 122 条原作性格日语语音 × 离线智能看屏陪伴**

[![Release](https://img.shields.io/github/v/release/Daoge622/shion-live2d-pet?color=ff7eb3&label=最新版本&style=flat-square)](https://github.com/Daoge622/shion-live2d-pet/releases/latest)
[![Platform](https://img.shields.io/badge/平台-Windows%2010%2F11%20x64-6ea8fe?style=flat-square)](https://github.com/Daoge622/shion-live2d-pet/releases/latest)
[![Offline](https://img.shields.io/badge/运行方式-100%25%20离线零费用-8ce99a?style=flat-square)](#)
[![License](https://img.shields.io/badge/License-MIT-f8a5c2?style=flat-square)](./LICENSE)

[📥 立即下载 Windows 安装版 / 绿色版](https://github.com/Daoge622/shion-live2d-pet/releases/latest) · [✨ 核心亮点](#-核心亮点) · [🎮 操作指南](#-操作指南) · [🧩 语音模型仓库](https://github.com/Daoge622/shion-gpt-sovits-v2pro)

</div>

---

## 🖼️ 实机效果预览

![诗音桌宠纯净常态与樱粉毛玻璃右键菜单](./docs/preview_rmenu.png)

![六大核心功能实机总览](./docs/preview_intro_6scenes.png)

---

## 📥 快速下载与安装

前往 [**Releases 页面**](https://github.com/Daoge622/shion-live2d-pet/releases/latest) 选择以下任意版本下载（**100% 离线运行，无需 Python、无需 GPU、无需 API Key**）：

| 版本 | 文件名 | 大小 | 说明 |
| :--- | :--- | :---: | :--- |
| **Windows 标准安装版（推荐）** | `Shion-Live2D-Pet-v3.0.0-Setup.exe` | ~94.5 MB | 简体中文图形安装向导、免管理员 UAC、自动生成桌面高清诗音图标、可选开机自启、支持系统应用列表标准卸载 |
| **绿色免安装版** | `Shion-Live2D-Pet-v3.0.0-Portable.zip` | ~125.0 MB | 解压后直接双击 `AsteriskPet.exe` 即可运行 |

> 💡 **首次运行提示**：由于个人开源项目未购买商业代码签名证书，首次在 Windows 10/11 打开安装程序时若弹出 Microsoft Defender SmartScreen 提示，点击 **「更多信息」→「仍要运行」** 即可正常安装。

---

## ✨ 核心亮点

1. **42 层 2K 原生高清 Live2D 引擎**
   - 包含 **14 层 2K 眼部部件**（果冻高光物理 + 动态睫毛）、**6 层 2K 淡雅口腔**、三段后发/侧发摆锤物理、布料裙摆微风摆动与全局 60Hz 鼠标追视转头。
2. **122 条原作性格日语语音 + 淡雅实时口型同步（Audio LipSync）**
   - 收录 **3 条《eden\*》原版诗音高清真声典藏** + **119 条** 由 [shion-gpt-sovits-v2pro](https://github.com/Daoge622/shion-gpt-sovits-v2pro) 合成的原作性格定制日语台词（冷静知性、温柔从容、略带淡淡毒舌与直率关心）；
   - 通过 Web Audio `AnalyserNode` 逐帧分析振幅与频谱重心，专门按原作诗音人设将张口幅度柔和收敛在 `0.38` 以内，实现自然轻柔的 `A / I / U / E / O` 微笑对口型。
3. **👀 离线智能看屏陪伴（精准覆盖 120+ 热门游戏 / 电脑软件 / 网站）**
   - 纯本地 Win32 API + Windows 原生 UI Automation 浏览器地址栏直读（支持 Edge / Chrome / QQ 浏览器 / 夸克等），**不截屏、不联网上传、零隐私风险、零费用**；
   - 写代码、玩《钢铁雄心 4》/《原神》/《星穹铁道》/《CS2》/《LOL》/《黑神话》/ Galgame、刷 B 站/抖音/GitHub/知乎/Pixiv/网安站时，诗音会时不时歪头偷看并用原作口吻开口吐槽或关心你（支持 **活跃 / 适中 / 偶尔** 三档节奏，专注番茄钟期间自动安静不打扰）。
4. **极简纯净桌面 × 高颜值樱粉毛玻璃右键菜单**
   - 桌面常态 100% 纯净无多余悬浮条，只有诗音本人与说话时的双语打字机气泡；
   - 右键点击诗音呼出精致樱粉毛玻璃面板，内置：
     - `👀 看看我在干嘛` 一键主动触发看屏评价
     - `🎵 诗音语音宝库`（支持 122 条语音实时搜索 + 6 大分类一键点播）
     - `😊 8 种 Live2D 常驻表情切换`
     - `🍅 诗音陪伴番茄钟`（25m / 15m / 5m / 10s 体验，完成时满屏爱心花瓣庆祝 + 日语夸夸）
     - `🌸 樱花微飘氛围`、音量滑块、鼠标跟随、窗口置顶、防误触穿透锁定与今日陪伴统计。

---

## 🎮 操作指南

| 操作 | 效果 |
| :--- | :--- |
| **点击 / 轻揉头顶花环** | 幸福眯眼歪头、脸红、升腾粉红爱心 + 摸头专属日语语音 |
| **点击左右脸颊** | 头部反向微偏回弹、脸红、迸发四芒星芒 + 俏皮吐槽 |
| **点击身体 / 裙摆** | 轻柔微弹 + 樱花花瓣 + 温柔陪伴对话 |
| **按住左键拖动** | 自由移动诗音到屏幕任意位置（自动持久化记住） |
| **指向诗音滚动滚轮** | 无级放大 / 缩小桌宠尺寸（自动记住大小） |
| **右键点击诗音** | 呼出高颜值樱粉毛玻璃主菜单（按 `Esc` 或点击外部收起） |
| **系统托盘右键** | 快速切换选项、解除「穿透锁定（防误触）」或优雅告别退出 |

---

## 📁 仓库结构

```text
shion-live2d-pet/
├── app/                   # Electron 主进程、Win32 原生窗口感知、UIA 浏览器直读与前端页面
│   ├── main.cjs           # 透明穿透窗口、持久化配置、120+ 游戏软件网页精准分类引擎
│   ├── preload.cjs        # 安全上下文桥接
│   ├── read-browser-url.ps1 # Windows 原生 UI Automation 浏览器地址栏离线直读脚本
│   └── web/
│       ├── index.html     # 极简桌宠与樱粉毛玻璃右键菜单界面
│       └── voices/voices.json # 122 条诗音日语台词与中文字幕清单
├── src/                   # 独立浏览器运行时 TypeScript 源码（通过 esbuild 打包）
│   ├── runtime.ts         # Live2D 渲染调度、分部位触摸判定、看屏陪伴节拍器
│   ├── voiceEngine.ts     # Web Audio 实时音频口型同步引擎
│   ├── petUi.ts           # 右键毛玻璃面板、语音搜索宝库、番茄钟与双语打字机气泡
│   └── particles.ts       # 高 DPI 透明粒子特效层（樱瓣 / 爱心 / 四芒星）
├── installer/             # Inno Setup 6 中文图形安装向导脚本与简体中文语言包
└── docs/                  # 实机演示预览图
```

---

## 🙏 致谢与声明

- Live2D WebGL 渲染与物理引擎基于开源项目 [Misakago/langcore-live2d-studio](https://github.com/Misakago/langcore-live2d-studio) 构建；
- 诗音语音合成模型来自本人开源的 [Daoge622/shion-gpt-sovits-v2pro](https://github.com/Daoge622/shion-gpt-sovits-v2pro)（基于 [GPT-SoVITS](https://github.com/RVC-Boss/GPT-SoVITS)）；
- 角色「诗音（シオン / Shion）」版权归原作《eden\*》（minori）所有。本项目仅为个人非营利开源技术学习与二次创作分享，严禁用于任何商业用途。
