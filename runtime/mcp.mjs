import { createHash, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { NativeComposition } from './native-composition.mjs';
import { getWorkflowGuide, workflowTopics } from './workflow-guides.mjs';
import { rendererTools } from './render.mjs';
import { captureProductPage } from './page-capture.mjs';
import { runStudioTool, studioTools, synthesizeStems, stemDescription, stemSchema } from './composition-tools.mjs';

const PROTOCOL_VERSION = '2024-11-05';
const MAX_BATCH_SIZE = 20;
const MAX_REQUEST_BYTES = 2 * 1024 * 1024;
const LOOPBACK_AUTHORITIES = ['127.0.0.1', 'localhost', '[::1]'];

export function createMcpBackend(dataRoot) {
  const root = resolve(dataRoot ?? process.env.PIXELOOP_DATA ?? join(homedir(), '.pixeloop'));
  const { ffmpeg, ffprobe, python } = rendererTools();
  const backend = new NativeComposition({ root: join(root, 'native-compositions'), ffmpeg, ffprobe, python });
  return { root, backend, python };
}

export function mcpToolDefinitions() {
  return [
    ...Object.entries(studioTools).map(([name,{description,inputSchema}])=>({
      name,description,inputSchema:name==='pixeloop_create_creative'
        ? {...inputSchema,properties:{...inputSchema.properties,session:{type:'string'}}}
        : inputSchema,
    })),
    {
      name: 'pixeloop_create',
      description: 'Create an editable video composition (HTML or structured scenes). Use fast mode for drafts or verified mode for delivery checks.',
      inputSchema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          brief: { type: 'string' },
          duration: { type: 'number' },
          fps: { type: 'integer' },
          resolution: { type: 'string', enum: ['720p', '1080p'] },
          aspectRatio: { type: 'string', enum: ['16:9', '4:5', '9:16'] },
          mode: { type: 'string', enum: ['fast', 'verified'] },
        },
        required: ['title', 'brief'],
      },
    },
    {
      name: 'pixeloop_list',
      description: 'List Pixeloop editable projects with status, format, version count, and timestamps.',
      inputSchema: { type: 'object', properties: {} },
    },
    {
      name: 'pixeloop_read',
      description: 'Read a Pixeloop project state, history, format, vibe, or a specific source file.',
      inputSchema: {
        type: 'object',
        properties: { projectId: { type: 'string' }, path: { type: 'string' } },
        required: ['projectId'],
      },
    },
    {
      name: 'pixeloop_save_html',
      description: 'Save authored HTML/CSS/JS/composition.json files as a new immutable version. Pages automatically receive window.pixeloopKit (spring/interpolate/typewriter/timeline/tokens/ui) and window.pixeloopVibe.',
      inputSchema: {
        type: 'object',
        properties: {
          projectId: { type: 'string' },
          revision: { type: 'string' },
          versionId: { type: 'string' },
          summary: { type: 'string' },
          files: {
            type: 'array',
            items: {
              type: 'object',
              properties: { path: { type: 'string' }, content: { type: 'string' } },
              required: ['path', 'content'],
            },
          },
        },
        required: ['projectId', 'revision', 'versionId', 'files'],
      },
    },
    {
      name: 'pixeloop_save_scenes',
      description: 'Save structured typed scenes (supports title, list, compare, chart, code, terminal, flow, operation, showcase, etc. and styles keynote/swiss/cyber/studio/editorial).',
      inputSchema: {
        type: 'object',
        properties: {
          projectId: { type: 'string' },
          revision: { type: 'string' },
          versionId: { type: 'string' },
          summary: { type: 'string' },
          brand: { type: 'object' },
          scenes: { type: 'array', items: { type: 'object' } },
        },
        required: ['projectId', 'revision', 'versionId', 'scenes'],
      },
    },
    {
      name: 'pixeloop_set_vibe',
      description: 'Update real-time Vibe parameters (preset, energy 0.5-2.0, typeScale 0.75-1.5, glow 0-2.0) exposed as window.pixeloopVibe.',
      inputSchema: {
        type: 'object',
        properties: {
          projectId: { type: 'string' },
          revision: { type: 'string' },
          versionId: { type: 'string' },
          vibe: { type: ['object', 'null'] },
        },
        required: ['projectId', 'revision', 'versionId', 'vibe'],
      },
    },
    {
      name: 'pixeloop_reformat',
      description: 'Switch aspect ratio (16:9, 4:5, 9:16), resolution (720p, 1080p), or fps (12-60) with automatic frame scaling.',
      inputSchema: {
        type: 'object',
        properties: {
          projectId: { type: 'string' },
          revision: { type: 'string' },
          versionId: { type: 'string' },
          aspectRatio: { type: 'string', enum: ['16:9', '4:5', '9:16'] },
          resolution: { type: 'string', enum: ['720p', '1080p'] },
          fps: { type: 'integer' },
        },
        required: ['projectId', 'revision', 'versionId'],
      },
    },
    {
      name: 'pixeloop_synthesize_stems',
      description: stemDescription + ' Here attach defaults to true.',
      inputSchema: stemSchema,
    },
    {
      name: 'pixeloop_lint',
      description: 'Run static preflight checks for missing assets, duplicate IDs, timers and costly CSS effects.',
      inputSchema: {
        type: 'object',
        properties: { projectId: { type: 'string' }, versionId: { type: 'string' } },
        required: ['projectId'],
      },
    },
    {
      name: 'pixeloop_inspect',
      description: 'Render representative frames in Chromium, return visual evidence and attach a contact sheet when available.',
      inputSchema: {
        type: 'object',
        properties: {
          projectId: { type: 'string' },
          revision: { type: 'string' },
          versionId: { type: 'string' },
          times: { type: 'array', items: { type: 'number' } },
          refresh: { type: 'boolean' },
          scale: { type: 'integer', enum: [1, 2] },
        },
        required: ['projectId', 'revision', 'versionId'],
      },
    },
    {
      name: 'pixeloop_render',
      description: 'Render an editable version to MP4. Audio defaults to optional. Check the returned state before claiming delivery.',
      inputSchema: {
        type: 'object',
        properties: {
          projectId: { type: 'string' },
          revision: { type: 'string' },
          versionId: { type: 'string' },
          audio: { type: 'string', enum: ['required', 'optional', 'silent'] },
          quality: { type: 'string', enum: ['draft', 'standard', 'high', 'ultra'] },
          scale: { type: 'integer', enum: [1, 2], description: 'Physical raster scale: 1 (native) or 2 (true 4K 3840x2160 from 1080p logical layout).' },
          audioMixMode: { type: 'string', enum: ['full', 'sfx-only', 'plate'] },
          hardwareAcceleration: { type: 'string', enum: ['off', 'auto', 'if-possible', 'required'] },
          loudness: { type: 'string', enum: ['off', 'broadcast'] },
          motionBlur: { type: ['boolean', 'object'] },
          waitSeconds: { type: 'integer' },
        },
        required: ['projectId', 'revision', 'versionId'],
      },
    },
    {
      name: 'pixeloop_import',
      description: 'Import a Markdown shot-list script (markdown-script), a standalone HTML animation (html-timeline), or a pixeloop-template/v1 JSON package into a new editable project.',
      inputSchema: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['markdown-script', 'html-timeline', 'template'] },
          title: { type: 'string' },
          content: { type: 'string' },
          saveToCommunity: { type: 'boolean' },
        },
        required: ['kind', 'content'],
      },
    },
    {
      name: 'pixeloop_brand_kit',
      description: 'Manage reusable global Brand Kits (list, save, delete, or apply to a project).',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['list', 'save', 'delete', 'apply'] },
          kitId: { type: 'string' },
          projectId: { type: 'string' },
          revision: { type: 'string' },
          versionId: { type: 'string' },
          kit: { type: 'object' },
        },
        required: ['action'],
      },
    },
    {
      name: 'pixeloop_remake_reference',
      description: 'Create editable placeholders from measured edits in an imported clip. Keep uninterrupted shots together. Inspect profile and cadence for timing, the suggested palette and audio measurements. Replace the provisional subjects and copy.',
      inputSchema: {
        type: 'object',
        properties: {
          projectId: { type: 'string' },
          revision: { type: 'string' },
          versionId: { type: 'string' },
          asset: { type: 'string' },
          brandKitId: { type: 'string' },
          maxShots: { type: 'integer', minimum: 1, maximum: 16 },
        },
        required: ['projectId', 'revision', 'versionId', 'asset'],
      },
    },
    {
      name: 'pixeloop_cutout_image',
      description: 'Remove studio/solid background locally into transparent PNG; pass swap=true to replace in-place while preserving timings.',
      inputSchema: {
        type: 'object',
        properties: {
          projectId: { type: 'string' },
          revision: { type: 'string' },
          versionId: { type: 'string' },
          asset: { type: 'string' },
          tolerance: { type: 'number' },
          feather: { type: 'number' },
          swap: { type: 'boolean' },
        },
        required: ['projectId', 'revision', 'versionId', 'asset'],
      },
    },
    {
      name: 'pixeloop_swap_asset',
      description: 'Swap an image or audio asset path across scenes and HTML without altering timings or animations.',
      inputSchema: {
        type: 'object',
        properties: {
          projectId: { type: 'string' },
          revision: { type: 'string' },
          versionId: { type: 'string' },
          oldPath: { type: 'string' },
          newPath: { type: 'string' },
        },
        required: ['projectId', 'revision', 'versionId', 'oldPath', 'newPath'],
      },
    },
    {
      name: 'pixeloop_kinetic_captions',
      description: 'Align captions into word-level karaoke/pop/wipe/highlight timings locally (guided by audio energy envelope when audio is present).',
      inputSchema: {
        type: 'object',
        properties: {
          projectId: { type: 'string' },
          versionId: { type: 'string' },
          style: { type: 'string', enum: ['karaoke', 'pop', 'wipe', 'highlight'] },
          emphasis: { type: 'array', items: { type: 'string' } },
          cues: { type: 'array', items: { type: 'object' } },
        },
        required: ['projectId'],
      },
    },
    {
      name: 'pixeloop_blocks',
      description: 'List, install, remove, or insert verified local Motion Block plugins.',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['list', 'install', 'remove', 'insert'] },
          blockId: { type: 'string' },
          projectId: { type: 'string' },
          revision: { type: 'string' },
          versionId: { type: 'string' },
          spec: { type: 'object' },
          fields: { type: 'object' },
        },
        required: ['action'],
      },
    },
    {
      name: 'pixeloop_render_alpha',
      description: 'Export a transparent alpha-channel video overlay (Apple ProRes 4444 .mov or WebM VP9 Alpha .webm) for NLE/web compositing.',
      inputSchema: {
        type: 'object',
        properties: {
          projectId: { type: 'string' },
          versionId: { type: 'string' },
          codec: { type: 'string', enum: ['prores4444', 'webm-alpha'] },
          audio: { type: 'string', enum: ['optional', 'silent'] },
          hardwareAcceleration: { type: 'string', enum: ['off', 'if-possible', 'required'] },
        },
        required: ['projectId'],
      },
    },
    {
      name: 'pixeloop_shot_recipes',
      description: 'Browse the 10-category curated cinematic shot recipe library (action=list) or insert any tuned shot recipe directly into a project timeline (action=insert).',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['list', 'insert'] },
          projectId: { type: 'string' },
          revision: { type: 'string' },
          versionId: { type: 'string' },
          recipeId: { type: 'string' },
          after: { type: 'string' },
          params: { type: 'object' },
        },
        required: ['action'],
      },
    },
    {
      name: 'pixeloop_capture_page',
      description: 'Capture a real product webpage or local dev server URL into 2x full-page texture PNG, up to 12 4x element cutouts, layout.json coordinates, and extracted CSS Design Tokens.',
      inputSchema: {
        type: 'object',
        properties: {
          url: { type: 'string' },
          outputDir: { type: 'string' },
          selectors: { type: 'array', items: { type: 'string' } },
          fullPage: { type: 'boolean' },
        },
        required: ['url', 'outputDir'],
      },
    },
    {
      name: 'pixeloop_build_3d_glb',
      description: 'Build a real Binary glTF 2.0 (.glb) 3D model from declarative parametric parts (box/sphere/cylinder/cone/torus + PBR materials) and optional 4-up inspection sheet.',
      inputSchema: {
        type: 'object',
        properties: {
          projectId: { type: 'string' },
          name: { type: 'string' },
          parts: { type: 'array', items: { type: 'object' } },
          renderSheet: { type: 'boolean' },
        },
        required: ['projectId', 'parts'],
      },
    },
    {
      name: 'pixeloop_diagram_svg',
      description: 'Compile concise arrow-syntax Text-to-Diagram DSL into a standalone editable SVG diagram.',
      inputSchema: {
        type: 'object',
        properties: {
          projectId: { type: 'string' },
          dsl: { type: 'string' },
          title: { type: 'string' },
        },
        required: ['dsl'],
      },
    },
    {
      name: 'pixeloop_industry_pack',
      description: 'List or create complete commercial industry blueprint packs (ecommerce-flash, saas-launch, brand-film, social-growth, fintech-report, edu-course) with optional synced 48 kHz music.',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['list', 'create'] },
          packId: { type: 'string' },
          title: { type: 'string' },
          withMusic: { type: 'boolean' },
          overrides: { type: 'object' },
        },
        required: ['action'],
      },
    },
    {
      name: 'pixeloop_audit_platform',
      description: 'Audit ad text, prices, and CTAs against real platform UI safe zones (douyin-9x16, reels-9x16, xiaohongshu-3x4, wechat-channels-9x16, youtube-16x9, billboard-16x9).',
      inputSchema: {
        type: 'object',
        properties: {
          projectId: { type: 'string' },
          versionId: { type: 'string' },
          platform: { type: 'string', enum: ['douyin-9x16', 'reels-9x16', 'xiaohongshu-3x4', 'wechat-channels-9x16', 'youtube-16x9', 'billboard-16x9'] },
          at: { type: 'number' },
        },
        required: ['projectId'],
      },
    },
    {
      name: 'pixeloop_ad_matrix',
      description: 'Generate up to 20 A/B performance ad variants (Hooks × Offers × CTAs) from a single master project.',
      inputSchema: {
        type: 'object',
        properties: {
          projectId: { type: 'string' },
          revision: { type: 'string' },
          versionId: { type: 'string' },
          hooks: { type: 'array' },
          offers: { type: 'array' },
          ctas: { type: 'array' },
        },
        required: ['projectId', 'revision', 'versionId'],
      },
    },
    {
      name: 'pixeloop_jump_cut',
      description: 'Trim silent pauses from imported video or narration and optionally normalize loudness.',
      inputSchema: {
        type: 'object',
        properties: {
          projectId: { type: 'string' },
          revision: { type: 'string' },
          versionId: { type: 'string' },
          asset: { type: 'string' },
          noiseDb: { type: 'number' },
          minSilence: { type: 'number' },
          normalizeLoudness: { type: 'boolean' },
          swap: { type: 'boolean' },
        },
        required: ['projectId', 'revision', 'versionId', 'asset'],
      },
    },
    {
      name: 'pixeloop_workflow_guide',
      description: 'Fetch concise on-demand Pixeloop workflow playbooks for one or multiple topics.',
      inputSchema: {
        type: 'object',
        properties: {
          topic: { type: 'string', enum: workflowTopics },
          topics: { type: 'array', items: { type: 'string', enum: workflowTopics } },
        },
      },
    },
  ];
}

