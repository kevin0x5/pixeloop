# Pixeloop · CLI 和 SDK 指南

[入门](./README.zh-CN.md) · [English](./REFERENCE.md)

[创建作品](#create) · [自己的照片和录音](#spoken-short) · [自动配图](#voice-pictures) · [配乐](#music) · [导出](#export) · [SDK](#sdk)

## 在浏览器里打开本地工作台

准备好 **Node.js 22.18 或更高版本**，在 macOS 或 Linux 终端里进入源码根目录，运行下面的命令。

```sh
pixeloop() { node bin/pixeloop-cli.mjs "$@"; }
export PIXELOOP_DATA="$PWD/.pixeloop"
mkdir -p ./outputs
pixeloop doctor
pixeloop studio --port 4381
```

在浏览器里打开 [本地工作台](http://127.0.0.1:4381/)。用完后在终端按 Ctrl+C 关闭服务。这里可以独立创作，不会启动 DSH 桌面端的制作队列。如果已经安装了 `pixeloop` 命令，第一行的函数定义可以跳过。运行 `pixeloop help` 查看所有命令。

- **视频和图片**　Chrome 或 Chromium 用于取帧、静图和 PDF。FFmpeg、FFprobe 用于编码、混音及媒体检查。默认 MP4 导出需要支持 `libx264` 的 FFmpeg。运行 `node bin/pixeloop-cli.mjs doctor` 时，会在内存里试着编码一帧，确认默认编码器可用。正常导出时不会多跑这一步。分发安装包或镜像前，请核对[组件许可](./NOTICE.md#runtime-components)。无法自动找到工具时可设置 `PIXELOOP_CHROMIUM`、`PIXELOOP_FFMPEG`、`PIXELOOP_FFPROBE`。请安装作品所需的字体。
- **海报和音乐**　生成 SVG 海报和合成器乐都在本机运行，用的是 JavaScript。导出 ZIP 时，装有 Python 3 或 `zip` 命令即可。海报文字转曲需要 macOS CoreText、命令行开发工具和支持轮廓的字体。部分音视频处理还需要 Python 3、NumPy 或 Pillow，可通过 `PIXELOOP_PYTHON` 选择解释器。`doctor` 显示就绪时，部分可选功能仍可能缺少依赖。
- **作品存放位置**　CLI、SDK 和独立工作台默认使用 `~/.pixeloop`，DSH 默认使用自己的数据目录。如果要打开同一份工程，确保各端指向同一目录，可以设置 `PIXELOOP_DATA` 或 `--data`。排版、器乐合成和渲染可在本机运行。使用外接模型、在线语音或配置的生图服务时，请求可能离开本机并产生费用。

桌面端、命令行和 SDK 默认按同一顺序选择渲染工具。可用 `PIXELOOP_PYTHON` 指定 Python，在 macOS 上未指定时优先使用 DSH 随附的 Python，再回退到 `python3`。传给 `openStudio` 的工具路径优先级最高。调用 `studio.doctor()` 可检查当前会话。

<a id="create"></a>

## 创建视频、海报和音乐

按 Ctrl+C 关闭工作台后，在同一个终端继续操作，这样就能沿用上面定义的函数和数据目录。`project_id` 会从命令返回的 JSON 中取出工程编号。CLI 默认读取当前版本。如果用 SDK 或 API 编辑，下一次请求要带上刚返回的 `revision` 和 `versionId`。

```sh
project_id() { node -pe 'JSON.parse(require("node:fs").readFileSync(0,"utf8")).projectId'; }
film=$(pixeloop creative film --title "潮汐小径" --brief "日出时沿海散步" --duration 6 --fps 24 --with-music | project_id)
pixeloop read-creative "$film"
pixeloop inspect "$film" --scale 1
pixeloop render "$film" --audio required --quality standard --out ./outputs/film.mp4
pixeloop image "$film" --at 1 --format png --scale 2 --out ./outputs/frame.png
pixeloop export "$film" --kind poster-svg --out ./outputs/cover.svg

poster=$(pixeloop creative poster --title "山海之间" --brief "春日展览" --style linen --aspect A4 | project_id)
pixeloop update-creative "$poster" --brief "周六开幕" --accent '#245e65'
pixeloop export "$poster" --kind poster-svg --out ./outputs/poster.svg
pixeloop design-pack "$poster" --channels A4,16:10,2:1 --scale 1 --out ./outputs/pack

music=$(pixeloop creative music --title "潮汐" --mood lofi --duration 12 | project_id)
pixeloop export "$music" --kind music-wav --out ./outputs/music.wav
pixeloop export "$music" --kind stems-zip --out ./outputs/stems.zip
```

`creative film` 用 `fast` 模式快速生成分镜初稿，还需要检查实际效果。`create` 用于新建空白工程，可编写镜头或 HTML。自定义页面实现 `window.pixeloopFrame(seconds)`，按给定时刻重绘画面，可调用 `window.pixeloopKit` 的排版和动效函数。导出前先看几张关键帧，导出后再完整播放一遍。

### 修改和拆分镜头

影片和配乐的时长范围为 1–180 秒。视频帧率可设为 12–120 的整数，时长按整帧对齐。影片支持 `16:9`、`9:16`、`4:5`。下面的命令沿用上面的 6 秒影片，自动读取第一镜的编号，把标题向上移并放大，再从这一镜的第 30 帧拆分。

```sh
scene_id=$(node --input-type=module - "$film" <<'JS'
import { openStudio } from 'dsh-pixeloop/sdk';
const studio = openStudio();
try {
  const film = await studio.read({ projectId: process.argv[2] });
  console.log(film.scenes[0].id);
} finally {
  await studio.close();
}
JS
)
pixeloop scene "$film" --scene "$scene_id" --patch '{"adjustments":{"title":{"y":-4,"scale":1.1}}}'
pixeloop scene "$film" --scene "$scene_id" --action split --split-frame 30
```

拆分点相对当前镜头开头计算，前后各至少保留一秒。拆分会保留原配乐和拟音时点，3D 雕塑和模型会接着原来的角度旋转。绑定旁白、素材时码或跳跃等接续动作的镜头可能无法直接拆分。

`--move -1`、`--move 1` 与相邻镜头交换位置。

`style` 可切换结构化影片或海报的风格。海报副标题使用 `brief`，最多 240 字。可选风格包括 `watercolor`、`woodblock`、`radar`、`cinema35`、`graphite`、`linen` 等。用 `pixeloop help` 查看当前的完整海报风格与配乐氛围列表。

### 影片字体

可以直接说“标题用宋体，字幕用黑体”。修改时说“只把标题换成楷体”即可保留字幕、原声和镜头节奏。“标题恢复默认字体”会恢复原有版式的字形。

可选黑体、宋体、仿宋、楷体、圆体和手写体。没有指定时，绘本、古诗词、人文纪录片等会根据内容选择标题字体。使用设备已有字体，缺少某一款时会依次尝试同类和系统字体。不同电脑的字形可能有差别。

自绘视频可用 `window.pixeloopKit.fonts.title`、`.caption` 和 `.body`。使用 `h1` 或 `data-pixeloop-title` 标记标题，用 `data-pixeloop-caption` 标记字幕。图片里已有的字和绘制成路径的字保持原样。

## 从流程或字幕做视频

描述流程时，直接说清哪几步同时发生、在哪里汇合、失败时回到哪一步。例如“提交，检查，回到提交”会让动作返回原来的位置。并行分支共享一条时间线。明确的短流程最多可以有 8 个节点。较长或含糊的叙事沿用普通分镜。

用工作台导入 UTF-8 的 `.srt` 文件，或将字幕原文作为 `content` 传给 `pixeloop_import_external` 并设置 `kind: "subtitles"`。每次最多 120 条、3 分钟，时间段按先后排列且不能重叠。字幕的毫秒时间码和静默间隔会保留，画面按 30 帧/秒显示。分镜会合并相关短句。导入不会自动配音。

### 调整动作速度和构图

下面用 `K` 代表 `window.pixeloopKit`。先用 `K.motionTake({rig})` 录下动作，再用 `take.edit([{from: 0, to: 2, seconds: 4}])` 将前两秒放慢一倍。将结果交给 `K.actionStage` 的 `rig`，镜头可以换角度，动作和声音事件按同一时钟回放。交换 `from` 与 `to` 可以倒放。

手绘镜头时，把主体整段运动占据的范围传给 `p.compose(bounds, view => { /* 绘制主体 */ }, {space:"auto"})`。相机会避开字幕区，给短标题留白。回调内可写 `view.title?.("抵达")`。主体占满画面时，`view.copy` 为 null，标题会自动省略。用 `K.light.ground` 画落地阴影，再用 `K.light.round` 或 `K.light.surface` 绘制物体。

### 产品演示与数据对比

下面是一条 16 秒的搜索产品演示。耗时和试用优惠都是虚构的，发布前请换成实测数据和真实活动信息。

> 输入「雨衣」后，同时按关键词和语义搜索。把结果合到一起，去掉重复项，再排序。展示耗时从 320 ms 降到 80 ms 的变化。片尾写「免费试用」。

同一指标的前后单位要一致。内置图形最多同时展示三组非负数，每一组独立换算长度，原始数字按字符串保留。批量处理示意支持 2 至 6 份输入、1 个重复项和最多 3 个字段。字段内容用符号示意，金额和日期不会凭空补全。要展示产品的真实操作，请提供操作前后的截图。

### 两个物体怎样接到一起？

要让物体跟着移动中的底座一起走，可以用 `K.actionRig` 的 `{t:2,mode:"dock",attach:"base",x:12,y:0,z:0,angle:0}`。坐标和朝向以接收物为准。用 `zone` 检查物体的包围球是否完整到达指定区域，用 `separate` 检查两个包围球在采样时刻是否相交。这些约束会检查关键时刻和路径采样点，不能替代复杂网格的碰撞检测。

### 比较两段录音

导入录音后，可给 `pixeloop_audio_anchors` 传入 `comparison: {path, from:0, afterFrom:0, duration:8}`。两个起点均以秒计。对照模式返回对齐片段的比较结果，使用 8 kHz 单声道采样筛查静音和单纯的增益变化。人声清晰度和失真仍需听原始音轨判断。

### 碰撞、音乐与标题

- 可以直接描述动作，比如「一颗黄铜球沿斜坡滚下，依次撞倒六块多米诺骨牌」。侧面跟拍支持一排 3–9 块骨牌或一摞 3–5 块积木。其他摆法可以在代码里自由搭建。
- 试试 `const rig = K.contactRig({duration:2, bodies:{a:{x:0,y:0,radius:1,vx:4},b:{x:6,y:0,radius:1}}})`。两枚圆片在第 1 秒相碰。用 `rig.at(t)` 读取位置，用 `rig.events` 取碰撞时刻，或交给 `K.actionStage` 构图和拟音。支持同一平面上的 1–32 个圆形物体、固定障碍和可选边界 `bounds:[左,上,宽,高]`。
- 自定义场景可在绘制函数外用 `K = window.pixeloopKit` 创建一次刚体运动。

```js
const rig = K.rigidRig({
  duration: 3, gravity: 980,
  bodies: {
    deck: { x: 480, y: 500, width: 960, height: 40, fixed: true },
    ball: { x: 180, y: 190, radius: 32, vx: 330, material: 'metal' },
    tile: { x: 530, y: 415, width: 30, height: 130, material: 'wood' }
  }
})
```

这里用像素和秒，向下为正，顺时针旋转，角度用弧度。默认重力加速度为 9.81 个长度单位/秒²，也可以传入 `[gx, gy]`。每个物体需要中心坐标，圆形用半径，矩形用完整宽高。可设置质量 `mass`、角度 `angle`、角速度 `spin`、速度 `vx` 和 `vy`，以及是否固定 `fixed`。全局或单个物体的滑动摩擦 `friction`、滚阻 `rolling`、弹性 `restitution` 都取 0 到 1。接触时，摩擦和滚阻取双方的几何平均，弹性取较大值。起始时物体可相切，不能重叠。单次最多 24 个物体、30 秒。

把 `rig` 交给 `K.actionStage`，按 `view.world` 中每个物体的位置和角度绘制。自定义机位可以用 `rig.at(t)` 直接取轨迹。`rig.events` 给出撞击时间、双方、接触点、接近速度和冲量，静止支撑不会反复发声。圆和矩形在同一平面内运动。需要前后景之间的真实三维碰撞时，可用 `K.motionTake` 录制外部三维计算结果。

- 用 `K.audio.pulse(t)` 读取实际混音的起音和衰减，传入全片时间（秒）。静音时返回零。结构化 3D 镜头可设 `stage3d.pulse: true`。
- 给无蒙版的 HTML 标题添加 `data-pixeloop-safe-title`，绘制时会对轻微越界的位置或尺寸做小幅调整。刻意出画或揭幕的文字不要添加。Canvas 和 WebGL 文字仍需自行排版。

`pixeloop_shot_recipes` 支持按 `intent` 查找镜头，用 `sequence` 一次插入最多 12 个镜头。通过整片验收后，作品目录的 `shot-patterns.json` 可记录镜头用途、景别、动作类别和能确认的镜头类型，用于后续推荐。记录不含原始文案或素材，删除作品会一并清除。

<a id="export"></a>

## 导出图片和声音

### 想要原画面，还是重新排版的海报？

| 需要的文件 | 怎么选 |
| --- | --- |
| 视频中的某一帧 | `image --at` 按秒取图，可以直接从工程生成 |
| 已导出视频的 JPEG 封面 | `export --kind poster` 从同一版本的 MP4 取图 |
| 用视频内容做的海报 | `poster-svg` 用第一镜的文案和品牌信息重新排成一张 3:4 海报 |
| 保留海报原有版式 | 在海报工程中用 `poster-svg`。需要把文字转成固定路径时，用 `poster-outline` |

如果想把海报做成视频，把标题、文案、品牌和配色写进新的 `creative film` 请求，再选画幅。新视频和原海报分别保存，不会自动同步，也不会保留海报图层。

### 静图和设计包

`image`、`carousel`、`pdf`、`audit-image` 支持 `source` 原画幅以及 `16:9`、`3:4`、`4:5`、`1:1`、`9:16`、`2:1`、`16:10`、`A4`。`design-pack` 接收预设列表。A4 的设计画布为 1240×1754 CSS 像素，`pdf --aspect A4` 按 210×297 毫米纸张输出，不受位图倍率影响。位图倍率为 1–3。透明输出需要 PNG/WebP 和实际存在的透明区域。PDF 可能包含位图，送印前请检查字体和图像精度。

### 配乐和音效分别怎么导出？

自动生成的影片默认带配乐，不需要时传 `--no-music` 或 `withMusic:false`。`synth` 默认替换配乐，`--no-attach` 只保存一份带版本号的新素材，不替换时间线上的音轨。用 `--cues '[{"at":0.5,"kind":"chime"}]'` 指定拟音落点，`--cues '[]'` 表示不生成拟音。

视频项目的 `music-wav` 只含配乐。音乐项目若明确要求环境声，试听和 WAV 下载都含这层声音。`stems-zip` 含 `music.wav`、旋律、琶音、铺底、贝斯、鼓五条 WAV 分轨，以及 `music.mid`、`plan.json`。有拟音时还含 `foley.wav`。不对已混合的外部音频做分轨。`audio` 从有声 MP4 提取 M4A。

<a id="spoken-short"></a>

## 用自己的照片和录音做讲解视频

在「视频」里点「添加素材」，一起选照片和讲解录音。点「原声」可试听、调整顺序或移除。试试“用这三张图和我的原声做一条视频号科普短片，讲到关键处放大画面”。没指定片长时，画面跟着录音走。片长太短时，点「按原声时长」即可保留整段讲解。改画面、换配乐时会保留原声。

录音在本机处理，无需安装音色包。支持 WAV、MP3、M4A、AAC、OGG、FLAC 和 Opus，单个文件不超过 50 MB，录音合计不超过 3 分钟。背景音乐请单独添加。

点击素材数量可看照片缩略图、尺寸或移除选错的文件。macOS 支持添加 HEIC 和 HEIF 照片，Pixeloop 会把副本转成 JPEG，原文件不变。片长留空且只添加一份 SRT 时，以录音和字幕中较晚结束的为准。

### 有字幕或讲稿，怎么配图？

把照片、录音和一份 SRT 字幕一起添加。Pixeloop 会按时间码和停顿切镜，根据文件名、图片上的文字和几张图里重复出现的部分，找出和字幕匹配的画面。例如讲到“三个橙色方块”时，可以在对应图上逐个标数。想固定顺序，写“按上传顺序”。有镜头不想放大，写“保留全图”。

- 带时间码的字幕会放进画面。只有 TXT 或 Markdown 讲稿时，说明“按口播稿选图”，软件会估算句子位置。只有原声时，默认根据停顿和重音安排画面，不会猜台词。没有可靠线索时，初稿可能沿用上传顺序。
- 讲解同一张图的不同部分时，清楚、独有的标签可以引导镜头依次放大。讲到之前的图片时，画面可以切回去。近音只用于辅助选图，不会据此加标注。
- 混剪照片和实拍时，照片可以补足短片段之外的时间。提供 MP4、MOV 或 WebM 时，写“从这段视频素材里选片段”，可从本地抽帧中选取较清晰的区间。片段只作画面使用。写“仅作参考”会保留原片供查阅。每次自动分析最多 32 份画面素材，其中视频不超过 6 段。短片覆盖不了整段讲解时，保留原声供后续编排。
- 文字识别优先使用 macOS 本机能力，需要命令行工具。其他环境可以使用已有的 Tesseract。没有可用的识别工具时，仍能按时间和图片结构编排。

### 同一个场景拍了好几张，怎么挑？

在支持本机识别的 Mac 上，试试“先看远景里的小狗，再看小狗的特写，最后回到远景”。讲解、字幕或讲稿中出现的主体、位置和颜色能帮助区分照片。相近的照片默认优先选清晰的一张。想保留整组时可以说“每张都用，按上传顺序，不要裁切”。画面线索不足时请检查预览，尤其是背景相似、主体很小的照片。

**字幕太长怎么办？** 如果字幕没有指定时间码，也没有绑定配音，只要显示时间够长，Pixeloop 就会把它分成几句，分屏显示。可自由安排时长的镜头会给信息多的画面留出更多时间。原始字幕和录音保持原时序。阅读时间偏短只会给出提示。

<a id="voice-pictures"></a>

### 只有录音，照片顺序又乱了怎么办？

把录音和照片一起加进来，时长留空。可以直接说「按我的讲解顺序放照片，做一条竖屏科普短片」。如果不想识别录音内容，补一句「不要转写」。

**已经知道顺序**　直接说“先看草地，再看花朵，最后看蜜蜂”。如果录音已有带标题的连续章节，或每张照片各配一段有名称的录音，Pixeloop 也会尝试用这些线索找图。如果是同一组示意图，Pixeloop 还会尝试根据局部图和完整图的关系判断先后。停顿只能帮助确定切镜时间。没有顺序线索时，普通照片保留原有顺序。

**想按录音内容自动配图**　使用搭载 Apple 芯片的 Mac 时，可以在插件目录运行一次 `python3 runtime/install-speech.py install`。需要 Python 3 和 Xcode 命令行工具。安装会下载约 42 MB，完成后保留约 33 MB，包含多语言 Whisper tiny Q5_1、本机编译的转写程序和许可声明。运行同一命令时，把 `install` 换成 `status` 可检查安装，换成 `remove` 可移除。无需安装合成音色。

**经常录粤语或在户外录音？** 可以改用 `python3 runtime/install-speech.py install --model base`。首次安装下载约 70 MB，本机占用约 61 MB。两档使用同一版转写程序时，从 Tiny 切换只下载约 60 MB 的 Base 权重，校验通过再替换。识别会慢一些。用 `install --model tiny` 可切回轻量版。省略 `--model` 会保留已选型号。两档都只在明确安装时下载，预览和导出不会调用识别器。

**有几个词听不清，照片能帮上忙吗？** 在支持系统图像分类的 Mac 上，Pixeloop 会把照片里的物体和清晰的文字与这句口播里读音接近的候选字核对。只有一张图符合时才辅助选图。已有的字幕、讲稿和指定顺序优先。候选字不会写进字幕。

上一版转写程序仍可用。要启用候选字比对，重新运行一次 `python3 runtime/install-speech.py install`。升级会下载约 10 MB 的编译源码，沿用本机已校验的模型。

其他平台可用现有的 `whisper-cli`。在宿主环境里设置 `PIXELOOP_ASR_MODEL` 为本地模型的绝对路径，必要时用 `PIXELOOP_ASR_BIN` 指定程序。此配置优先于内置适配器。设置 `PIXELOOP_ASR_DISABLE=1` 可停用两种方式。自备程序和模型请分别核对许可。

装好转写工具后，即使没有讲稿或字幕，Pixeloop 也能在本机把讲解分段，对照图片文字、读音、数量、色彩和常见主体找图。没有足够线索时，剩余照片保留相对顺序。小模型可能听错术语、数字或人名，识别结果仅用于初稿，画面不会自动加上猜测的字幕。转写过程不上传录音，预览和导出不再转写。使用其他 AI 服务时，请另外确认其素材访问范围。

### 说话声小、带口音或背景太吵怎么办？

 可以直接说“用这段粤语口播给照片配图”。Pixeloop 只在本机的分析副本上处理音量起伏、持续嗡声和稳定的背景噪声。如果左右声道录到了同一个人，会优先用杂音更少的声道来识别。成片保留原录音。短录音漏听较多时，最多再听一次。风声盖住停顿时，会从说话声变弱的位置重新分段。缺乏可靠人声线索时，按停顿或原顺序配图。

**单声道街访** 可以说“用这段粤语街访给照片配图”。只有一段访谈和多张图片时，即使没装转写模型，Pixeloop 也能结合停顿和前后声音的变化来选切图时机。它不会识别说话人的身份，也无法把同时说话的人拆成独立音轨。

使用内置转写时，嘈杂的短录音有时会多听一遍。两遍在同一时间听到的词，如果只对应一张图里的主体或清晰文字，可以辅助选图。成片保留原声，这些词不会写入字幕。重叠说话时，给一份带时间的字幕通常更可靠。

**旁边也有人说话**　使用内置转写程序时，如果双声道录音能区分中间的讲解和侧面的说话声，Pixeloop 会尝试在识别时减弱侧面的声音，重新找停顿。录的是访谈，可以说“这是双人访谈”，让两个人的声音都参与识别。单声道或方向难以区分时不做空间分离。

粤语、闽南语、客家话和带口音的普通话共用本地中文识别器。配图时会结合照片内容、常用叫法和粤语读音。多人抢话、强噪声或方言较重时仍容易听错，尤其是闽南语和客家话。已有字幕可以直接放进来。没有字幕时，给照片起个简短的名字，在创作要求里写“先看单车，再看大桥，最后看巴士”也能帮忙排序。

### 给实验照片排序

可以说“按液面从低到高排列”。机位固定、背景相同、变化清楚时，初稿会尝试按变化排图并固定构图。长时间讲一张图时，如果图中有分开的主体，镜头会从全图移到细节再回到全图。想一直看全图，直接说“不要放大”。

### 用录屏做教程

可以说“用这段录屏和我的讲解做教程”。对两分钟以内的录屏，Pixeloop 会尝试把字幕、讲稿或本地转写中的步骤和屏幕上新出现的文字对齐，只调整片段起点。不同步骤的时间对不上时，保留常规选段。口误和停顿会留在原声里。

## 科普短片和旁白

手头只有一个题目时，可以这样说。

> 给视频号做一条科普短视频。两个球从同一高度同时出发，一个松手，一个水平抛出，忽略空气阻力，谁先落地？

想让观众先看到答案，可以加一句“先给结果，再慢放”。默认用竖屏，指定的画幅优先。没有指定时长、录音或模板时，桌面端的科普短视频通常先按 24 秒起稿。成片在本地查看和下载，发布由你决定。

想让讲解更容易听懂，可以补一句“讲给第一次听说这个概念的人。先让人看到现象，再解释原因。说到关键变化时，让画面停一下。”

自动分镜可把一句旁白、画面变化和所需前提放在一起。配音前可按已审分镜实测每句话的时长。单位展开只改变读法，画面保留原文。静音短片和用户录音不会自动另配旁白。

配音支持中文、英语、德语、日语、韩语、法语和西班牙语。中文旁白可以指定普通话或粤语。先确认设备或配音服务里有对应音色，再把要读的原文和语种交给 Pixeloop。已有录音可直接添加，无需安装合成音色。录音转写和生成旁白是两项独立功能。

### 准备公开发布时，怎么选音色？

优先用本人录音，或选用已获相应用途授权的音色。[macOS Sonoma 第 2F 条](https://www.apple.com/legal/sla/docs/macOSSonoma.pdf#page=3)限制系统声音的公开分享，系统配音请留作个人非商业试听。请在创作要求里写明发布用途。识别到公开发布或商用时，Pixeloop 会在配音前停用系统声音。旧录音和第三方音色仍需单独核实授权。参见[语音组件许可说明](./NOTICE.md#narration-and-voice-files)。

可选的本地普通话音色需要 Python 3.12 或 3.13。在项目目录运行 `python3 -I runtime/mandarin.py install`。安装器会从 GitHub 下载约 365 MB 的 [Kokoro 音色包](https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/kokoro-multi-lang-v1_1.tar.bz2)，核验摘要，再从 Python 包源安装依赖。默认安装在 `~/.local/share/pixeloop/mandarin-v1`。想换目录，可以在安装音色和运行 Pixeloop 时，把 `PIXELOOP_MANDARIN_HOME` 设为同一个绝对路径。安装完成后，未指定其他音色或服务的普通话科普短片优先在本地朗读。未安装时沿用已有配音方式。常规安装、创作和导出不会自动下载音色。如需把这套环境打包分发，请先核对[语音引擎、数据和音色的许可](./NOTICE.md#narration-and-voice-files)，包括 eSpeak NG。对话、读音规划和审片仍可能调用配置的模型。

<a id="music"></a>

## 配乐和环境声

### 让乐器轮流领奏

例如“钢琴和大提琴二重奏，钢琴极弱奏。前 4 秒钢琴独奏，第 4 秒大提琴长音加入，第 8 秒大提琴接过主旋律，最后 3 秒只留钢琴”。“加入”保留原来的乐器，“领奏”把旋律交过去，“独奏”只听指定的乐器。

### 只听环境声，还是加上乐器？

可以直接写“木吉他独奏，远处有溪流声和鸟鸣”或“前半段是风声，后半段是海浪声，不要配乐”。独奏、点名的合奏和环境声都在本地合成。需要真实演奏录音时可以导入自己的音轨。

自动配乐允许镜头用 `ambience` 覆盖全片环境声。可填 `rain`、`wind`、`forest`、`stream`、`surf`、`fire`、`city`、`room`，同一镜头最多四层。连续镜头的相同声场会接起来，`[]` 表示该镜头没有环境声。环境轨单独保存在分轨包的 `ambience.wav`。要精确指定落点，可用帧事件，例如 `{"kind":"rain","frame":0,"lengthFrames":90,"material":"glass","occlusion":0.6}`。遮挡程度从 0 到 1。手写的事件严格按指定时段播放。

### 让音效跟着操作走

演示操作时，点击声跟着光标走，快速连点会放轻。图表逐行出现时，提示音跟着每行落定。对比数据变动时，只在结果落定时响一次。静态图表不会逐行响。

做视频时可以说「不要配乐，只保留点击声」或「保留配乐，取消所有音效」。做音乐时可以说「不要鼓点」或「前半段只有雨声，后半段加入钢琴独奏」。说「只要雨声」可以直接试听和下载环境声 WAV，作品中不添加乐器或 MIDI。改变片长后，自动配乐会按新片长计算前后半段。需要精确到帧时可以指定声音事件。

把旁白单独放在 `narration` 轨上。自动编曲会按实际发声时段安排节奏，跳过录音前后的静音。后加旁白时，预览和导出会自动调整混音，保留已写好的旋律。需要一起调整音符时再要求重新配乐。

旁白优先会在轻声处放低背景音乐、自动生成的环境声和过响的合成音效。调低合成音效的音量后，旁白保护仍然生效。导入的音效、剪过的音效和多条并用的音效轨保持原有音量。设置 `narrationPriority:false` 可关闭旁白优先。

使用默认自动配乐导出完整 MP4 时，目标响度为 −17 LUFS，系统在本机解码 AAC 并核对 −1.5 dBTP 的真峰值上限。导入的音乐、手调分轨、自定义拟音和旧版混音跳过这一步。原声过轻或受峰值限制时，成片可能低于目标响度。

### 让配乐跟着画面走

可以说「钢琴开场，第 4 秒加入大提琴，第 8 秒小提琴接过旋律」或「开头像心跳，第 7 秒产品亮相，最后自然淡出」。请把要显示的原文放在引号内，演奏要求写在引号外。自动配乐在本地合成最多三种方案的短片段，按旋律、旁白和重音位置选一版，再生成完整音轨。只有明确指定的品牌名会固定主题动机，改作品名不会换曲。

视频和独立音乐都支持 55–180 BPM、三拍子、四拍子、6/8 拍和渐变速度。需要反复播放的背景音乐可写「首尾无缝循环」。片长不足整数拍时，结尾会微调节拍，导出的 MIDI 也会跟着调整。循环处理只针对自动配乐，单独的旁白、音效和环境录音各自按时间线播放。

修改现有自动配乐时，可用 `pixeloop synth <projectId> --bpm 94` 调整速度，或用 `--brief "第 4 秒到第 6 秒去掉鼓，其他不动"` 只改一段。未指定的曲风、乐器、主题和手动拟音会保留。新作可用 `pixeloop creative music --title "回声" --brief "温柔的钢琴独奏，三拍子" --bpm 90`。所有乐器均在本地合成。

### 换一种奏法

可以说「弦乐四重奏，前半段拨奏，后半段连弓」或「钢琴和长笛二重奏，钢琴用毛毡音色，不踩踏板」。木吉他支持指弹、拨片和闷音。分段指令从指定时间内起奏的音符生效，跨过边界的长音会保持原来的奏法。

自动编曲会让伴奏声部就近换和弦，在主旋律停顿时回应。选曲时会试听开头、重点段落和结尾，检查伴奏有没有盖住旋律。MIDI 保留演奏时间、力度、钢琴延音踏板和弦乐拨奏切换。各播放器的音色库不同，试听合成效果请听 WAV。

## 导出视频

### 去掉配乐、静音和导出净版有什么区别？

- `--audio optional` 是默认设置。`required` 要求过滤后至少有一条音轨，不保证存在旁白；`silent` 只去声音。
- `--mix-mode full` 使用全部音轨；`sfx-only` 排除 `music`、`bgm`，保留旁白和音效；`plate` 去掉全部音轨与受管理的字幕，不删除设计标题、素材内嵌字幕或 HTML 自绘文字。净版不能与 `--audio required` 同用。
- `--loudness broadcast` 以 −14 LUFS、真峰值上限 −1.5 dBTP 为目标，以 AAC 实测结果为准，短片尤其需要复核。

### 怎样导出 4K 视频？

`render --scale 2` 在逻辑布局不变的情况下，以两倍设备像素比采集，宽、高分别翻倍。1920×1080 得到 3840×2160；1280×720 只得到 2560×1440。`--4k` 只接受 1920×1080 或 1080×1920。倍率和 `--quality ultra` 都不会提升原素材细节或帧率。可以先用 `inspect --scale 2` 按同样的倍率检查画面。内存不足时可试试 `PIXELOOP_RENDER_WORKERS=1`。

```sh
pixeloop render "$film" --mix-mode plate --4k --out ./outputs/plate.mp4
pixeloop export "$film" --kind jianying-zip --out ./outputs/draft.zip
```

剪映草稿包还是实验功能。导出草稿包前，先导出同一版本的无声底片，确认校验通过。画面已经合成，音轨和字幕另行编排，导入后可能需要重新链接素材。

`gif`、`webp`、`poster`、`audio` 使用同版本已完成的**非净版**成片，随后导出的 `plate` 不会代替成片。`audio` 仍要求选中的成片有音轨。时间线交换可用 `otio`。`svg-story`、`microsite`、`explainer-html` 对工程内容有限制，导出后请打开文件检查效果。

`pixeloop render` 默认会等到本次导出完成或超时。根据渲染量，单次导出的时限为 5 分钟到 2 小时。想让命令提前结束等待，可以用 `--wait` 指定秒数，取值大于 0 且不超过 300。未能交付文件时，命令以非零状态退出。

SDK 返回 `running` 时，视频还在导出。调用 `studio.waitForExport(job)` 即可继续等，使用 HTTP 或 MCP 时可以凭原任务 ID 查询进度。等到 `state === 'completed'` 再读取文件。审片要求取决于工程模式和当前版本。

<a id="sdk"></a>

### 工程压缩包

解压后，原文件都在原来的位置。如果你自己写了 `index.html`，Pixeloop 生成的播放页就叫 `pixeloop-preview.html`。同样，文稿重名时会另存为 `pixeloop-script.txt`，字幕重名时也会加上 `pixeloop-` 前缀。如果这些名字也有人用了，文件名末尾会再加上序号。

## SDK 与本地接口

```js
import { openStudio } from 'dsh-pixeloop/sdk';
import { writeFile } from 'node:fs/promises';

const studio = openStudio();
try {
  const film = await studio.createCreative({
    kind: 'film', title: '海岸', duration: 4, fps: 24, withMusic: false,
  });
  const cover = await studio.delivery(film.projectId, film.versionId, 'poster-svg');
  await writeFile('cover.svg', cover.content);
  const job = await studio.renderFilm({ ...film, scale: 2, audioMixMode: 'plate', waitSeconds: 180 });
  const result = await studio.waitForExport(job);
  console.log(result.state, result.path ?? result.error ?? result.id);
} finally {
  await studio.close();
}
```

`delivery` 返回 `content` 或本地 `path`，以及 MIME `type`。SDK 还导出 `buildPoster`、`buildOutlinedPoster`、`directFilm`、`synthesizeStudioBundle` 和 `renderHtmlToVideo`。一次性 HTML 渲染使用无音轨的临时工程；需要版本和多轨混音时请用 `openStudio()`。

工作台提供 `POST /api/creative-project`、`GET/POST /api/compositions/:id/creative`、`POST .../style`、`.../scene`、`.../synth-music`、`.../inspect`、`.../render`，以及 `GET .../delivery/:versionId/:kind`。以上写请求需使用 JSON 和工作台签发的 `x-pixeloop-token`，浏览器写请求需同源。编辑时带 `revision` 和 `versionId`。静图下载使用响应中的 `mediaPath`。工作台 API 和 MCP 是两个独立服务。

## MCP 与 Docker

`pixeloop setup` 输出客户端配置，`pixeloop mcp` 使用标准输入输出，`pixeloop mcp --http 3456` 在 `http://127.0.0.1:3456/mcp` 提供 HTTP 服务。可调用 `pixeloop_create_creative`、`pixeloop_read_creative`、`pixeloop_update_creative`、`pixeloop_set_style`、`pixeloop_edit_scene`、`pixeloop_synth_music`、`pixeloop_render_image`、`pixeloop_render`、`pixeloop_export_asset` 等工具。文件路径属于服务端所在机器。

HTTP MCP 默认只监听本机。`PIXELOOP_BIND_HOST` 绑定非回环地址时需要 `PIXELOOP_MCP_TOKEN`，客户端发送 `Authorization: Bearer <token>`。按需用 `PIXELOOP_MCP_ALLOWED_HOSTS`、`PIXELOOP_MCP_ALLOWED_ORIGINS` 指定附加地址及浏览器来源，跨网络连接请使用 TLS。

源码包和 npm 包都提供 Dockerfile 和 `.dockerignore`，方便在本机构建镜像。要把镜像分发给其他人，请先核对[组件许可](./NOTICE.md#runtime-components)。

```sh
docker build -t pixeloop .
export PIXELOOP_MCP_TOKEN="$(node -p 'require("node:crypto").randomBytes(32).toString("base64url")')"
docker run --rm -p 127.0.0.1:3456:3456 -e PIXELOOP_MCP_TOKEN -v pixeloop-data:/data/pixeloop pixeloop
```

## 测试与发布

在源码根目录运行以下命令。

`npm run test:routes` 检查路由是否符合约定。`npm run test:routes:native` 还会调用本机 Chromium、FFmpeg/FFprobe、zip/unzip，并在 macOS 上检查转曲。`npm test` 运行源码测试集，`npm run test:native` 通过 `PIXELOOP_TEST_NATIVE=1` 启用可选的媒体验证。部分默认测试也会调用本机工具，跳过的测试不能算作渲染通过。

在源码目录运行 `python3 scripts/release.py --pack-npm dist` 即可生成轻量版 npm 包。包内的中英文 README 只展示封面，不链接视频。发布包包含运行时 `.mjs`、`.py`、`.m` 源码、可编辑模板、文字示例和[基准脚本](./BENCHMARK.md)。npm 包和 GitHub 源码包都包含封面。32 秒介绍片仅随源码 ZIP 提供。GitHub 源码包保留了 `test/` 和桌面验收脚本，npm 包不包含这些文件。两者都不包含本机生成的验收报告。`npm run benchmark:smoke` 只运行样例任务，不代表质量排名。另见[验收说明](./VALIDATION.md)、[桌面安装](./DESKTOP.md)和 [Agent 使用说明](./SKILL.md)。

[MIT 许可](./LICENSE)
