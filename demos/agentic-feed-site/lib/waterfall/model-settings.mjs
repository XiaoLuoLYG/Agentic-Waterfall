const thinkingParameters = {temperature:1, enable_thinking:false, thinking:{type:'disabled'}, extra_body:{thinking:{type:'disabled'}}};

export function describeModelFile(raw, env = {}) {
  const shown = raw && typeof raw === 'object' && !Array.isArray(raw) ? {...raw} : {};
  if (typeof env.OPENAI_BASE_URL === 'string' && env.OPENAI_BASE_URL) shown.apiBase = env.OPENAI_BASE_URL;
  if (typeof env.OPENAI_MODEL === 'string' && env.OPENAI_MODEL) { shown.modelName = env.OPENAI_MODEL; shown.recommendationModelName = env.OPENAI_MODEL; }
  if (typeof env.WATERFALL_API_KEY === 'string' && env.WATERFALL_API_KEY) shown.apiKey = env.WATERFALL_API_KEY;
  else if (typeof env.OPENAI_API_KEY === 'string' && env.OPENAI_API_KEY) shown.apiKey = env.OPENAI_API_KEY;
  const key = currentKey(shown) || '';
  const model = shown.recommendationModelName || shown.modelName || '';
  return {apiBase: typeof shown.apiBase === 'string' ? shown.apiBase : '', model: typeof model === 'string' ? model : '', apiKey: typeof key === 'string' ? key : '', keyConfigured: typeof key === 'string' && key.length > 0};
}

export function applyModelFile(raw, input) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('模型配置无效');
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('需要 JSON 对象');
  const apiBase = typeof input.apiBase === 'string' ? input.apiBase.trim() : '';
  const model = typeof input.model === 'string' ? input.model.trim() : '';
  let endpoint;
  try { endpoint = new URL(apiBase.endsWith('/') ? apiBase : apiBase + '/'); } catch { throw Error('模型地址无效'); }
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) throw Error('模型地址无效');
  if (!model || model.length > 200 || /[\r\n]/.test(model)) throw Error('模型名称无效');
  const next = structuredClone(raw);
  next.apiBase = endpoint.href.replace(/\/$/, '');
  next.modelName = model;
  next.recommendationModelName = model;
  if (typeof input.apiKey === 'string' && input.apiKey !== '') {
    if (input.apiKey.length < 8 || input.apiKey.length > 500 || /[\r\n]/.test(input.apiKey)) throw Error('API key 无效');
    next.apiKey = input.apiKey;
    if (Array.isArray(next.accounts)) {
      const account = next.accounts.find(item => item && typeof item === 'object');
      if (account) account.apiKey = input.apiKey;
    }
  } else {
    delete next.apiKey;
    if (Array.isArray(next.accounts)) for (const account of next.accounts) if (account && typeof account === 'object') delete account.apiKey;
  }
  const key = currentKey(next);
  const endpointHref = endpoint.href.replace(/\/$/, '') + '/chat/completions';
  return {raw: next, resolved: key ? {key, endpoint: endpointHref, model, timeoutMs: 60000, requestParameters: thinkingParameters} : null};
}

function currentKey(raw) {
  if (typeof raw?.apiKey === 'string' && raw.apiKey) return raw.apiKey;
  return raw?.accounts?.find(account => typeof account?.apiKey === 'string' && account.apiKey)?.apiKey;
}
