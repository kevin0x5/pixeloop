import { readFile, stat } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import { brandStyle } from './composition-brand.mjs';
import { projectPath, workspaceAsset } from './composition-files.mjs';
import { kitClientScript, vibeStyle } from './composition-kit.mjs';
import { readScenes, scenePage } from './composition-scenes.mjs';
import { Invalid } from './domain.mjs';

// Only layouts whose picture can run as editable XHTML/SVG. A canvas used
// just to measure text (continuous charts) is not part of the picture.
const layouts = new Set([
  'title', 'list', 'compare', 'chart', 'poster', 'readout', 'wordmark', 'lanes', 'page', 'detail',
  'redline', 'flow', 'code', 'terminal', 'infographic', 'logoreveal', 'barrace', 'explainer',
  'screencast', 'iso3d', 'stack3d', 'operation', 'adhook', 'adoffer', 'adproof', 'adcta',
]);
const vectorObjects = new Set(['joint', 'book', 'parcel']);
const assetTypes = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
const maxAssetBytes = 16 * 1024 * 1024;
const advise = 'Export the regular video to retain the original picture.';

export function supportsSvgStory(film){
  const scenes=film.scenePlan?.scenes;
  return Array.isArray(scenes)&&scenes.length>0&&scenes.length<=60&&film.frameMode!=='replay'&&!film.soundBindings?.length&&
    scenes.every(s=>s&&!s.material&&layouts.has(s.layout??'list')&&Array.isArray(s.objects??[])&&(s.objects??[]).every(o=>vectorObjects.has(o?.kind))&&
      [s.asset,s.operation?.resultAsset].every(path=>!path||typeof path==='string'&&Object.hasOwn(assetTypes,extname(path).toLowerCase())));
}

