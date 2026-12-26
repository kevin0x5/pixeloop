// Planning and review profiles select models configured in the host.
// Availability depends on the provider and account.

export const modelProfiles = Object.freeze({
  'deepseek-flash': Object.freeze({
    id: 'deepseek-flash',
    label: 'DeepSeek Flash（默认高速）',
    provider: 'deepseek-official',
    model: 'deepseek-flash',
    maxTokens: 8192,
    reasoningEffort: 'off',
  }),
  'deepseek-chat': Object.freeze({
    id: 'deepseek-chat',
    label: 'DeepSeek Chat',
    provider: 'deepseek-official',
    model: 'deepseek-chat',
    maxTokens: 8192,
    reasoningEffort: 'off',
  }),
  'hy4-flash': Object.freeze({
    id: 'hy4-flash',
    label: 'HY4 Flash（高速多模态）',
    provider: 'hy',
    model: 'hy4-flash',
    maxTokens: 16384,
    reasoningEffort: 'low',
  }),
  hy4: Object.freeze({
    id: 'hy4',
    label: 'HY4（旗舰多模态）',
    provider: 'hy',
    model: 'hy4',
    maxTokens: 16384,
    reasoningEffort: 'medium',
  }),
  glm: Object.freeze({
    id: 'glm',
    label: 'GLM-5.4（智谱旗舰多模态）',
    provider: 'zai',
    model: 'glm-5.4',
    maxTokens: 16384,
    reasoningEffort: 'medium',
    aliases: ['glm-5.4'],
  }),
  'glm-flash': Object.freeze({
    id: 'glm-flash',
    label: 'GLM-5.3 Flash（智谱高速）',
    provider: 'zai',
    model: 'glm-5.3-flash',
    maxTokens: 16384,
    reasoningEffort: 'low',
    aliases: ['glm-5.3-flash'],
  }),
  minimax: Object.freeze({
    id: 'minimax',
    label: 'MiniMax-M4（旗舰多模态）',
    provider: 'minimax',
    model: 'MiniMax-M4',
    maxTokens: 16384,
    reasoningEffort: 'medium',
    aliases: ['minimax-m4'],
  }),
  'minimax-flash': Object.freeze({
    id: 'minimax-flash',
    label: 'MiniMax-M3.1 Flash（高速多模态）',
    provider: 'minimax',
    model: 'MiniMax-M3.1-Flash',
    maxTokens: 16384,
    reasoningEffort: 'low',
    aliases: ['minimax-m3.1-flash'],
  }),
  kimi: Object.freeze({
    id: 'kimi',
    label: 'Kimi K3.1 Pro（旗舰多模态）',
    provider: 'moonshot',
    model: 'kimi-k3.1-pro',
    maxTokens: 16384,
    reasoningEffort: 'medium',
    aliases: ['kimi-k3.1-pro'],
  }),
  'kimi-fast': Object.freeze({
    id: 'kimi-fast',
    label: 'Kimi K3（均衡多模态）',
    provider: 'moonshot',
    model: 'kimi-k3',
    maxTokens: 16384,
    reasoningEffort: 'low',
    aliases: ['kimi-k3'],
  }),
  qwen: Object.freeze({
    id: 'qwen',
    label: 'Qwen 3.8 Max（通义旗舰）',
    provider: 'qwen',
    model: 'qwen3.8-max',
    maxTokens: 16384,
    reasoningEffort: 'medium',
    aliases: ['qwen3.8-max'],
  }),
  'qwen-flash': Object.freeze({
    id: 'qwen-flash',
    label: 'Qwen 3.8 Flash（通义高速）',
    provider: 'qwen',
    model: 'qwen3.8-flash',
    maxTokens: 16384,
    reasoningEffort: 'low',
    aliases: ['qwen3.8-flash'],
  }),
  doubao: Object.freeze({
    id: 'doubao',
    label: 'Doubao Seed Evolving（豆包旗舰）',
    provider: 'doubao',
    model: 'doubao-seed-evolving',
    maxTokens: 16384,
    reasoningEffort: 'medium',
    aliases: ['doubao-seed-evolving'],
  }),
  'doubao-lite': Object.freeze({
    id: 'doubao-lite',
    label: 'Doubao Seed 2.0 Lite（豆包轻量高速）',
    provider: 'doubao',
    model: 'doubao-seed-2-0-lite',
    maxTokens: 16384,
    reasoningEffort: 'low',
    aliases: ['doubao-seed-2-0-lite'],
  }),
});

const aliasMap = new Map();
for (const profile of Object.values(modelProfiles)) {
  aliasMap.set(profile.id, profile);
  aliasMap.set(profile.model.toLowerCase(), profile);
  for (const alias of profile.aliases ?? []) aliasMap.set(alias.toLowerCase(), profile);
}

export function listModelProfiles() {
  return Object.values(modelProfiles);
}

export function resolveModelProfile(env = process.env) {
  const requested = String(env.PIXELOOP_MODEL_PROFILE ?? '').trim().toLowerCase();
  const matched = aliasMap.get(requested) ?? null;
  const base = matched ?? modelProfiles['deepseek-flash'];
  const maxTokens = Number(env.PIXELOOP_MAX_TOKENS);
  return {
    profile: matched ? matched.id : (env.PIXELOOP_PROVIDER || env.PIXELOOP_MODEL ? 'custom' : base.id),
    provider: env.PIXELOOP_PROVIDER || base.provider,
    model: env.PIXELOOP_MODEL || base.model,
    maxTokens: Number.isInteger(maxTokens) && maxTokens >= 1024 ? maxTokens : base.maxTokens,
    reasoningEffort: env.PIXELOOP_REASONING_EFFORT || base.reasoningEffort,
  };
}
