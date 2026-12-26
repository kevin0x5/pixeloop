import { currentSketch } from './sketch-version.mjs';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { NativeComposition } from './native-composition.mjs';
import { availableChromium, renderComposition, renderTransparentVideo } from './composition-render.mjs';
import { auditStillImage, render3dContactSheet, renderCarouselImages, renderDesignPack, renderStillImage, renderVectorPdf } from './composition-image.mjs';
import { makeExplainerPlayer, makeMicrosite } from './composition-microsite.mjs';
import { makeSvgStory } from './composition-svg-story.mjs';
import { makeStoryboardWall } from './composition-storyboard.mjs';
import { auditSceneVariety } from './composition-lint.mjs';
import { captureProductPage } from './page-capture.mjs';
import { buildJianYingDraft, exportJianYingDraftZip } from './jianying-export.mjs';
import { instantiateShotRecipe, listShotRecipes, shotCategories } from './shot-recipes.mjs';
import { listPromptGallery, promptGallery } from './prompt-gallery.mjs';
import { buildLogoVariants, exportLogoBrandKit, logoArchetypes, renderLogoStressSheet } from './logo-studio.mjs';
import { exportDesignMd, exportTokensCss, importDesignMd } from './brand-kits.mjs';
import { contrastRatio, deriveTonalSystem, hexToOklch, oklchToHex, renderDesignSpecSheetHtml, renderStandardDesignMd, renderTokensCss } from './design-tokens.mjs';
import { decodeSpectralSamples, encodeAudioFileToSpectralCode, encodeSpectralSamples } from './spectral-audio.mjs';
import { computeAudioSpectrum, planAutoSfxFromScenes, synthesizeSfxTrack, synthesizeStudioTrack, synthMoods } from './synth-engine.mjs';
import { compositeStudioCutout } from './media-slot.mjs';
import { detectTtsCapabilities } from './narration.mjs';
export { propagation, illustration } from './science-illustration.mjs';
import { compileMeshSpec, createMeshBuilder } from './mesh-builder.mjs';
import { parseDiagramDsl, renderDiagramSvg } from './diagram-dsl.mjs';
import { auditPlatformSafeZone, planAdMatrix, platformSafeZones } from './ad-studio.mjs';
import { instantiateIndustryPack, listIndustryPacks } from './industry-packs.mjs';
import { runDoctor } from './doctor.mjs';
import { rendererTools } from './render.mjs';
import { listModelProfiles, resolveModelProfile } from './model-profiles.mjs';

export { buildPoster, buildOutlinedPoster } from './poster-studio.mjs';
export { directFilm } from './film-director.mjs';
export { synthesizeStudioBundle } from './synth-engine.mjs';

// Programmable Headless ESM SDK for CI pipelines, Node scripts, and server automation.
export function openStudio(options = {}) {
  const { dataDir = process.env.PIXELOOP_DATA ?? join(homedir(), '.pixeloop'), chromium = availableChromium() } = options;
  const { ffmpeg, ffprobe, python } = rendererTools(options);
  const root = join(resolve(dataDir), 'native-compositions');
  const backend = new NativeComposition({ root, ffmpeg, ffprobe, python, chromium });
  return {
    backend,
    doctor: () => runDoctor({ dataDir, tools: { chromium, ffmpeg, ffprobe, python } }),
    modelProfiles: () => ({ active: resolveModelProfile(), supported: listModelProfiles() }),
    create: opts => backend.create(opts),
    createCreative: (opts, signal) => backend.createCreative(opts, signal),
    readCreative: async ({ projectId }) => (await backend.read({ projectId })).creative ?? {},
    updateCreative: (opts, signal) => backend.updateCreative(opts, signal),
    setStyle: (opts, signal) => backend.setStyle(opts, signal),
    list: () => backend.list(),
    read: opts => backend.read(opts),
    saveHtml: opts => backend.save(opts),
    saveScenes: opts => backend.saveScenes(opts),
    editScene: (opts, signal) => backend.editScene(opts, signal),
    lint: opts => backend.lint(opts),
    inspect: (opts, signal) => backend.inspect(opts, signal),
    waitForExport: (job, signal) => backend.waitForExport(job, signal),
    renderFilm: (opts, signal) => backend.render({ audio: 'optional', quality: 'standard', waitSeconds: 90, ...opts }, signal),
    renderStill: (opts, signal) => backend.renderImage(opts, signal),
    renderCarousel: (opts, signal) => backend.renderCarousel(opts, signal),
    renderPdf: (opts, signal) => backend.renderPdf(opts, signal),
    renderDesignPack: (opts, signal) => backend.renderDesignPack(opts, signal),
    auditImage: (opts, signal) => backend.auditImage(opts, signal),
    delivery: (projectId, versionId, kind, options) => backend.delivery(projectId, versionId, kind, options),
    exportMicrosite: (projectId, versionId, options) => backend.delivery(projectId, versionId, 'microsite', options),
    exportExplainerHtml: (projectId, versionId, options) => backend.delivery(projectId, versionId, 'explainer-html', options),
    exportSvgStory: (projectId, versionId, options) => backend.delivery(projectId, versionId, 'svg-story', options),
    exportStoryboard: (projectId, versionId, options) => backend.delivery(projectId, versionId, 'storyboard-html', options),
    synthesizeMusic: (opts, signal) => backend.synthesizeMusic(opts, signal),
    build3dModel: (opts, signal) => backend.build3dModel(opts, signal),
    renderDiagram: (opts, signal) => backend.renderDiagram(opts, signal),
    industryPacks: () => backend.industryPacks(),
    createFromPack: (opts, signal) => backend.createFromIndustryPack(opts, signal),
    auditPlatform: (opts, signal) => backend.auditPlatform(opts, signal),
    createAdMatrix: opts => backend.createAdMatrix(opts),
    renderAlpha: (opts, signal) => backend.renderAlpha(opts, signal),
    jumpCut: (opts, signal) => backend.jumpCutAsset(opts, signal),
    applyBrandKit: (opts, signal) => backend.applyBrandKit(opts, signal),
    insertBlock: (opts, signal) => backend.insertBlock(opts, signal),
    kineticCaptions: (opts, signal) => backend.kineticCaptions(opts, signal),
    close: () => backend.close(),
  };
}