function staticRaster(data, type) {
  if (type === 'image/png') {
    if (data.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') return false;
    for (let i = 8; i + 12 <= data.length;) {
      const length = data.readUInt32BE(i);
      if (i + 12 + length > data.length) return false;
      const chunk = data.toString('ascii', i + 4, i + 8);
      if (chunk === 'acTL') return false;
      if (chunk === 'IDAT') return true;
      i += 12 + length;
    }
    return false;
  }
  if (type === 'image/webp') {
    return data.length >= 20 && data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP'
      && !(data.toString('ascii', 12, 16) === 'VP8X' && (data[20] & 2));
  }
  return data[0] === 255 && data[1] === 216;
}

export async function svgStoryPicture(root, film, signal) {
  const { scenePlan, fps } = film;
  if (!Array.isArray(scenePlan?.scenes) || !scenePlan.scenes.length || film.frameMode === 'replay') {
    throw new Invalid('SVG Story requires structured scenes; it cannot repackage custom HTML, SVG pages, or canvas. Use structured scenes or export the regular video.');
  }
  if (film.soundBindings?.length)
    throw new Invalid(`SVG Story cannot yet preserve sound-driven picture bindings. ${advise}`);
  if (scenePlan.scenes.length > 60) throw new Invalid('SVG Story supports up to 60 scenes.');
  for (const scene of scenePlan.scenes) {
    if (!scene || typeof scene !== 'object') throw new Invalid('SVG Story needs valid structured scenes.');
    if (!layouts.has(scene.layout ?? 'list'))
      throw new Invalid(`SVG Story cannot preserve the "${scene.layout}" layout in "${scene.title ?? scene.id}". ${advise}`);
  }
  // The backend passes readTimeline's compiled plan. Also accept uncompiled
  // structured scenes from direct makeSvgStory calls, through the same parser.
  const plan = scenePlan.brand && scenePlan.scenes.every(scene => scene.link && Array.isArray(scene.objects) && Array.isArray(scene.cues))
    ? scenePlan
    : await readScenes(root, {
      ...film, scenes: scenePlan.scenes, brand: scenePlan.brand, domain: scenePlan.domain, sceneLanguage: scenePlan.language,
    }, fps);
  const assets = Object.create(null);
  let bytes = 0, previousEnd = 0;
  for (const scene of plan.scenes) {
    signal?.throwIfAborted();
    if (!Number.isInteger(scene.startFrame) || !Number.isInteger(scene.endFrame)
        || scene.startFrame !== previousEnd || scene.endFrame - scene.startFrame !== scene.frames || scene.frames <= 0) {
      throw new Invalid('SVG Story requires contiguous scene ranges on the project frame clock.');
    }
    previousEnd = scene.endFrame;
    if (scene.objects.some(object => !vectorObjects.has(object.kind)))
      throw new Invalid(`SVG Story cannot preserve the canvas artwork in "${scene.title}". ${advise}`);
    for (const path of [scene.asset, scene.operation?.resultAsset]) {
      if (!path || Object.hasOwn(assets, path)) continue;
      const type = assetTypes[extname(path).toLowerCase()];
      if (!type) throw new Invalid(`SVG Story cannot embed "${path}". Use a still PNG, JPEG, or WebP, or export the regular video.`);
      let data;
      try {
        const file = await workspaceAsset(resolve(root), projectPath(path));
        const info = await stat(file);
        if (!info.isFile()) throw new Error('Not a file');
        if (info.size > maxAssetBytes - bytes)
          throw new Invalid('SVG Story embeds at most 16 MiB of still images. Use smaller images or export the regular video.');
        data = await readFile(file, { signal });
      } catch (error) {
        signal?.throwIfAborted();
        if (error instanceof Invalid) throw error;
        throw new Invalid(`SVG Story cannot read the picture asset "${path}". Re-import it and try again.`);
      }
      bytes += data.length;
      if (bytes > maxAssetBytes)
        throw new Invalid('SVG Story embeds at most 16 MiB of still images. Use smaller images or export the regular video.');
      if (!staticRaster(data, type))
        throw new Invalid(`SVG Story needs a valid still image, but "${path}" is invalid or animated. Use a still PNG, JPEG, or WebP.`);
      assets[path] = `data:${type};base64,${data.toString('base64')}`;
    }
  }
  if (previousEnd !== Math.round(film.duration * fps))
    throw new Invalid('SVG Story scene ranges do not match the project duration.');

  // Reuse the canonical structured renderer, not a second set of layouts.
  // Only unwrap markup generated by scenePage; never read the project's HTML.
  const source = scenePage({ ...film, scenePlan: plan });
  const picture = /<style>([\s\S]+?)<\/style><\/head><body><main id="stage"><\/main><script>\s*const book=[^\n]+, stage=document\.getElementById\('stage'\);\n([\s\S]+)<\/script><\/body><\/html>$/.exec(source);
  if (!picture) throw new Error('Could not package the Pixeloop structured scene renderer.');
  const [, styles, draw] = picture;
  return {
    plan, assets,
    style: (brandStyle(plan.brand.palette) + (film.vibe ? vibeStyle(film.vibe) : ''))
      .replace(/<\/?style\b[^>]*>/g, '') + styles
      .replace('*{box-sizing:border-box}html,body{', '#px-picture,#px-picture *{box-sizing:border-box}#px-picture{position:relative;')
      .replace('body{font-family:', '#px-picture{font-family:')
      .replaceAll('#caption', '#px-caption-layer') +
      '#px-picture .px-explainer-step{transition:none}', // step highlights follow the movie clock
    script: `(${storyPictureDocument.toString()})(function(document, book, stage, innerWidth, innerHeight) {
      ${kitClientScript(film.width, film.height, film.vibe,film.actionCamera,film.actionBeats,film.fps,film.typefaces,film.sketchVersion)}
      ${draw}
    });`,
  };
}

// This adapter is executed in the exported SVG document. Its XHTML elements
// and the renderer's native SVG paths remain live, selectable DOM nodes.
function storyPictureDocument(install) {
  const host = document.getElementById('px-picture');
  const stage = document.getElementById('stage');
  const meta = JSON.parse(document.getElementById('px-story-meta').textContent);
  const assets = JSON.parse(document.getElementById('px-picture-assets').textContent);
  const HTML = 'http://www.w3.org/1999/xhtml';
  const template = document.implementation.createHTMLDocument().createElement('template');
  // SVG is parsed as XML; use the HTML fragment parser for the renderer's
  // known XHTML templates (including their inline <svg> children).
  const fragment = {
    set(markup) {
      template.innerHTML = markup;
      this.replaceChildren(document.importNode(template.content, true));
    },
    get: Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML').get,
  };
  const pictureDocument = {
    documentElement: host,
    createElement(tag) {
      const node = document.createElementNS(HTML, tag);
      Object.defineProperty(node, 'innerHTML', fragment);
      return node;
    },
    createElementNS: document.createElementNS.bind(document),
  };
  const { width, height, fps, captionPunctuation, scenePlan } = meta;
  window.pixeloopBrand = Object.freeze(scenePlan.brand.palette ?? {});
  const scenes = meta.scenes.map(({ start, end, ...scene }) => ({
    ...scene,
    ...(scene.asset && { asset: assets[scene.asset] }),
    ...(scene.operation?.resultAsset && { operation: { ...scene.operation, resultAsset: assets[scene.operation.resultAsset] } }),
  }));
  install(pictureDocument, { width, height, fps, captionPunctuation, plan: { ...scenePlan, scenes } }, stage, width, height);
  stage.querySelectorAll('article[data-pixeloop-scene]').forEach((el, i) => {
    const scene = meta.scenes[i];
    el.id = 'scene-' + scene.id;
    el.classList.add('px-scene');
    el.dataset.layout = scene.layout;
    el.dataset.start = scene.start;
    el.dataset.end = scene.end;
  });
}