const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);

async function dispatchMcpRequest(request, ctx) {
  if (!isRecord(request)) return rpcError(null, -32600, 'Invalid Request');
  const { id, method, params } = request;
  const hasId = Object.hasOwn(request, 'id');
  if (request.jsonrpc !== '2.0' || typeof method !== 'string' || !method ||
      (hasId && !(id === null || typeof id === 'string' || Number.isFinite(id)))) {
    return rpcError(null, -32600, 'Invalid Request');
  }
  const reply = result => hasId ? { jsonrpc: '2.0', id, result } : null;
  const fail = (code, message) => hasId ? rpcError(id, code, message) : null;
  try {
    // MCP methods take named parameters, not positional arrays.
    if (params !== undefined && !isRecord(params)) return fail(-32602, 'Invalid params: expected an object');
    if (method === 'initialize') {
      return reply({
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: 'pixeloop-mcp', version: '0.2.0' },
      });
    }
    if (method === 'notifications/initialized' || method === 'ping') return reply({});
    if (method === 'tools/list') return reply({ tools: mcpToolDefinitions() });
    if (method === 'tools/call') {
      const { name, arguments: args = {} } = params ?? {};
      if (typeof name !== 'string' || !name.trim() || !isRecord(args)) {
        return fail(-32602, 'Invalid params: expected a tool name and an optional arguments object');
      }
      try {
        return reply({ content: await executeMcpTool(name, args, ctx) });
      } catch (error) {
        return reply({ isError: true, content: [{ type: 'text', text: String(error?.message ?? error) }] });
      }
    }
    return fail(-32601, `Method not found: ${method}`);
  } catch {
    return fail(-32603, 'Internal error');
  }
}

