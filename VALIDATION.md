# 如何在本机验证 Pixeloop

## 从创作到下载

在源码根目录运行下面的命令。测试会创建临时工程，不读取你的作品。请先准备 Chromium、FFmpeg 和 FFprobe。浏览器测试需要 Playwright，桌面组件测试还需要 React 18 和 ReactDOM 18 的 UMD 文件。可以分别用 `PIXELOOP_PLAYWRIGHT_MODULES` 和 `PIXELOOP_REACT_MODULES` 指定存放依赖的 `node_modules` 目录。

### 在 Mac 上打开 DSH

`python3 scripts/desktop-window-test.py`

先在 DSH 桌面端安装当前插件，再为 Python 安装 Playwright。脚本隔离 DSH 配置、作品和窗口数据目录，通过本机回环端口连接，退出时关闭自己启动的进程。检查四种创作类型共用一份可编辑的草稿、作品库没有第二个创作表单、侧栏图标与相邻项对齐。测试不发送对话消息。先确认画布上已经切到第二个镜头，第一镜已经消失，再模拟预览中断并点击重试。接着在两个镜头上倒序添加评论，确认点时间能回到对应画面，两条评论能按播放顺序带进同一份草稿。移除作品引用后，评论和后来补充的要求都应保留。

加上 `--export`，还会分别导入文稿和字幕，导出 MP4，再回到作品列表重新打开并下载。两次拿到的文件应该完全相同，每部作品只渲染一次。

### 在 Chromium 里测试桌面组件

`npm run test:desktop`

在 Chromium 中挂载桌面组件，通过桌面接口访问临时后端。检查宽屏、390 / 650 px 会话卡、受限播放时的声音恢复、切镜与截图、3D 模型、返回搜索结果、更新版本后卡片是否刷新、历史版本、重复点击和中途离开。校验 PNG、SVG、PDF、WAV、分轨包内的 MIDI，以及 240 帧 1080p H.264 和双声道 AAC。核对实际下载字节、非静音时长和浅色背景。脚本会模拟 DSH 的组件注册、卡片和导航。要检查真实窗口，请运行上面的 Mac 测试。

### 测试独立工作台

`npm run test:web`

从空数据目录开始，在独立工作台 创建、编辑、切换和下载三个类型的作品，校验 SVG、分轨 ZIP、PNG 和有声 MP4 的实际内容。

### 检查海报排版

`npm run test:posters`

分别生成 12 份简报的中英文版，每份 8 个画幅。检查 SVG 文本完整性、排版及实际 PNG；使用 `node scripts/check-poster-matrix.mjs --pack` 可另验设计包。PDF 纸张大小由原生测试读取成品的 MediaBox。

### 检查混音

`npm run test:audio`

给 10 段各长 15 秒的器乐曲分别混入独立的转场、点击和结尾音效，复用已验证画面，编码后再解码 AAC 检查 −14 ±0.5 LUFS、真峰值 ≤ −1.5 dBTP。这组指标用于本次短片测试，其他平台的要求可能不同。

### 完整运行本地媒体测试

`npm run test:native`

`npm test` 默认跳过耗时的本机渲染和音频测试。发布前请运行 `npm run test:native`，并查看结果中的 `SKIP`。Linux 的浏览器路径检查和 macOS 的系统功能测试需要分别在对应系统上运行。

本机测试需要 Chromium、FFmpeg、FFprobe 和 Python 3。采样级乐谱测试还需要 NumPy，可通过 `PIXELOOP_NUMPY_PYTHON` 指定解释器。请提前准备好要测试的本地音色，运行期间保持源码、系统字体和渲染工具不变。

可用 `PIXELOOP_TEST_NATIVE=1 node --test test/contact-rig.test.mjs test/film-promises.test.mjs` 单独验证碰撞时序、画幅适配、标题仅在越界帧修正，以及混音起音驱动 3D 画面。几何检查覆盖受支持的标题，画面语义仍需看实际片段。

比较实际成本和制作效果的方法见 [同题盲评](BENCHMARK.md)。技术验收覆盖文件、时序和交互。审美偏好需要同题盲评，实际费用以调用和账单记录为准。

## 检查分镜和动作

用 `node --test test/action-director.test.mjs` 检查镜头分配、交接、挂接、触地、支撑点、三维视角差异和重试边界。设置 `PIXELOOP_TEST_NATIVE=1` 可启动本机浏览器渲染候选，并验证同一时间轴的不同机位、选片、重新编辑和缓存失效。需要本机回环端口、Chromium、FFmpeg 和 FFprobe。

这里用预先准备的模型回复来复现缺图、回答含糊、重复判定等情况。测试通过，说明程序能按预期处理这些输入。要评价真实模型的拍摄效果、改片次数和费用，还需另做同题盲测。

## 发布检查

在源码根目录运行 `npm run test:release`。除安装、诊断和模板外，这一步也会验证碰撞时序、配乐起音、混音缓存、镜头拆分和重新打开作品库后的镜头推荐。需要浏览器的画面检查由 `npm run test:native` 覆盖。运行 `python3 -m unittest discover -s test -p 'test_release.py'` 验证打包脚本。

按[贡献指南](./CONTRIBUTING.md)生成并核对 ZIP 和 npm 包。打包工具按两个清单分别校验文件名和实际内容。提交前仍需检查暂存区，避免带入个人工程、日志、配置和验收产物。

如果单独安装测试依赖，请使用上面两个环境变量指定路径。测试结果默认放在临时目录。要用 `PIXELOOP_DESKTOP_PROOF` 另存截图，请指定一个专用的空目录。
