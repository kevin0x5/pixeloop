#!/usr/bin/env node
import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { createMcpBackend, runStdioMcpServer, startHttpMcpServer } from '../runtime/mcp.mjs';
import { buildSetupConfigs, installSkillFile, runDoctor } from '../runtime/doctor.mjs';
import { startStandaloneStudio } from '../runtime/standalone-studio.mjs';
import { exportLogoBrandKit } from '../runtime/logo-studio.mjs';
import { captureProductPage } from '../runtime/page-capture.mjs';
import { exportDesignMd, importDesignMd } from '../runtime/brand-kits.mjs';
import { deriveTonalSystem, renderDesignSpecSheetHtml, renderStandardDesignMd, renderTokensCss } from '../runtime/design-tokens.mjs';
import { stillAspectPresets } from '../runtime/still-presets.mjs';
import { posterStyles } from '../runtime/poster-studio.mjs';
import { synthMoods } from '../runtime/synth-engine.mjs';
import { deliveryKinds } from '../runtime/desktop-bridge.mjs';

const MAX_RENDER_WAIT_SECONDS = 300;

function parseArgs(argv) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) { flags[key] = next; i++; }
      else flags[key] = true;
    } else positional.push(arg);
  }
  return { command: positional[0] ?? 'help', rest: positional.slice(1), flags };
}

function renderDeliveryOptions(flags) {
  const waitSeconds = Number(flags.wait ?? MAX_RENDER_WAIT_SECONDS);
  if ((flags.wait !== undefined && typeof flags.wait !== 'string') ||
      !Number.isFinite(waitSeconds) || waitSeconds <= 0 || waitSeconds > MAX_RENDER_WAIT_SECONDS) {
    throw new Error(`同步导出要求 --wait 为大于 0 且不超过 ${MAX_RENDER_WAIT_SECONDS} 的秒数。`);
  }
  if (flags.out !== undefined && (typeof flags.out !== 'string' || !flags.out.trim())) {
    throw new Error('--out 需要指定输出文件路径。');
  }
  return { waitSeconds, destination: flags.out === undefined ? null : resolve(flags.out) };
}

async function renderedFile(path) {
  if (typeof path !== 'string' || !path) return null;
  const file = await stat(path).catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  return file?.isFile() && file.size > 0 ? file : null;
}

function creativeFields(flags) {
  if (flags.brief !== undefined && flags.subtitle !== undefined) throw new Error('--subtitle 是海报 --brief 的别名，请只指定一个。');
  const fields = {
    title: flags.title, brief: flags.brief ?? flags.subtitle, brandName: flags.brand ?? flags['brand-name'],
    style: flags.style, accent: flags.accent, aspectRatio: flags.aspect,
  };
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
}

