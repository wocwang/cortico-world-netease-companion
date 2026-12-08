/**
 * 外部听歌模型：把事件附带的音频切片发给一个 OpenAI 兼容的音频对话端点，
 * 换回一段文字分析。和主模型的原声输入相互独立，可以只开其中一个。
 */

import type { HearingDetail } from './config.ts';

export interface CloudHearingConfig {
  base: string;
  model: string;
  key: string;
  /** 提示词档位；默认标准，raw 表示只发音频、不发提示词。 */
  style?: HearingDetail;
}

export interface HearingAnswer {
  summary: string;
  instruments: string[];
  voices: string[];
  speech: string;
  tonic: string;
  tempo: string;
  model: string;
}

export type HearingResult = { ok: true; answer: HearingAnswer } | { ok: false; error: string };

const BASE_RULES = [
  '你是一台听音分析器。你会收到一段十几秒的音乐切片（系统正在播放的声音）。',
  '只描述这段音频里确实听得到的东西。不要推测整首歌的曲式，不要编造歌词，不要评价好不好听。',
  '拿不准就写「不明确」，不要为了凑满字段而猜；speech 只有确实听清人声在唱/说的字才写。',
].join('');

const SYSTEM: Record<Exclude<HearingDetail, 'raw'>, string> = {
  brief: `${BASE_RULES}只写一句概括，最多 40 个汉字；不要展开乐器或声部。`,
  standard: BASE_RULES,
  professional: `${BASE_RULES}可以补充曲风、编曲层次、录音质感与人声处理，但每个判断都要有声音依据；仍只输出约定的 JSON。`,
};

function ask(seconds: number, style: Exclude<HearingDetail, 'raw'>): string {
  const head = `这是约 ${Math.round(seconds)} 秒的切片。只输出 JSON，不要解释、不要代码块：`;
  if (style === 'brief')
    return [head, '{"summary":"一句中文，最多 40 字","instruments":[],"voices":[],"speech":"","tonic":"不明确","tempo":"不明确"}'].join('\n');
  if (style === 'professional')
    return [
      head,
      '{"summary":"两到三句中文：曲风、编曲层次、录音质感、人声处理与最突出的听感","instruments":["具体乐器，最多 5 个"],',
      ' "voices":["听得到的声部，从 人声/鼓/贝斯/吉他/钢琴/弦乐/合成器 里选"],',
      ' "speech":"听清的人声原话，听不清写空字符串","tonic":"调性，拿不准写 不明确",',
      ' "tempo":"慢/中/快/不明确"}',
    ].join('\n');
  return [
    head,
    '{"summary":"一句中文，说这段最突出的是什么","instruments":["具体乐器，最多 3 个"],',
    ' "voices":["听得到的声部，从 人声/鼓/贝斯/吉他/钢琴/弦乐/合成器 里选"],',
    ' "speech":"听清的人声原话，听不清写空字符串","tonic":"调性，拿不准写 不明确",',
    ' "tempo":"慢/中/快/不明确"}',
  ].join('\n');
}

/** 云端请求体；单独导出便于测试固定形状。 */
export function buildHearingRequest(o: {
  base: string; model: string; wavBase64: string; seconds: number; style?: HearingDetail;
}): { url: string; body: Record<string, unknown> } {
  const base = (o.base || '').trim().replace(/\/+$/, '');
  const url = /\/chat\/completions$/.test(base) ? base : `${base}/chat/completions`;
  const style = o.style ?? 'standard';
  const audio = { type: 'input_audio', input_audio: { data: `data:audio/wav;base64,${o.wavBase64}`, format: 'wav' } };
  // Qwen3 Omni 的 flash/plus 默认开深度思考，十几秒音频可能几十秒才回；
  // 听音只要短 JSON，显式关掉。其他模型不带这个字段。
  const noThinking = /^qwen3(?:\.\d+)?-omni-(?:flash|plus)/i.test(o.model);
  // 原样档只发音频，不写 system/user 文本；模型自由描述，解析时允许散文。
  const messages = style === 'raw'
    ? [{ role: 'user', content: [audio] }]
    : [
      { role: 'system', content: [{ type: 'text', text: SYSTEM[style] }] },
      { role: 'user', content: [audio, { type: 'text', text: ask(o.seconds, style) }] },
    ];
  return {
    url,
    body: {
      model: o.model,
      // 带音频输入的对话模型普遍只支持流式（DashScope omni 直接要求 stream=true）。
      stream: true,
      stream_options: { include_usage: true },
      modalities: ['text'],
      temperature: 0.2,
      ...(noThinking ? { enable_thinking: false } : {}),
      messages,
    },
  };
}