export async function handleMcpRequest(request, ctx) {
  if (!Array.isArray(request)) return dispatchMcpRequest(request, ctx);
  if (!request.length) return rpcError(null, -32600, 'Invalid Request: empty batch');
  if (request.length > MAX_BATCH_SIZE) {
    return rpcError(null, -32600, `Batch limit exceeded (max ${MAX_BATCH_SIZE} requests)`);
  }
  const replies = [];
  for (const item of request) {
    const reply = await dispatchMcpRequest(item, ctx);
    if (reply) replies.push(reply);
  }
  return replies.length ? replies : null;
}

async function executeMcpTool(name, args, { backend, python }) {
  const jsonText = value => [{ type: 'text', text: JSON.stringify(value) }];
  if (Object.hasOwn(studioTools, name)) {
    const result = await runStudioTool(name, backend, args);
    if (name === 'pixeloop_export_asset' && result.content instanceof Uint8Array) {
      return jsonText({ ...result, content: Buffer.from(result.content).toString('base64'), encoding: 'base64' });
    }
    return jsonText(result);
  }
  if (name === 'pixeloop_create') {
    return jsonText(await backend.create({
      title: args.title,
      brief: args.brief,
      options: {
        ...(args.duration !== undefined && { duration: args.duration }),
        ...(args.fps !== undefined && { fps: args.fps }),
        ...(args.resolution && { resolution: args.resolution }),
        ...(args.aspectRatio && { aspectRatio: args.aspectRatio }),
        ...(args.mode && { mode: args.mode }),
      },
    }));
  }
  if (name === 'pixeloop_list') return jsonText({ projects: await backend.list() });
  if (name === 'pixeloop_read') return jsonText(await backend.read(args));
  if (name === 'pixeloop_save_html') return jsonText(await backend.save({ summary: '更新工程源码', ...args }));
  if (name === 'pixeloop_save_scenes') return jsonText(await backend.saveScenes(args));
  if (name === 'pixeloop_set_vibe') return jsonText(await backend.setVibe(args));
  if (name === 'pixeloop_reformat') return jsonText(await backend.reformat(args));
  if (name === 'pixeloop_lint') return jsonText(await backend.lint(args));
  if (name === 'pixeloop_import') return jsonText(await backend.importExternal(args));
  if (name === 'pixeloop_brand_kit') {
    if (args.action === 'list') return jsonText({ kits: await backend.brandKits.list() });
    if (args.action === 'save') return jsonText(await backend.brandKits.save(args.kit));
    if (args.action === 'delete') return jsonText(await backend.brandKits.remove(args.kitId));
    if (args.action === 'apply') return jsonText(await backend.applyBrandKit(args));
  }
  if (name === 'pixeloop_remake_reference') return jsonText(await backend.remakeReference(args));
  if (name === 'pixeloop_cutout_image') return jsonText(await backend.cutoutAsset(args));
  if (name === 'pixeloop_swap_asset') return jsonText(await backend.swapAsset(args));
  if (name === 'pixeloop_kinetic_captions') return jsonText(await backend.kineticCaptions(args));
  if (name === 'pixeloop_blocks') {
    if (args.action === 'list') return jsonText({ blocks: await backend.blockPlugins.list() });
    if (args.action === 'install') return jsonText(await backend.blockPlugins.install(args.spec));
    if (args.action === 'remove') return jsonText(await backend.blockPlugins.remove(args.blockId));
    if (args.action === 'insert') return jsonText(await backend.insertBlock(args));
  }
  if (name === 'pixeloop_render_alpha') return jsonText(await backend.renderAlpha(args));
  if (name === 'pixeloop_shot_recipes') {
    if (args.action === 'list') return jsonText(backend.shotRecipeCatalog());
    return jsonText(await backend.insertShotRecipe(args));
  }
  if (name === 'pixeloop_capture_page') return jsonText(await captureProductPage(args));
  if (name === 'pixeloop_build_3d_glb') return jsonText(await backend.build3dModel(args));
  if (name === 'pixeloop_diagram_svg') return jsonText(await backend.renderDiagram(args));
  if (name === 'pixeloop_industry_pack') {
    if (args.action === 'list') return jsonText(backend.industryPacks());
    return jsonText(await backend.createFromIndustryPack(args));
  }
  if (name === 'pixeloop_audit_platform') return jsonText(await backend.auditPlatform(args));
  if (name === 'pixeloop_ad_matrix') return jsonText(await backend.createAdMatrix(args));
  if (name === 'pixeloop_jump_cut') return jsonText(await backend.jumpCutAsset(args));
  if (name === 'pixeloop_workflow_guide') return jsonText(getWorkflowGuide(args.topic ?? 'all', args.topics));
  if (name === 'pixeloop_synthesize_stems') {
    return jsonText(await synthesizeStems(backend, { attach: true, ...args }, python));
  }
  if (name === 'pixeloop_inspect') {
    const evidence = await backend.inspect(args);
    const sheet = await backend.reviewSheet?.(evidence).catch(() => null);
    const out = [{ type: 'text', text: JSON.stringify({ ...evidence, ...(sheet && { sheetPath: sheet.imagePath }) }) }];
    if (sheet?.imagePath) {
      const bytes = await readFile(sheet.imagePath).catch(() => null);
      if (bytes) out.push({ type: 'image', data: bytes.toString('base64'), mimeType: 'image/jpeg' });
    }
    return out;
  }
  if (name === 'pixeloop_render') {
    return jsonText(await backend.render({
      audio: 'optional',
      quality: 'standard',
      waitSeconds: 90,
      ...args,
    }));
  }
  throw new Error(`Unknown tool: ${name}`);
}