function usage() {
  const aspects = Object.keys(stillAspectPresets).join('|');
  console.log(`Pixeloop CLI — Video, posters & instrumental music

Usage:
  pixeloop doctor [--data <dir>]                  Verify local Node, Chromium, FFmpeg, Python/Pillow
  pixeloop setup [--install-skill [dir]] [--http-port 3456] [--data dir]
                                                  Print ready-to-paste MCP configs & optionally install SKILL.md
  pixeloop mcp [--http [port]] [--data <dir>]     Start stdio MCP server (default) or local Streamable HTTP MCP
  pixeloop studio [--port 4381] [--data <dir>]    Launch standalone local Pixeloop Web Studio (no host required)

Projects & Video:
  pixeloop list [--data <dir>]                    List editable projects
  pixeloop creative <poster|film|music> --title <t> [--brief <b>] [--brand <name>] [--style <style>] [--accent <hex>] [--aspect <ratio>] [--duration <s>] [--fps <n>] [--mood <mood>] [--bpm 96] [--with-music|--no-music] [--session <id>]
    Poster: --brief is the subtitle. Styles: ${posterStyles.join(', ')}.
    Film: 16:9, 4:5 or 9:16; includes a score unless --no-music. Music: instrumental score only.
    Film/music: 1–180 seconds, 12–120 fps. Use create for a blank editable project.
    Moods: ${Object.keys(synthMoods).join(', ')}.
  pixeloop read-creative <projectId>
  pixeloop update-creative <projectId> [--title <t>] [--subtitle <text> | --brief <b>] [--brand <name>] [--style <style>] [--accent <hex>] [--aspect <ratio>]
  pixeloop style <projectId> --style <style>
  pixeloop scene <projectId> --scene <id> [--patch <JSON>] [--move -1|1] [--action split|duplicate|delete] [--split-frame <scene-relative frame>]
  pixeloop create --title <t> --brief <b> [--duration 10] [--fps 30] [--aspect 16:9] [--res 1080p] [--mode fast|verified]
  pixeloop lint <projectId>                       Run static preflight checks
  pixeloop inspect <projectId> [--scale 1|2]      Capture frames and visual evidence
  pixeloop render <projectId> [--quality draft|standard|high|ultra] [--4k | --scale 2] [--audio optional|required|silent] [--mix-mode full|sfx-only|plate] [--hwaccel off|auto|if-possible|required] [--loudness off|broadcast] [--motion-blur] [--wait <seconds, max 300>] [--out <file.mp4>]
    --scale 2 doubles both dimensions at capture. --4k requires a 1920×1080 or 1080×1920 canvas.
    sfx-only removes music/bgm, not narration. plate removes audio and managed captions, not designed text.
  pixeloop alpha <projectId> [--codec prores4444|webm-alpha] [--hwaccel off|if-possible] [--out <file.mov|webm>]
  pixeloop reformat <projectId> [--aspect 9:16] [--res 1080p] [--fps 30]
  pixeloop export <projectId> --kind ${deliveryKinds.join('|')} [--out <file>]
  pixeloop capture <url> --out <dir> [--selectors ".hero,.cta"]
  pixeloop import --kind markdown-script|html-timeline|template --file <path> [--title <t>]

Still Images & Multi-Page Carousels (aspect: source|${aspects}):
  pixeloop image <projectId> [--at 0] [--format png|webp|jpeg] [--scale 2] [--aspect <ratio>] [--transparent] [--out <file>]
  pixeloop carousel <projectId> [--format png|webp|jpeg] [--scale 2] [--aspect <ratio>] [--transparent] [--out <dir>]
  pixeloop pdf <projectId> [--at 0] [--aspect <ratio>] [--out <file.pdf>]
  pixeloop design-pack <projectId> [--channels 16:9,3:4,1:1,9:16,A4,16:10,2:1] [--scale 2] [--out <dir>]
  pixeloop audit-image <projectId> [--at 0] [--aspect <ratio>]

Studio Accelerators:
  pixeloop brand-kit list | apply <projectId> --kit <kitId> | export-design-md --kit <kitId> [--out DESIGN.md] | import-design-md --file DESIGN.md
  pixeloop logo --brand <name> [--tagline <t>] [--archetype loop|aperture|monolith|orbit|prism|monogram] [--accent #d97706] --out <dir>
  pixeloop design-spec --seed <#hex> [--name <brand>] [--mode light|dark] [--variant expressive|precision|editorial|monochrome] --out <dir>
  pixeloop blocks list | insert <projectId> --block <blockId>
  pixeloop captions <projectId> [--style karaoke|pop|wipe|highlight]
  pixeloop synth <projectId> [--brief <change>] [--mood <mood>] [--bpm 120] [--chords "Dm9 Bbmaj7 Fmaj7 Cadd9"] [--cues '[{"at":1,"kind":"chime"}]'] [--no-attach]
  pixeloop diagram --file <dsl.txt> [--title <t>] [--out <diagram.svg>]
  pixeloop pack list | create --pack ecommerce-flash|saas-launch|brand-film|social-growth|fintech-report|edu-course [--title <t>] [--no-music]
  pixeloop audit-platform <projectId> [--platform douyin-9x16|reels-9x16|xiaohongshu-3x4|wechat-channels-9x16|youtube-16x9|billboard-16x9] [--at 0]
  pixeloop cutout <projectId> --asset <path> [--swap]
  pixeloop jump-cut <projectId> --asset <path> [--noise -32] [--min-silence 0.45] [--no-loudnorm]
  pixeloop remake <projectId> --asset <path> [--kit <kitId>]`);
}

