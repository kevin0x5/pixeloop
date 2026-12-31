# Pixeloop · From code to video

[English](./README.md) · [使用示例](#examples) · [安装到 DSH](#install) · [命令行和 SDK](./REFERENCE.zh-CN.md)

Pixeloop 是一款用代码制作视频的开源工具。说说你想做什么视频，也可以直接发来照片、实拍片段和录音。AI 负责设计分镜、编写动画代码，Pixeloop 能根据画面生成配乐和音效，在你的电脑上渲染成片。想改哪一段，暂停视频，留条评论就行。

你可以在 DeepSeek Harness（DSH）、WorkBuddy、Claude Code、Codex、Cursor 等产品中使用 Pixeloop。

<!-- source-film -->

https://github.com/user-attachments/assets/c9daf3be-c38a-45c3-8325-2524fb521fcc

**32 秒 · 1080p** · [打开 MP4 文件](./assets/pixeloop.mp4)

0:08 修正被截断的标题 · 0:18 用一行代码让镜头推近 · 0:22 让配乐和音效跟上画面

<!-- /source-film -->

*Code Every Pixel · Loop Until Perfect*

## 核心功能

- **每个镜头都能单独改**　镜头怎么动、字幕什么时候出现、音乐从哪一拍开始，都写在工程代码里。导出后想改，继续在对话里说就行，也可以自己改代码。
- **用自己的素材做视频**　照片、实拍片段、录音和字幕可以一起添加。Pixeloop 能根据讲解内容选图，跟着说话的节奏切换镜头。
- **让声音跟着画面走**　做视频时，配乐和音效可以一起生成。鼓点落在哪个镜头、旁白响起时音乐要轻多少，都能单独调整。
- **自动审片**　制作时自动检查画面和声音。发现问题后，先修正并复查相关片段，再回看全片。
- **本地导出**　视频在本机渲染，导出和下载都不消耗模型额度。

除了视频，Pixeloop 还支持 **3D 动画、图片和配乐**。

<a id="examples"></a>
## 使用示例

**用照片和录音做科普视频**

> 把这几张照片配上我的讲解。说到蜜蜂采花粉时，放大它后腿上的花粉团，停两秒再切回全景。

**给咖啡店剪一条宣传片**

> 把这三段素材剪成 15 秒的竖屏视频。开头只留磨豆声，第一滴咖啡落进杯子时，钢琴再进来。最后一个音落下时，切到店招。

**用动画讲清一个数学问题**

> 做一条 20 秒的竖屏动画。把一张正方形的纸沿中线横竖各剪一刀，分成四个小正方形。面积没变，为什么周长加起来却翻了一倍？用蓝色标出原来的边，用橙色标出新剪出来的边。

**修改演出预告片**

> 把片尾的开场时间从 19:30 改到 20:00，其他地方都别动。

<a id="install"></a>
## 安装到 DSH

1. 安装 [DSH 桌面端](https://www.deepseek.com/download/)，打开应用，配置好模型后完全退出。Mac 上按 **⌘Q**。
2. 安装 [Node.js](https://nodejs.org/en/download) 22.18 或更高版本（含 npm）、[Chrome](https://www.google.com/chrome/) 或 Chromium，以及支持 `libx264` 并带有 `ffprobe` 的 [FFmpeg](https://ffmpeg.org/download.html)。
3. 在 GitHub 页面点 **Code → Download ZIP**，把整个压缩包解压到一个固定的文件夹。DSH 会从这里加载插件，安装后请保留这个文件夹。

找到同时包含 `package.json` 和 `bin/pixeloop-cli.mjs` 的目录，在这里打开终端。不用先跑 `npm install`，直接检查本机的渲染工具。

```sh
node bin/pixeloop-cli.mjs doctor
```

看到 `"ready": true` 后，依次运行以下命令。第一条安装插件，第二条检查连接。暂时用不到语音识别的话，可以先不装语音模型。

```sh
npm run dsh:install
npm run dsh:check
```

如果终端显示「桌面插件已连接此源码」或 `The desktop plugin points to this checkout.`，重新打开 DSH 即可。

## 做第一条视频

在 DSH 左侧点「新创作」，选「视频」，写下你想做的内容。也可以从[使用示例](#examples)里选一段，改成自己的需求再发送。

**用自己的素材**　点「添加素材」，选好照片、实拍视频或录音，和消息一起发出去。时长留空，视频就会跟着录音走。有字幕的话，可以一并添加 SRT 文件。如果照片顺序乱了，可以直接说先放哪张、再放哪张，也可以试试[根据录音自动配图](./REFERENCE.zh-CN.md#voice-pictures)。导入照片需要 Python 3 和 Pillow。

### 预览、修改和下载

- **看视频**　点对话里的作品卡，或从左侧「Pixeloop」打开作品。展开「时间线」，点镜头就能跳到对应的位置。
- **改视频**　看到想改的地方，点「加评论」或按 **C** 定格。写完按回车，接着看。几处都记好后，点「带到对话」，一起发出去。
- **边做边改**　点「看分镜」或「改分镜」，在想改的镜头旁点「修改」。多条意见可以一起发。想改整片的风格或节奏，点「整体调整」。
- **保存视频**　已有 MP4 时，点「下载视频」直接保存。只有预览时，点「导出视频」，等本机渲染完就会自动下载。还没通过审片的文件会标上「预览版」。

图片可以保存为 PNG，音乐可以保存为 WAV，3D 动画可以导出为 MP4。想换个角度看 3D 模型，可以点「查看模型」，用鼠标拖动旋转、滚轮缩放。

### 哪些操作会消耗模型额度？

播放、跳转、导出和下载都不消耗模型额度。

发消息让 AI 做视频、修改作品或独立审片时，可能会用到模型额度，也可能把相关素材或画面发给模型服务商。在线配音和生图服务可能另行收费。[了解素材和隐私设置](./SECURITY.md)

## 常见问题

<details>
<summary>怎么进入项目目录？检查没通过怎么办？</summary>

在 Mac 上按 ⌘ + 空格，搜索并打开「终端」，输入 `cd` 和一个空格，把解压后含 `package.json` 的文件夹拖进终端，按回车。

- 找不到 `node` 或 `npm` 时，装好 Node.js 后重新打开终端，用 `node -v` 和 `npm -v` 查看版本。
- 看到 `"ready": false`，找出同时标有 `"required": true` 和 `"ok": false` 的工具，装好后再运行 `doctor`。
- 看到 `"ready": true` 和 `"full": false`，可以继续安装。导入照片、抠图和从参考片取色需要 Pillow。如果 `pillow` 这项没通过，请把 `PIXELOOP_PYTHON` 设为已安装 Pillow 的 Python 3 解释器路径。
- 找不到桌面配置时，先打开一次 DSH 再完全退出。自定义了 `DSH_HOME` 的话，终端和桌面端要用同一个目录。找不到 `dsh` 时，请把 `PIXELOOP_DSH` 设为桌面端配套命令的完整路径。

</details>

<details>
<summary>装好了，怎么找不到创作入口？</summary>

左侧的「Pixeloop」用来查看已有作品，第一次打开时是空的。点「新创作」就能开始。输入框里有文字时，下面的快捷按钮会收起，直接在原来的话里加上「用 Pixeloop」就行。

如果侧栏里也找不到 Pixeloop，请看[桌面指南](./DESKTOP.md)。

</details>

<details>
<summary>视频怎么下载不了？</summary>

如果页面提示你在几个画面中做选择，先播放片段，选好要保留的那一版。如果提示渲染失败，运行 `node bin/pixeloop-cli.mjs doctor` 检查本机的渲染工具。

</details>

<details>
<summary>怎么更新、移动或卸载插件？</summary>

先备份作品，完全退出 DSH。

- **更新**　在原目录更新源码，运行 `npm run dsh:check` 后重新打开 DSH。
- **卸载**　在原目录运行 `npm run dsh:remove`。这只会解除插件链接，源码和本地作品都会保留。
- **换目录**　先按上面的方法卸载，再移动文件夹，最后在新目录里[重新安装](#install)。如果旧目录已经删了，先在 DSH 的插件管理里移除旧版本。

</details>

<details>
<summary>不用 DSH，能在浏览器里打开吗？</summary>

可以。装好上面的渲染工具后，在源码目录运行以下命令。

```sh
node bin/pixeloop-cli.mjs studio --port 4381
```

打开[本地工作台](http://127.0.0.1:4381/)。用完后回到终端，按 Ctrl+C 停止服务。本地工作台和 DSH 默认把作品存在不同的目录里。想用代码创建和导出作品，可以看[命令行和 SDK 指南](./REFERENCE.zh-CN.md)。

</details>

[桌面指南](./DESKTOP.md) · [模板](./TEMPLATES.md) · [工程架构](./ARCHITECTURE.md) · [验收说明](./VALIDATION.md) · [参与贡献](./CONTRIBUTING.md) · [组件与素材](./NOTICE.md) · [MIT 许可](./LICENSE)