/** 生成一段几秒的测试音（440 Hz + 660 Hz），用来验证端点真的能收音频并回答。 */
export function probeToneWav(seconds = 1.5): { bytes: Uint8Array; seconds: number } {
  const rate = 16_000;
  const samples = Math.max(1, Math.round(seconds * rate));
  const bytes = new Uint8Array(44 + samples * 2);
  const view = new DataView(bytes.buffer);
  const ascii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
  };
  ascii(0, 'RIFF');
  view.setUint32(4, bytes.length - 8, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // 单声道
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, 'data');
  view.setUint32(40, samples * 2, true);
  for (let i = 0; i < samples; i += 1) {
    const t = i / rate;
    const fade = Math.min(1, i / (rate * 0.05), (samples - i) / (rate * 0.05));
    const value = (Math.sin(2 * Math.PI * 440 * t) * 0.6 + Math.sin(2 * Math.PI * 660 * t) * 0.4) * 0.25 * fade;
    view.setInt16(44 + i * 2, Math.round(value * 32767), true);
  }
  return { bytes, seconds: samples / rate };
}

export type HearingModelList = { ok: true; models: string[] } | { ok: false; error: string };

const MODELS_TIMEOUT_MS = 10_000;

/** 读 OpenAI 兼容端点的模型列表，供设置页的「拉取模型」使用。 */
export async function listHearingModels(cfg: { base: string; key: string }): Promise<HearingModelList> {
  const base = (cfg.base || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(base)) return { ok: false, error: '外部听歌模型地址不是有效网址' };
  const key = (cfg.key || '').trim();
  if (!key) return { ok: false, error: '未配置外部听歌模型密钥' };
  const url = /\/models$/.test(base) ? base : `${base}/models`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MODELS_TIMEOUT_MS);
  try {
    const res = await fetch(url, { headers: { authorization: `Bearer ${key}` }, signal: controller.signal });
    if (!res.ok) {
      let detail = '';
      try { detail = (await res.text()).slice(0, 120); } catch { /* 没有正文 */ }
      return { ok: false, error: httpError(res.status, detail) };
    }
    let data: unknown;
    try {
      data = await res.json();
    } catch {
      return { ok: false, error: '端点返回的不是 JSON，可能不是 OpenAI 兼容地址' };
    }
    const raw = Array.isArray(data) ? data
      : (data && typeof data === 'object' && Array.isArray((data as { data?: unknown }).data)
        ? (data as { data: unknown[] }).data : []);
    const models = [...new Set(raw
      .map(item => (typeof item === 'string' ? item
        : (item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string'
          ? (item as { id: string }).id : '')))
      .map(id => id.trim())
      .filter(Boolean))];
    if (!models.length) return { ok: false, error: '端点返回了空的模型列表' };
    return { ok: true, models };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, error: /abort/i.test(message) ? '获取模型列表超时' : message.slice(0, 120) };
  } finally {
    clearTimeout(timer);
  }
}

function httpError(status: number, detail: string): string {
  const hint = status === 401 || status === 403 ? '密钥无效或没有权限'
    : status === 404 ? '地址不存在，检查是否少了 /v1' : '';
  return `HTTP ${status}${hint ? `（${hint}）` : ''}${detail ? `：${detail}` : ''}`;
}