export async function runStdioMcpServer(dataRoot) {
  const ctx = createMcpBackend(dataRoot);
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  const write = msg => process.stdout.write(JSON.stringify(msg) + '\n');
  try {
    for await (const line of rl) {
      if (!line.trim()) continue;
      let request;
      try { request = JSON.parse(line); }
      catch { write(rpcError(null, -32700, 'Parse error')); continue; }
      const response = await handleMcpRequest(request, ctx);
      if (response) write(response);
    }
  } finally {
    rl.close();
    await ctx.backend.close();
  }
}

function normalizeAuthority(value) {
  if (typeof value !== 'string' ||
      !/^(?:[a-z\d-]+(?:\.[a-z\d-]+)*|\[[\da-f:.]+\])(?::\d{1,5})?$/i.test(value)) return null;
  return URL.canParse(`http://${value}`) ? value.toLowerCase() : null;
}

function normalizeOrigin(value) {
  const match = /^(https?):\/\/(.+)$/i.exec(value ?? '');
  if (!match || !normalizeAuthority(match[2])) return null;
  return new URL(value).origin;
}

function readAllowlist(value, normalize, key) {
  return new Set(value.split(',').map(entry => entry.trim()).filter(Boolean).map(entry => {
    const normalized = normalize(entry);
    if (!normalized) throw new Error(`${key} contains an invalid entry.`);
    return normalized;
  }));
}