async function main() {
  const { command, rest, flags } = parseArgs(process.argv.slice(2));
  if (command === 'help' || flags.help || flags.h) { usage(); return; }

  if (command === 'doctor') {
    const report = await runDoctor({ dataDir: flags.data });
    console.log(JSON.stringify(report, null, 2));
    if (!report.ready) process.exitCode = 1;
    return;
  }

  if (command === 'setup') {
    const configs = buildSetupConfigs({ httpPort: flags['http-port'], dataDir: flags.data });
    let skillInstall = null;
    if (flags['install-skill']) {
      const target = typeof flags['install-skill'] === 'string' ? flags['install-skill'] : undefined;
      skillInstall = await installSkillFile(target);
    }
    console.log(JSON.stringify({ ...configs, ...(skillInstall && { skillInstall }) }, null, 2));
    return;
  }

  if (command === 'mcp') {
    if (flags.http) {
      const port = typeof flags.http === 'string' ? Number(flags.http) : 3456;
      const srv = await startHttpMcpServer({ dataRoot: flags.data, port });
      console.error(`Pixeloop Streamable HTTP MCP ready at ${srv.endpoint} (health: ${srv.health})`);
      const shutdown = async () => { await srv.close(); process.exit(0); };
      process.once('SIGINT', shutdown);
      process.once('SIGTERM', shutdown);
      return;
    }
    await runStdioMcpServer(flags.data);
    return;
  }

  if (command === 'studio') {
    const port = Number(flags.port ?? process.env.PIXELOOP_PORT ?? 4381);
    const studio = await startStandaloneStudio({ dataRoot: flags.data, port });
    console.error(`Pixeloop Standalone Web Studio ready at ${studio.url} (data: ${studio.root})`);
    const shutdown = async () => { await studio.close(); process.exit(0); };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
    return;
  }

  const delivery = command === 'render' ? renderDeliveryOptions(flags) : null;
  const { backend } = createMcpBackend(flags.data);
  try {
    if (command === 'list') {
      console.log(JSON.stringify(await backend.list(), null, 2));
      return;
    }
    const kinds = ['poster', 'film', 'music'];
    if (command === 'creative' || kinds.includes(command) || (command === 'create' && flags.kind)) {
      const kind = kinds.includes(command) ? command : flags.kind ?? rest[0];
      if (!kinds.includes(kind)) throw new Error('用法：pixeloop creative <poster|film|music> --title <标题>');
      if (flags['with-music'] && flags['no-music']) throw new Error('不能同时指定 --with-music 和 --no-music。');
      console.log(JSON.stringify(await backend.createCreative({
        kind, ...creativeFields(flags), session: flags.session, mood: flags.mood,
        ...(flags.bpm !== undefined && { bpm: Number(flags.bpm) }),
        ...(flags.duration !== undefined && { duration: Number(flags.duration) }),
        ...(flags.fps !== undefined && { fps: Number(flags.fps) }),
        ...((flags['with-music'] || flags['no-music']) && { withMusic: !flags['no-music'] }),
      }), null, 2));
      return;
    }
    if (command === 'create') {
      const out = await backend.create({
        title: flags.title ?? 'Untitled Film',
        brief: flags.brief ?? 'Code-to-video motion film',
        options: {
          ...(flags.duration && { duration: Number(flags.duration) }),
          ...(flags.fps && { fps: Number(flags.fps) }),
          ...(flags.aspect && { aspectRatio: flags.aspect }),
          ...(flags.res && { resolution: flags.res }),
          ...(flags.mode && { mode: flags.mode }),
        },
      });
      console.log(JSON.stringify(out, null, 2));
      return;
    }
    if (command === 'import') {
      if (!flags.kind || !flags.file) throw new Error('请指定 --kind 和 --file。');
      const content = await readFile(flags.file, 'utf8');
      console.log(JSON.stringify(await backend.importExternal({
        kind: flags.kind,
        title: flags.title,
        content,
        saveToCommunity: Boolean(flags['save-community']),
      }), null, 2));
      return;
    }
    if (command === 'diagram') {
      const dsl = flags.file ? await readFile(flags.file, 'utf8') : flags.dsl;
      if (!dsl) throw new Error('用法：pixeloop diagram --file <dsl.txt> [--title <t>] [--out <diagram.svg>]');
      const res = await backend.renderDiagram({ dsl, title: flags.title, projectId: flags.project });
      if (flags.out) {
        const dest = resolve(flags.out);
        await mkdir(dirname(dest), { recursive: true });
        await writeFile(dest, res.svg, 'utf8');
        console.log(JSON.stringify({ savedTo: dest, nodes: res.nodes.length, edges: res.edges.length }, null, 2));
      } else {
        console.log(res.svg);
      }
      return;
    }
    if (command === 'pack') {
      const sub = rest[0] ?? 'list';
      if (sub === 'list') { console.log(JSON.stringify(backend.industryPacks(), null, 2)); return; }
      if (sub === 'create') {
        if (!flags.pack) throw new Error('用法：pixeloop pack create --pack <packId> [--title <t>] [--no-music]');
        console.log(JSON.stringify(await backend.createFromIndustryPack({
          packId: flags.pack, title: flags.title, withMusic: !flags['no-music'],
        }), null, 2));
        return;
      }
      throw new Error(`未知 pack 子命令：${sub}`);
    }
    if (command === 'design-spec') {
      if (!flags.seed || !flags.out) throw new Error('用法：pixeloop design-spec --seed <#hex> [--name <brand>] [--mode light|dark] [--variant expressive|precision|editorial|monochrome] --out <dir>');
      const dir = resolve(flags.out);
      await mkdir(dir, { recursive: true });
      const sys = deriveTonalSystem({ seed: flags.seed, mode: flags.mode ?? 'light', variant: flags.variant ?? 'expressive', brandName: flags.name ?? 'Pixeloop System' });
      await writeFile(join(dir, 'DESIGN.md'), renderStandardDesignMd(sys), 'utf8');
      await writeFile(join(dir, 'tokens.css'), renderTokensCss(sys), 'utf8');
      await writeFile(join(dir, 'design-preview.html'), renderDesignSpecSheetHtml(sys), 'utf8');
      console.log(JSON.stringify({ outputDir: dir, files: ['DESIGN.md', 'tokens.css', 'design-preview.html'], contrastAudit: sys.contrastAudit }, null, 2));
      return;
    }
    if (command === 'capture') {
      const targetUrl = rest[0] ?? flags.url;
      if (!targetUrl || !flags.out) throw new Error('用法：pixeloop capture <url> --out <dir> [--selectors ".hero,.cta"]');
      const selectors = typeof flags.selectors === 'string' ? flags.selectors.split(',').map(s => s.trim()).filter(Boolean) : [];
      console.log(JSON.stringify(await captureProductPage({
        url: targetUrl, outputDir: resolve(flags.out), selectors,
      }), null, 2));
      return;
    }
    if (command === 'logo') {
      if (!flags.brand || !flags.out) throw new Error('用法：pixeloop logo --brand <name> [--tagline <t>] [--archetype loop|aperture|monolith|orbit|prism|monogram] [--accent #d97706] --out <dir>');
      console.log(JSON.stringify(await exportLogoBrandKit({
        brandName: flags.brand,
        tagline: flags.tagline ?? '',
        archetype: flags.archetype ?? 'loop',
        ...(flags.accent && { accent: flags.accent }),
        outputDir: flags.out,
      }), null, 2));
      return;
    }
    if (command === 'brand-kit') {
      const sub = rest[0] ?? 'list';
      if (sub === 'list') {
        console.log(JSON.stringify({ kits: await backend.brandKits.list() }, null, 2));
        return;
      }
      if (sub === 'export-design-md') {
        if (!flags.kit) throw new Error('用法：pixeloop brand-kit export-design-md --kit <kitId> [--out DESIGN.md]');
        const kit = await backend.brandKits.get(flags.kit);
        const md = exportDesignMd(kit);
        if (flags.out) { await writeFile(resolve(flags.out), md, 'utf8'); console.log(JSON.stringify({ savedTo: resolve(flags.out) }, null, 2)); }
        else console.log(md);
        return;
      }
      if (sub === 'import-design-md') {
        if (!flags.file) throw new Error('用法：pixeloop brand-kit import-design-md --file DESIGN.md');
        const parsed = importDesignMd(await readFile(resolve(flags.file), 'utf8'));
        console.log(JSON.stringify(await backend.brandKits.save(parsed), null, 2));
        return;
      }
      if (sub === 'apply') {
        const projectId = rest[1] ?? flags.project;
        if (!projectId || !flags.kit) throw new Error('用法：pixeloop brand-kit apply <projectId> --kit <kitId>');
        const state = await backend.state(projectId);
        console.log(JSON.stringify(await backend.applyBrandKit({
          projectId, revision: state.revision, versionId: state.versionId, kitId: flags.kit,
        }), null, 2));
        return;
      }
      throw new Error(`未知 brand-kit 子命令：${sub}`);
    }
    if (command === 'blocks') {
      const sub = rest[0] ?? 'list';
      if (sub === 'list') {
        console.log(JSON.stringify({ blocks: await backend.blockPlugins.list() }, null, 2));
        return;
      }
      if (sub === 'insert') {
        const projectId = rest[1] ?? flags.project;
        if (!projectId || !flags.block) throw new Error('用法：pixeloop blocks insert <projectId> --block <blockId>');
        const state = await backend.state(projectId);
        console.log(JSON.stringify(await backend.insertBlock({
          projectId, revision: state.revision, versionId: state.versionId, blockId: flags.block,
        }), null, 2));
        return;
      }
      throw new Error(`未知 blocks 子命令：${sub}`);
    }

    const projectId = rest[0] ?? flags.project;
    if (!projectId) throw new Error(`命令 ${command} 需要指定 <projectId>。`);
    if (command === 'read-creative') {
      console.log(JSON.stringify((await backend.read({ projectId })).creative ?? {}, null, 2));
      return;
    }
    const state = await backend.state(projectId);
    const ref = { projectId, revision: state.revision, versionId: state.versionId };

    if (command === 'update-creative') {
      const fields = creativeFields(flags);
      if (!Object.keys(fields).length) throw new Error('请指定要更新的海报字段。');
      console.log(JSON.stringify(await backend.updateCreative({ ...ref, ...fields }), null, 2));
    } else if (command === 'style') {
      if (typeof flags.style !== 'string') throw new Error('请指定 --style。');
      console.log(JSON.stringify(await backend.setStyle({ ...ref, style: flags.style }), null, 2));
    } else if (command === 'scene') {
      if (typeof flags.scene !== 'string') throw new Error('请指定 --scene。');
      if (flags.action !== undefined && !['split', 'duplicate', 'delete'].includes(flags.action)) throw new Error('无效的镜头操作。');
      console.log(JSON.stringify(await backend.editScene({
        ...ref, sceneId: flags.scene, action: flags.action,
        ...(flags.patch !== undefined && { patch: JSON.parse(flags.patch) }),
        ...(flags.move !== undefined && { move: Number(flags.move) }),
        ...(flags['split-frame'] !== undefined && { splitFrame: Number(flags['split-frame']) }),
      }), null, 2));
    } else if (command === 'lint') {
      const res = await backend.lint(ref);
      console.log(JSON.stringify(res, null, 2));
      if (!res.ok) process.exitCode = 1;
    } else if (command === 'inspect') {
      console.log(JSON.stringify(await backend.inspect({ ...ref, ...(flags.scale !== undefined && { scale: Number(flags.scale) }) }), null, 2));
    } else if (command === 'reformat') {
      console.log(JSON.stringify(await backend.reformat({
        ...ref,
        ...(flags.aspect && { aspectRatio: flags.aspect }),
        ...(flags.res && { resolution: flags.res }),
        ...(flags.fps && { fps: Number(flags.fps) }),
      }), null, 2));
    } else if (command === 'render') {
      const { waitSeconds, destination } = delivery;
      if (flags['4k']) {
        if (flags.scale !== undefined) throw new Error('--4k 和 --scale 请只指定一个。');
        const { width, height } = (await backend.read({ projectId })).format;
        if (Math.max(width, height) !== 1920 || Math.min(width, height) !== 1080) {
          throw new Error(`当前画幅 ${width}×${height} 无法用 2× 输出 4K UHD。请使用 --scale 2 输出 ${width * 2}×${height * 2}。`);
        }
      }
      let res = await backend.render({
        ...ref,
        audio: flags.audio ?? 'optional',
        quality: flags.quality ?? 'standard',
        ...(flags['4k'] ? { scale: 2 } : flags.scale ? { scale: Number(flags.scale) } : {}),
        ...(flags['mix-mode'] && { audioMixMode: flags['mix-mode'] }),
        ...(flags.hwaccel && { hardwareAcceleration: flags.hwaccel }),
        ...(flags.loudness && { loudness: flags.loudness }),
        ...(flags['motion-blur'] && { motionBlur: true }),
        waitSeconds,
      });
      if (res.state === 'running' && flags.wait === undefined) res = await backend.waitForExport(res);
      if (res.state === 'failed') throw new Error(`导出失败：${res.error || '未生成成片。'}`);
      if (res.state !== 'completed') throw new Error(`等待 ${waitSeconds} 秒后导出未完成（${res.state}）。`);
      const artifact = await renderedFile(res.path);
      if (!artifact) throw new Error('导出报告已完成，但找不到有效的成片文件。');
      if (destination) {
        if (destination !== resolve(res.path)) {
          await mkdir(dirname(destination), { recursive: true });
          await copyFile(res.path, destination);
        }
        if ((await renderedFile(destination))?.size !== artifact.size) {
          throw new Error(`未能写入完整的输出文件：${destination}`);
        }
      }
      console.log(JSON.stringify({ ...res, ...(destination && { savedTo: destination }) }, null, 2));
    } else if (command === 'alpha') {
      const res = await backend.renderAlpha({
        ...ref,
        codec: flags.codec ?? 'prores4444',
        audio: flags.audio ?? 'optional',
        ...(flags.hwaccel && { hardwareAcceleration: flags.hwaccel }),
      });
      if (flags.out && res.output) {
        const dest = resolve(flags.out);
        await mkdir(dirname(dest), { recursive: true });
        await copyFile(res.output, dest);
        console.log(JSON.stringify({ ...res, savedTo: dest }, null, 2));
      } else {
        console.log(JSON.stringify(res, null, 2));
      }
    } else if (command === 'image') {
      const res = await backend.renderImage({
        ...ref,
        ...(flags.at !== undefined && { at: Number(flags.at) }),
        format: flags.format ?? 'png',
        scale: flags.scale !== undefined ? Number(flags.scale) : 2,
        aspectRatio: flags.aspect ?? 'source',
        transparent: Boolean(flags.transparent),
      });
      if (flags.out) {
        const dest = resolve(flags.out);
        await mkdir(dirname(dest), { recursive: true });
        await copyFile(res.path, dest);
        console.log(JSON.stringify({ ...res, savedTo: dest }, null, 2));
      } else {
        console.log(JSON.stringify(res, null, 2));
      }
    } else if (command === 'carousel') {
      const res = await backend.renderCarousel({
        ...ref,
        format: flags.format ?? 'png',
        scale: flags.scale !== undefined ? Number(flags.scale) : 2,
        aspectRatio: flags.aspect ?? 'source',
        transparent: Boolean(flags.transparent),
      });
      if (flags.out) {
        const destDir = resolve(flags.out);
        await mkdir(destDir, { recursive: true });
        const copied = [];
        for (const slide of res.slides) {
          const target = join(destDir, slide.filename);
          await copyFile(slide.path, target);
          copied.push(target);
        }
        if (res.zipPath) await copyFile(res.zipPath, join(destDir, 'carousel.zip'));
        console.log(JSON.stringify({ ...res, savedDir: destDir, savedFiles: copied }, null, 2));
      } else {
        console.log(JSON.stringify(res, null, 2));
      }
    } else if (command === 'pdf') {
      const res = await backend.renderPdf({
        ...ref,
        ...(flags.at !== undefined && { at: Number(flags.at) }),
        aspectRatio: flags.aspect ?? 'source',
      });
      if (flags.out) {
        const dest = resolve(flags.out);
        await mkdir(dirname(dest), { recursive: true });
        await copyFile(res.path, dest);
        console.log(JSON.stringify({ ...res, savedTo: dest }, null, 2));
      } else {
        console.log(JSON.stringify(res, null, 2));
      }
    } else if (command === 'design-pack') {
      const channels = typeof flags.channels === 'string' ? flags.channels.split(',').map(s => s.trim()).filter(Boolean) : undefined;
      const res = await backend.renderDesignPack({
        ...ref,
        ...(flags.at !== undefined && { at: Number(flags.at) }),
        channels,
        format: flags.format ?? 'png',
        scale: flags.scale !== undefined ? Number(flags.scale) : 2,
        includePdf: !flags['no-pdf'],
        includeTransparent: Boolean(flags.transparent),
      });
      if (flags.out) {
        const destDir = resolve(flags.out);
        await mkdir(destDir, { recursive: true });
        for (const a of res.assets) await copyFile(a.path, join(destDir, a.filename));
        if (res.pdf?.path) await copyFile(res.pdf.path, join(destDir, res.pdf.filename));
        if (res.zipPath) await copyFile(res.zipPath, join(destDir, 'design-pack.zip'));
        console.log(JSON.stringify({ ...res, savedDir: destDir }, null, 2));
      } else {
        console.log(JSON.stringify(res, null, 2));
      }
    } else if (command === 'audit-image') {
      console.log(JSON.stringify(await backend.auditImage({
        projectId, versionId: state.versionId,
        ...(flags.at !== undefined && { at: Number(flags.at) }),
        aspectRatio: flags.aspect ?? 'source',
      }), null, 2));
    } else if (command === 'audit-platform') {
      console.log(JSON.stringify(await backend.auditPlatform({
        projectId, versionId: state.versionId,
        platform: flags.platform ?? 'douyin-9x16',
        ...(flags.at !== undefined && { at: Number(flags.at) }),
      }), null, 2));
    } else if (command === 'captions') {
      console.log(JSON.stringify(await backend.kineticCaptions({
        projectId, versionId: state.versionId, style: flags.style ?? 'karaoke',
      }), null, 2));
    } else if (command === 'synth') {
      console.log(JSON.stringify(await backend.synthesizeMusic({
        ...ref,
        ...(flags.mood !== undefined && { mood: flags.mood }),
        ...(flags.brief !== undefined && { brief:flags.brief }),
        ...(flags.bpm !== undefined && { bpm: Number(flags.bpm) }),
        ...(flags.chords && { chords: flags.chords }),
        ...(flags.cues !== undefined && { cues: JSON.parse(flags.cues) }),
        attach: !flags['no-attach'],
      }), null, 2));
    } else if (command === 'cutout') {
      if (!flags.asset) throw new Error('用法：pixeloop cutout <projectId> --asset <path> [--swap]');
      console.log(JSON.stringify(await backend.cutoutAsset({
        ...ref, asset: flags.asset, swap: Boolean(flags.swap),
      }), null, 2));
    } else if (command === 'jump-cut') {
      if (!flags.asset) throw new Error('用法：pixeloop jump-cut <projectId> --asset <path> [--noise -32] [--min-silence 0.45]');
      console.log(JSON.stringify(await backend.jumpCutAsset({
        ...ref,
        asset: flags.asset,
        ...(flags.noise !== undefined && { noiseDb: Number(flags.noise) }),
        ...(flags['min-silence'] !== undefined && { minSilence: Number(flags['min-silence']) }),
        normalizeLoudness: !flags['no-loudnorm'],
        swap: flags['no-swap'] ? false : true,
      }), null, 2));
    } else if (command === 'remake') {
      if (!flags.asset) throw new Error('用法：pixeloop remake <projectId> --asset <path> [--kit <kitId>]');
      console.log(JSON.stringify(await backend.remakeReference({
        ...ref, asset: flags.asset, ...(flags.kit && { brandKitId: flags.kit }),
      }), null, 2));
    } else if (command === 'export') {
      const kind = flags.kind ?? 'otio';
      const file = await backend.delivery(projectId, state.versionId, kind, {
        ...(flags.at !== undefined && { at: Number(flags.at) }),
      });
      if (flags.out) {
        const dest = resolve(flags.out);
        await mkdir(dirname(dest), { recursive: true });
        if (file.path) {
          if (resolve(file.path) !== dest) await copyFile(file.path, dest);
        } else await writeFile(dest, file.content);
        console.log(JSON.stringify({ saved: dest, kind }));
      } else {
        console.log(JSON.stringify(file.path ? { path: file.path, kind } : { kind, bytes: Buffer.byteLength(file.content) }));
      }
    } else {
      throw new Error(`未知命令：${command}`);
    }
  } finally {
    await backend.close();
  }
}

main().catch(error => {
  console.error(error?.message ?? error);
  process.exit(1);
});