/** 把流式增量拼成整段文本；兼容直接返回普通 JSON 的网关。 */
function collectText(raw: string): string {
  let text = '';
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) continue;
    const data = trimmed.slice(5).trim();
    if (!data || data === '[DONE]') continue;
    try {
      const parsed = JSON.parse(data) as { choices?: Array<{ delta?: { content?: unknown } }> };
      const content = parsed.choices?.[0]?.delta?.content;
      text += textOf(content);
    } catch {
      // 心跳、注释或半行，跳过。
    }
  }
  return text;
}

function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content))
    return content.map(item => (item && typeof item === 'object' && typeof (item as { text?: unknown }).text === 'string'
      ? (item as { text: string }).text : '')).join('');
  return '';
}

function strings(value: unknown, limit: number): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string')
    .map(item => item.trim().slice(0, 40)).filter(Boolean).slice(0, limit);
}

/** 从模型回答里提取 JSON；允许包在代码块或解释文字里。原样档允许纯文本兜底。 */
export function parseHearingAnswer(raw: string, model: string, style: HearingDetail = 'standard'): HearingAnswer | null {
  const summaryLimit = style === 'brief' ? 60 : style === 'standard' ? 160 : 300;
  const instrumentLimit = style === 'brief' ? 0 : style === 'professional' ? 5 : 3;
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      const data = JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>;
      const summary = typeof data.summary === 'string' ? data.summary.trim().slice(0, summaryLimit) : '';
      if (summary) {
        return {
          summary,
          instruments: strings(data.instruments, instrumentLimit),
          voices: strings(data.voices, 7),
          speech: typeof data.speech === 'string' ? data.speech.trim().slice(0, 120) : '',
          tonic: typeof data.tonic === 'string' ? data.tonic.trim().slice(0, 20) : '',
          tempo: typeof data.tempo === 'string' ? data.tempo.trim().slice(0, 8) : '',
          model,
        };
      }
    } catch {
      // 原样档继续尝试按纯文本处理；其余档位视为无效。
    }
  }
  if (style !== 'raw') return null;
  const prose = raw.replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!prose) return null;
  return { summary: prose, instruments: [], voices: [], speech: '', tonic: '', tempo: '', model };
}

const TIMEOUT_MS = 60_000;

export async function analyzeClip(bytes: Uint8Array, seconds: number, cfg: CloudHearingConfig,
  signal?: AbortSignal): Promise<HearingResult> {
  const key = cfg.key.trim();
  if (!key) return { ok: false, error: '未配置外部听歌模型密钥' };
  if (!/^https?:\/\//i.test(cfg.base.trim())) return { ok: false, error: '外部听歌模型地址不是有效网址' };
  if (!cfg.model.trim()) return { ok: false, error: '未填写外部听歌模型名称' };
  if (signal?.aborted) return { ok: false, error: '已取消' };
  const { url, body } = buildHearingRequest({ base: cfg.base, model: cfg.model, seconds, style: cfg.style,
    wavBase64: Buffer.from(bytes).toString('base64') });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) {
      let detail = '';
      try { detail = (await res.text()).slice(0, 120); } catch { /* 没有正文 */ }
      return { ok: false, error: httpError(res.status, detail) };
    }
    let raw = '';
    if (res.body) {
      const decoder = new TextDecoder();
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>)
        raw += decoder.decode(chunk, { stream: true });
      raw += decoder.decode();
    } else {
      raw = await res.text();
    }
    const text = collectText(raw) || (() => {
      try {
        const parsed = JSON.parse(raw) as { choices?: Array<{ message?: { content?: unknown } }> };
        return textOf(parsed.choices?.[0]?.message?.content);
      } catch { return ''; }
    })();
    if (!text.trim()) return { ok: false, error: '模型返回了空内容' };
    const answer = parseHearingAnswer(text, cfg.model.trim(), cfg.style);
    if (!answer) return { ok: false, error: '模型回答不是约定的 JSON' };
    return { ok: true, answer };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, error: /abort/i.test(message) ? '外部听歌模型超时' : message.slice(0, 120) };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}