const digestToken = value => createHash('sha256').update(value).digest();

export async function startHttpMcpServer({
  dataRoot, port = 3456, host,
  token = process.env.PIXELOOP_MCP_TOKEN ?? '',
  allowedHosts = process.env.PIXELOOP_MCP_ALLOWED_HOSTS ?? '',
  allowedOrigins = process.env.PIXELOOP_MCP_ALLOWED_ORIGINS ?? '',
} = {}) {
  const bindHost = (host ?? process.env.PIXELOOP_BIND_HOST ?? '127.0.0.1').toLowerCase();
  const bindAuthority = bindHost.includes(':') ? `[${bindHost}]` : bindHost;
  const localBind = LOOPBACK_AUTHORITIES.includes(bindAuthority);
  if (!localBind && (typeof token !== 'string' || !token.trim())) {
    throw new Error('Pixeloop HTTP MCP 绑定非回环地址需要设置非空的 PIXELOOP_MCP_TOKEN (bearer token).');
  }
  if (token !== '' && (typeof token !== 'string' || !/^[a-z\d._~+/-]+=*$/i.test(token))) {
    throw new Error('PIXELOOP_MCP_TOKEN must be a valid bearer token without spaces.');
  }
  const tokenHash = token ? digestToken(token) : null;
  const hosts = readAllowlist(allowedHosts, normalizeAuthority, 'PIXELOOP_MCP_ALLOWED_HOSTS');
  const origins = readAllowlist(allowedOrigins, normalizeOrigin, 'PIXELOOP_MCP_ALLOWED_ORIGINS');
  const json = (res, status, value) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(value));
  };
  const ctx = createMcpBackend(dataRoot);
  const server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Vary', 'Origin');
    try {
      const [reqHost, ...otherHosts] = req.headersDistinct.host ?? [];
      if (otherHosts.length || !hosts.has(reqHost?.toLowerCase())) {
        return json(res, 403, { error: 'Host is not allowed.' });
      }
      const [reqOrigin, ...otherOrigins] = req.headersDistinct.origin ?? [];
      if (reqOrigin !== undefined) {
        const origin = normalizeOrigin(reqOrigin);
        const loopbackOrigin = origin && LOOPBACK_AUTHORITIES.includes(new URL(origin).hostname);
        if (otherOrigins.length || !origin || (!loopbackOrigin && !origins.has(origin))) {
          return json(res, 403, { error: 'Origin is not allowed.' });
        }
        res.setHeader('Access-Control-Allow-Origin', reqOrigin);
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version');
      }

      if (req.method === 'OPTIONS') {
        res.writeHead(204).end();
        return;
      }
      const path = req.url?.split('?', 1)[0];
      if ((req.method === 'GET' || req.method === 'HEAD') && path === '/health') {
        // Keep the existing unauthenticated loopback health shape for local clients.
        return json(res, 200, tokenHash ? { ok: true } :
          { ok: true, server: 'pixeloop-mcp', protocolVersion: PROTOCOL_VERSION, tools: mcpToolDefinitions().length });
      }
      if (path !== '/mcp' && path !== '/') return json(res, 404, { error: 'Not found. Use POST /mcp or GET /health.' });
      if (tokenHash) {
        const [auth, ...otherAuth] = req.headersDistinct.authorization ?? [];
        const credential = /^Bearer +([a-z\d._~+/-]+=*)$/i.exec(auth ?? '')?.[1];
        if (otherAuth.length || !credential || !timingSafeEqual(digestToken(credential), tokenHash)) {
          res.setHeader('WWW-Authenticate', 'Bearer');
          return json(res, 401, { error: 'A valid bearer token is required.' });
        }
      }
      if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST, OPTIONS');
        return json(res, 405, { error: 'Method not allowed. Use POST /mcp.' });
      }
      const chunks = [];
      let total = 0;
      for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        total += chunk.length;
        if (total > MAX_REQUEST_BYTES) {
          res.setHeader('Connection', 'close');
          return json(res, 413, rpcError(null, -32600, 'Payload too large'));
        }
        chunks.push(chunk);
      }
      let payload;
      try { payload = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
      catch { return json(res, 400, rpcError(null, -32700, 'Parse error')); }
      const reply = await handleMcpRequest(payload, ctx);
      const invalidBatch = Array.isArray(payload) && (!payload.length || payload.length > MAX_BATCH_SIZE);
      if (reply) return json(res, invalidBatch ? 400 : 200, reply);
      res.writeHead(202).end();
    } catch {
      if (res.destroyed || res.headersSent) res.destroy();
      else json(res, 500, rpcError(null, -32603, 'Internal error'));
    }
  });

  // Resolve the localhost alias ourselves so enabling it cannot bind a non-loopback address.
  await new Promise((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(port, bindHost === 'localhost' ? '127.0.0.1' : bindHost, () => {
      server.off('error', rejectListen);
      const { port: boundPort } = server.address();
      const localHosts = bindHost === '0.0.0.0' || bindHost === '::' ?
        LOOPBACK_AUTHORITIES : [...LOOPBACK_AUTHORITIES, bindAuthority];
      for (const authority of localHosts) {
        hosts.add(`${authority}:${boundPort}`);
        if (boundPort === 80) hosts.add(authority);
      }
      resolveListen();
    });
  });
  const actualPort = server.address().port;
  const displayHost = bindHost === '0.0.0.0' || bindHost === 'localhost' ? '127.0.0.1' :
    bindHost === '::' ? '[::1]' : bindAuthority;
  let closing;
  return {
    server,
    port: actualPort,
    endpoint: `http://${displayHost}:${actualPort}/mcp`,
    health: `http://${displayHost}:${actualPort}/health`,
    close() {
      return closing ??= (async () => {
        await new Promise(resolveClose => server.close(() => resolveClose()));
        await ctx.backend.close();
      })();
    },
  };
}