// One-shot zero-boilerplate HTML -> MP4 render helper for CI/batch scripts.
export async function renderHtmlToVideo({
  html,
  output,
  width = 1920,
  height = 1080,
  fps = 30,
  duration = 5,
  quality = 'standard',
  scale = 1,
  audio = 'optional',
  audioMixMode = 'full',
  workers = 'auto',
  hardwareAcceleration = 'off',
  loudness = 'off',
  motionBlur = null,
  ffmpeg = process.env.PIXELOOP_FFMPEG ?? 'ffmpeg',
  ffprobe = process.env.PIXELOOP_FFPROBE ?? 'ffprobe',
  chromium = availableChromium(),
  signal,
}) {
  const scratch = await mkdtemp(join(tmpdir(), 'pixeloop-sdk-video-'));
  try {
    await writeFile(join(scratch, 'composition.json'), JSON.stringify({ sketchVersion: currentSketch, width, height, fps, duration }, null, 2));
    await writeFile(join(scratch, 'index.html'), html);
    const dest = resolve(output);
    await mkdir(dirname(dest), { recursive: true });
    const checks = await renderComposition({
      root: scratch, output: dest, chromium, ffmpeg, ffprobe, audio, audioMixMode, quality,
      scale, workers, hardwareAcceleration, loudness, motionBlur, signal,
    });
    return { output: dest, checks };
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

// One-shot zero-boilerplate HTML -> Ultra-HD PNG/WebP/JPG still render helper.
export async function renderHtmlToImage({
  html,
  output,
  width = 1920,
  height = 1080,
  fps = 30,
  duration = 1,
  at = 0,
  format = 'png',
  scale = 2,
  quality = 94,
  transparent = false,
  aspectRatio,
  chromium = availableChromium(),
  signal,
}) {
  const scratch = await mkdtemp(join(tmpdir(), 'pixeloop-sdk-img-'));
  try {
    await writeFile(join(scratch, 'composition.json'), JSON.stringify({ sketchVersion: currentSketch, width, height, fps, duration }, null, 2));
    await writeFile(join(scratch, 'index.html'), html);
    const dest = resolve(output);
    await mkdir(dirname(dest), { recursive: true });
    return await renderStillImage({
      root: scratch, output: dest, chromium, at, format, scale, quality, transparent, aspectRatio, signal,
    });
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

// One-shot zero-boilerplate HTML -> Transparent Alpha Video (ProRes 4444 .mov or WebM VP9 Alpha .webm).
export async function renderHtmlToAlphaVideo({
  html,
  output,
  width = 1920,
  height = 1080,
  fps = 30,
  duration = 4,
  codec = 'webm-alpha',
  ffmpeg = process.env.PIXELOOP_FFMPEG ?? 'ffmpeg',
  ffprobe = process.env.PIXELOOP_FFPROBE ?? 'ffprobe',
  chromium = availableChromium(),
  signal,
}) {
  const scratch = await mkdtemp(join(tmpdir(), 'pixeloop-sdk-alpha-'));
  try {
    await writeFile(join(scratch, 'composition.json'), JSON.stringify({ sketchVersion: currentSketch, width, height, fps, duration }, null, 2));
    await writeFile(join(scratch, 'index.html'), html);
    const dest = resolve(output);
    await mkdir(dirname(dest), { recursive: true });
    return await renderTransparentVideo({
      root: scratch, output: dest, chromium, ffmpeg, ffprobe, codec, signal,
    });
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

export { auditPlatformSafeZone, auditSceneVariety, auditStillImage, buildJianYingDraft, buildLogoVariants, captureProductPage, compileMeshSpec, compositeStudioCutout, computeAudioSpectrum, contrastRatio, createMeshBuilder, decodeSpectralSamples, deriveTonalSystem, detectTtsCapabilities, encodeAudioFileToSpectralCode, encodeSpectralSamples, exportDesignMd, exportJianYingDraftZip, exportLogoBrandKit, exportTokensCss, hexToOklch, importDesignMd, instantiateIndustryPack, instantiateShotRecipe, listIndustryPacks, listPromptGallery, listShotRecipes, logoArchetypes, makeExplainerPlayer, makeMicrosite, makeStoryboardWall, makeSvgStory, oklchToHex, parseDiagramDsl, planAdMatrix, planAutoSfxFromScenes, platformSafeZones, promptGallery, render3dContactSheet, renderCarouselImages, renderDesignPack, renderDesignSpecSheetHtml, renderDiagramSvg, renderLogoStressSheet, renderStandardDesignMd, renderStillImage, renderTokensCss, renderVectorPdf, renderComposition, renderTransparentVideo, runDoctor, shotCategories, synthesizeSfxTrack, synthesizeStudioTrack, synthMoods, listModelProfiles, resolveModelProfile };
