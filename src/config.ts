import type { ConfigGroup, ConfigProperty } from 'cortico/core/types.ts';

/** 外部听歌模型的提示词档位；raw 是实验功能，只发音频、接受散文回答。 */
export type HearingDetail = 'brief' | 'standard' | 'professional' | 'raw';

export const HEARING_DETAILS: ReadonlyArray<{
  id: HearingDetail; label: string; labelEn: string; note: string; noteEn: string;
}> = [
  { id: 'brief', label: '简略', labelEn: 'Brief',
    note: '一句话，最多 40 字；乐器等字段留空。', noteEn: 'One sentence, up to 40 characters; other fields empty.' },
  { id: 'standard', label: '标准', labelEn: 'Standard',
    note: '默认；一句概括加乐器、声部、调性与速度。', noteEn: 'Default; one summary plus instruments, voices, tonic and tempo.' },
  { id: 'professional', label: '专业', labelEn: 'Professional',
    note: '两三句，补充曲风、编曲、录音质感与人声处理。', noteEn: 'Two or three sentences covering style, arrangement, recording and vocals.' },
  { id: 'raw', label: '原样（实验）', labelEn: 'Raw (experimental)',
    note: '只发音频、不发提示词；回答按纯文本截断到 300 字。', noteEn: 'Audio only, no prompt; prose is truncated to 300 characters.' },
];

/** 本机听音标签引擎：CED-small（固定 AudioSet 标签）与 CLAP（零样本自定义标签）。 */
export type LocalHearingEngine = 'off' | 'ced' | 'clap' | 'both';

export const LOCAL_HEARING_ENGINES: ReadonlyArray<{
  id: LocalHearingEngine; label: string; labelEn: string; note: string; noteEn: string;
}> = [
  { id: 'off', label: '关闭', labelEn: 'Off',
    note: '不运行本机标签模型；不影响音频陪听与外部听歌模型。', noteEn: 'No local tagger; audio listening and the external model are unaffected.' },
  { id: 'ced', label: 'CED-small', labelEn: 'CED-small',
    note: '约 23MB，50ms/10 秒；AudioSet 527 类固定标签，稳、快，适合人声/乐器/环境声。', noteEn: 'About 23MB, ~50ms per 10s; fixed 527 AudioSet classes, fast and stable for vocals, instruments and sounds.' },
  { id: 'clap', label: 'CLAP', labelEn: 'CLAP',
    note: '约 156MB，170–360ms/10 秒；开放词表，可自定义曲风/情绪/乐器标签；较重。', noteEn: 'About 156MB, 170–360ms per 10s; open vocabulary with custom genre/mood/instrument prompts; heavier.' },
  { id: 'both', label: '两者都开', labelEn: 'Both',
    note: 'CED-small 的稳定标签加上 CLAP 的语义标签；两者独立下载与删除。', noteEn: 'Stable CED tags plus CLAP semantic tags; models are downloaded and removed separately.' },
];

export interface MusicConfig {
  enabled: boolean;
  commentary: boolean;
  settleSeconds: number;
  cooldownSeconds: number;
  playerPriority: string[];
  windowFallback: boolean;
  /** 通用识别：SMTC 里有会话、但不在官方清单里的播放器也参与陪听。 */
  autoDetect: boolean;
  /** 通用识别的黑名单；换行或逗号分隔，可填应用 ID 或 auto: 后面的名字。 */
  autoBlacklist: string;
  /** 用户从「连接检查」保存的清单外播放器；按保存顺序排在官方播放器之后。 */
  customPlayers: string[];
  commentReference: boolean;
  maxCommentChars: number;
  commentExcerpts: number;
  /** 外部事件字符预算；0＝跟随信息档位。 */
  eventCharBudget: number;
  announceTracks: boolean;
  segmentComments: boolean;
  segmentCount: number;
  segmentEverySeconds: number;
  actionHints: boolean;
  actionCooldownSeconds: number;
  quietHours: boolean;
  quietStart: number;
  quietEnd: number;
  allowPlaybackControl: boolean;
  stateComments: boolean;
  artistContext: boolean;
  songContext: boolean;
  lyricsContext: boolean;
  lyricsTranslation: boolean;
  lyricsLines: number;
  listeningTrackLimit: number;
  listeningArtistLimit: number;
  listeningRankTrackRange: number;
  listeningRankArtistRange: number;
  /** 记忆保存位置；留空＝跟本机 dataDir。 */
  memoryDir: string;
  /** 允许她写自己的口味档案 music-soul.md。 */
  soulEnabled: boolean;
  /** 接力点歌：她递出去的那首快结束时推荐下一首。 */
  relayPick: boolean;
  /** 音频陪听：把最近几秒系统声音随评论事件交给支持音频输入的模型。 */
  audioHearing: boolean;
  /** 每次附带的音频长度（秒）；只在该次事件请求时从回环缓冲切片。 */
  audioClipSeconds: number;
  /** 分段事件是否也附带音频；关闭时只有开场带。 */
  audioSegments: boolean;
  /** 允许用户要求时进行会话式听音；默认关闭。 */
  listenSession: boolean;
  /** 外部听歌模型：把切片发给一个 OpenAI 兼容的音频端点，换回文字分析。 */
  hearingModel: boolean;
  hearingBaseUrl: string;
  hearingModelName: string;
  /** 外部听歌模型的提示词档位；标准档保持原有的结构化 JSON。 */
  hearingDetail: HearingDetail;
  /** 本机听音标签引擎；模型不会自动下载，需在设置页手动下载。 */
  localHearing: LocalHearingEngine;
  /** 本机标签的分数阈值（0.05–0.95）；高于该值才放进事件。 */
  localHearingThreshold: number;
  /** 本机推理空闲自动卸载秒数（0＝不卸载）；只释放内存，不删模型文件。 */
  localHearingIdleSeconds: number;
  /** 开启陪听且开始播放时预热本机模型；不触发下载。 */
  localHearingPreload: boolean;
}
export interface PlayerDef {
  id: string;
  label: string;
  labelEn: string;
  /** 匹配 Windows SMTC 的 SourceAppUserModelId。 */
  session: string;
  /** 窗口标题降级时匹配的进程名。 */
  window: string;
  /** 播放器是否提供播放位置与时长；没有时分段陪听只能按已播放时间估算。 */
  timeline: boolean;
  /** 曲库以国际/英文为主：歌词优先查 LRCLIB 而不是网易云。 */
  international?: boolean;
  note: string;
  noteEn: string;
}
/** 官方支持的音乐软件；顺序即默认读取优先级，也是设置页唯一允许的条目集合。 */
export const PLAYERS: readonly PlayerDef[] = [
  { id: 'netease', label: '网易云音乐', labelEn: 'NetEase Cloud Music', session: 'cloudmusic|netease',
    window: 'cloudmusic|netease', timeline: true,
    note: 'SMTC 提供曲目、状态与播放进度；网易云数据匹配最好。',
    noteEn: 'SMTC exposes track, state and progress; NetEase data matches best.' },
  { id: 'qq', label: 'QQ 音乐', labelEn: 'QQ Music', session: 'qqmusic', window: 'qqmusic', timeline: true,
    note: '较新版本提供完整 SMTC；需在「设置 → 常规设置 → 通知」开启「显示系统媒体传输控件（SMTC）」后重启客户端。',
    noteEn: 'Recent versions expose full SMTC; enable system media controls in Settings → General → Notifications and restart the client.' },
  { id: 'kugou', label: '酷狗音乐', labelEn: 'Kugou Music', session: 'kugou', window: 'kugou', timeline: false,
    note: '提供 SMTC，但通常没有播放进度与时长；分段陪听按已播放时间估算，暂停时计时可能偏差。',
    noteEn: 'Exposes SMTC but usually no position or duration; segments fall back to elapsed wall time and may drift while paused.' },
  { id: 'kuwo', label: '酷我音乐', labelEn: 'Kuwo Music', session: 'kuwo|kwmusic', window: 'kwmusic|kuwo', timeline: false,
    note: '媒体会话不稳定，通常退回窗口标题读取，只能取「歌名 - 歌手」；无法确认暂停与播放进度。',
    noteEn: 'Media sessions are unreliable, so it usually falls back to the window title, which only yields "title - artist" and cannot confirm pause or progress.' },
  { id: 'qishui', label: '汽水音乐', labelEn: 'Qishui Music', session: 'sodamusic|qishui|soda[\\s._-]?music|\\u6c7d\\u6c34', window: 'sodamusic|qishui', timeline: true,
    note: '原生 SMTC 提供曲目、状态与播放进度；曲库偏抖音热歌，评论、百科与歌词通过网易云/QQ 数据补充，未匹配时只做普通陪听。',
    noteEn: 'Native SMTC exposes track, state and progress; its Douyin-focused catalogue is matched through NetEase/QQ data and falls back to plain companionship when unmatched.' },
  { id: 'spotify', label: 'Spotify', labelEn: 'Spotify', session: 'spotify', window: 'spotify', timeline: true, international: true,
    note: '通常提供完整 SMTC；评论与歌词仍按中文曲库匹配，未匹配时只做普通陪听。',
    noteEn: 'Usually exposes full SMTC; comments and lyrics still match Chinese catalogues and fall back to plain companionship when unmatched.' },
  { id: 'apple', label: 'Apple Music', labelEn: 'Apple Music', session: 'applemusic', window: 'applemusic', timeline: true, international: true,
    note: 'Microsoft Store 版播放时提供 SMTC 曲目、状态与播放进度；曲库与网易云匹配较差，匹配不到时只做普通陪听。',
    noteEn: 'The Microsoft Store build exposes track, state and progress over SMTC; its catalogue matches NetEase poorly, so unmatched tracks fall back to plain companionship.' },
  { id: 'youtube', label: 'YouTube Music', labelEn: 'YouTube Music', session: 'youtube[\\s._-]?music', window: 'youtube[\\s._-]?music', timeline: true, international: true,
    note: '支持 YouTube Music 桌面客户端（社区版 / YTMDesktop），通过其 SMTC 会话读取曲目、状态与播放进度；浏览器标签或网页版不单独识别，需要时可在「连接检查」保存浏览器会话。歌词优先查 LRCLIB，评论、百科通过网易云/QQ 搜索补充，未匹配时只做普通陪听。',
    noteEn: 'Supports desktop YouTube Music clients (community builds / YTMDesktop) through their SMTC session; browser tabs and the web player are not identified separately, save the browser session from Connection check if needed. Lyrics prefer LRCLIB; comments and wiki use NetEase/QQ search and fall back to plain companionship when unmatched.' },
];
const PLAYER_IDS = new Set(PLAYERS.map(player => player.id));
/** 官方播放器 + 已保存播放器的有效顺序：去重、保留用户顺序，缺失项补到末尾。 */
export function playerOrder(value: unknown, saved: readonly string[] = []): string[] {
  const custom = saved.filter(id => isAutoPlayer(id));
  const allowed = new Set([...PLAYER_IDS, ...custom]);
  const ids = Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const id of ids) {
    if (allowed.has(id) && !seen.has(id)) { seen.add(id); ordered.push(id); }
  }
  for (const player of PLAYERS) if (!seen.has(player.id)) { seen.add(player.id); ordered.push(player.id); }
  // 新保存的播放器默认追加到末尾，之后由用户排序决定；删除后不再出现在这里。
  for (const id of custom) if (!seen.has(id)) { seen.add(id); ordered.push(id); }
  return ordered;
}
/** 把 SMTC 应用名解析成官方播放器；不认识的应用返回 null。 */
export function matchPlayer(appId: string): PlayerDef | null {
  const value = String(appId ?? '');
  for (const player of PLAYERS) if (new RegExp(player.session, 'i').test(value)) return player;
  return null;
}
/** 通用识别的播放器 id 前缀；后面跟由应用 ID 归一化出的短名。 */
export const AUTO_PREFIX = 'auto:';
/** 应用 ID → 稳定的短名：小写、去掉 .exe、非字母数字压成一个连字符。 */
export function autoSlug(appId: string): string {
  const value = String(appId ?? '').trim().toLowerCase()
    .replace(/\.exe$/, '')
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return value.slice(0, 64) || 'unknown';
}
export function autoPlayerId(appId: string): string {
  return `${AUTO_PREFIX}${autoSlug(appId)}`;
}
export function isAutoPlayer(id: string | undefined): boolean {
  return String(id ?? '').startsWith(AUTO_PREFIX);
}
/** 通用识别的展示名：MSIX 取包名（`!` 前的包族名），Win32 取 exe 名。 */
export function autoLabel(appId: string): string {
  const value = String(appId ?? '').trim();
  if (!value) return '未知播放器';
  const base = value.includes('!') ? value.slice(0, value.indexOf('!')) : value.replace(/\.exe$/i, '');
  const name = base.split('_')[0].replace(/\.exe$/i, '').trim();
  return name || '未知播放器';
}
/** 通用识别黑名单：逗号 / 分号 / 空白分隔；可写应用 ID、短名或 `auto:` 短名。 */
export function parseAutoBlacklist(value: unknown): string[] {
  return [...new Set(String(value ?? '')
    .split(/[\s,;，；]+/)
    .map(item => item.trim().toLowerCase())
    .filter(Boolean))];
}
export function isBlacklistedApp(appId: string, list: readonly string[]): boolean {
  if (!list.length) return false;
  const app = String(appId ?? '').trim().toLowerCase();
  const slug = autoSlug(appId);
  return list.some(item => {
    if (!item) return false;
    if (item === app || item === slug || item === `${AUTO_PREFIX}${slug}`) return true;
    // 关键词按完整片段匹配，避免 teams 误伤 myteamsplayer、wecom 误伤 wecomic。
    return keywordHit(app, item) || keywordHit(slug, item);
  });
}
function keywordHit(text: string, keyword: string): boolean {
  if (keyword.length < 3) return false;
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`).test(text);
}
/** 默认屏蔽的会议/办公软件关键词；用连接检查的一键移出即可恢复。 */
export const DEFAULT_AUTO_BLACKLIST =
  'msteams, microsoftteams, teams, zoom, wemeetapp, wemeet, voov, voovmeeting, tencentmeeting, feishu, lark, dingtalk, webex, ciscocollabhost, wxwork, wecom';
/** 用户保存的清单外播放器：去空、按 auto id 去重、保持保存顺序，最多 20 个。 */
export function parseCustomPlayers(value: unknown): string[] {
  const list = Array.isArray(value) ? value : [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of list) {
    const app = typeof item === 'string' ? item.trim().slice(0, 200) : '';
    if (!app) continue;
    const id = autoPlayerId(app);
    if (seen.has(id)) continue;
    seen.add(id);
    result.push(app);
    if (result.length >= 20) break;
  }
  return result;
}
/** 把保存的应用 ID 折算成选择器使用的 auto:<短名>。 */
export function customPlayerIds(value: unknown): string[] {
  return parseCustomPlayers(value).map(app => autoPlayerId(app));
}
/** 曲库是否为国际/英文为主：歌词优先查 LRCLIB。 */
export function isInternationalPlayer(id: string | undefined): boolean {
  return PLAYERS.some(player => player.id === id && player.international === true);
}
/** 读取脚本的环境变量：只把官方播放器按顺序交给 PowerShell。 */
export function playerEnv(priority: string[]): string {
  return JSON.stringify(playerOrder(priority).filter(id => PLAYER_IDS.has(id)).map(id => {
    const player = PLAYERS.find(item => item.id === id)!;
    return { id: player.id, session: player.session, window: player.window };
  }));
}
export const defaults = (): MusicConfig => ({
  enabled: false, commentary: true, settleSeconds: 8, cooldownSeconds: 120,
  playerPriority: PLAYERS.map(player => player.id), windowFallback: true, autoDetect: false,
  autoBlacklist: DEFAULT_AUTO_BLACKLIST, customPlayers: [],
  commentReference: true, maxCommentChars: 80,
  commentExcerpts: 10, announceTracks: true, segmentComments: false, segmentCount: 2, segmentEverySeconds: 60,
  eventCharBudget: 0,
  actionHints: true, actionCooldownSeconds: 90, quietHours: false, quietStart: 23, quietEnd: 7,
  allowPlaybackControl: false, stateComments: true,
  artistContext: true, songContext: true,
  lyricsContext: true, lyricsTranslation: true, lyricsLines: 12,
  listeningTrackLimit: 100, listeningArtistLimit: 30,
  listeningRankTrackRange: 100, listeningRankArtistRange: 30,
  memoryDir: '', soulEnabled: true, relayPick: true,
  audioHearing: false, audioClipSeconds: 10, audioSegments: false,
  listenSession: false,
  hearingModel: false, hearingBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
  hearingModelName: 'qwen-omni-turbo', hearingDetail: 'standard',
  localHearing: 'off', localHearingThreshold: 0.2, localHearingIdleSeconds: 180,
  localHearingPreload: false,
});
export function listeningLimits(cfg: MusicConfig): { tracks: number; artists: number; rankTracks: number; rankArtists: number } {
  const bounded = (value: number, fallback: number, min: number, max: number) =>
    Number.isFinite(value) ? Math.floor(Math.max(min, Math.min(max, value))) : fallback;
  const tracks = bounded(cfg.listeningTrackLimit, 100, 10, 500);
  const artists = bounded(cfg.listeningArtistLimit, 30, 5, 100);
  return {
    tracks, artists,
    rankTracks: Math.min(tracks, bounded(cfg.listeningRankTrackRange, tracks, 1, 500)),
    rankArtists: Math.min(artists, bounded(cfg.listeningRankArtistRange, artists, 1, 100)),
  };
}
export function commentLimits(cfg: MusicConfig): { maxChars: number; intervalSeconds: number; excerpts: number } {
  const bounded = (value: number, fallback: number, min: number, max: number) =>
    Number.isFinite(value) ? Math.floor(Math.max(min, Math.min(max, value))) : fallback;
  return { maxChars: bounded(cfg.maxCommentChars, 80, 10, 500), intervalSeconds: bounded(cfg.cooldownSeconds, 120, 30, 3600),
    excerpts: bounded(cfg.commentExcerpts, 10, 3, 50) };
}
export function lyricLimits(cfg: MusicConfig): { lines: number } {
  const value = cfg.lyricsLines;
  return { lines: Number.isFinite(value) ? Math.floor(Math.max(3, Math.min(80, value))) : 12 };
}
export function segmentLimits(cfg: MusicConfig): { count: number; everySeconds: number } {
  const bounded = (value: number, fallback: number, min: number, max: number) =>
    Number.isFinite(value) ? Math.floor(Math.max(min, Math.min(max, value))) : fallback;
  return { count: bounded(cfg.segmentCount, 2, 1, 4), everySeconds: bounded(cfg.segmentEverySeconds, 60, 0, 300) };
}
/** 音频切片长度：5–30 秒，默认 10。 */
export function audioLimits(cfg: MusicConfig): { seconds: number } {
  const value = cfg.audioClipSeconds;
  return { seconds: Number.isFinite(value) ? Math.floor(Math.max(5, Math.min(30, value))) : 10 };
}
/** 本机听音配置归一化：引擎、阈值、空闲卸载秒数与预热。下载镜像由下载器自动选择，不在配置里。 */
export function localHearingLimits(cfg: MusicConfig): {
  engine: LocalHearingEngine; threshold: number; idleSeconds: number; preload: boolean;
  engines: Array<'ced' | 'clap'>;
} {
  const engine: LocalHearingEngine = LOCAL_HEARING_ENGINES.some(item => item.id === cfg.localHearing)
    ? cfg.localHearing : 'off';
  const thresholdValue = Number(cfg.localHearingThreshold);
  const threshold = Number.isFinite(thresholdValue) ? Math.round(Math.max(0.05, Math.min(0.95, thresholdValue)) * 100) / 100 : 0.2;
  const idleValue = Number(cfg.localHearingIdleSeconds);
  const idleSeconds = Number.isFinite(idleValue) ? Math.floor(Math.max(0, Math.min(3600, idleValue))) : 180;
  const preload = cfg.localHearingPreload === true;
  const engines: Array<'ced' | 'clap'> = engine === 'both' ? ['ced', 'clap'] : engine === 'off' ? [] : [engine];
  return { engine, threshold, idleSeconds, preload, engines };
}
/** 信息档位：一个下拉同时控制评论条数、歌词行数、歌手/歌曲百科与提示串繁简。 */
export type DetailLevel = 'light' | 'standard' | 'detailed';

export interface DetailPreset {
  id: DetailLevel;
  label: string;
  labelEn: string;
  /** 设置页下拉里的一行说明。 */
  note: string;
  noteEn: string;
  /** 提示串繁简：light 精简、standard 中等、full 与完整版一致。 */
  cue: 'light' | 'standard' | 'full';
  values: {
    commentExcerpts: number;
    lyricsLines: number;
    artistContext: boolean;
    songContext: boolean;
  };
}

/** 档位只在这里定义一份；默认档位（标准）必须与 defaults() 完全一致。 */
export const DETAIL_PRESETS: readonly DetailPreset[] = [
  {
    id: 'light', label: '轻量', labelEn: 'Light',
    note: '评论 3 条 · 歌词 6 行 · 保留歌手资料 · 关闭歌曲百科',
    noteEn: '3 comments · 6 lyric lines · artist profile on · song wiki off',
    cue: 'light',
    values: { commentExcerpts: 3, lyricsLines: 6, artistContext: true, songContext: false },
  },
  {
    id: 'standard', label: '标准', labelEn: 'Standard',
    note: '评论 10 条 · 歌词 12 行 · 歌手资料与双百科都开',
    noteEn: '10 comments · 12 lyric lines · artist profile and both song wikis on',
    cue: 'standard',
    values: { commentExcerpts: 10, lyricsLines: 12, artistContext: true, songContext: true },
  },
  {
    id: 'detailed', label: '详尽', labelEn: 'Detailed',
    note: '评论 15 条 · 歌词 20 行 · 歌手资料与双百科都开',
    noteEn: '15 comments · 20 lyric lines · artist profile and both song wikis on',
    cue: 'full',
    values: { commentExcerpts: 15, lyricsLines: 20, artistContext: true, songContext: true },
  },
];

/** 首次事件字符量的粗估参数；设置页只作估算，不追求精确。 */
export const ESTIMATE_CHARS = {
  cue: { light: 450, standard: 800, detailed: 1400 },
  comment: 60,
  lyric: 24,
  artist: 700,
  song: 800,
  base: 400,
} as const;

/** 外部事件的安全预算（字符）：超出后按优先级裁剪，用户设置不变。 */
export const EVENT_CHAR_BUDGET = { light: 6000, standard: 10000, detailed: 16000 } as const;

/** 从四项配置反推档位；与任何档位都不完全一致时为 custom。 */
export function detailLevelOf(cfg: MusicConfig): DetailLevel | 'custom' {
  const excerpts = commentLimits(cfg).excerpts;
  const lines = lyricLimits(cfg).lines;
  const artist = cfg.artistContext !== false;
  const song = cfg.songContext !== false;
  const match = DETAIL_PRESETS.find(preset => preset.values.commentExcerpts === excerpts
    && preset.values.lyricsLines === lines
    && preset.values.artistContext === artist
    && preset.values.songContext === song);
  return match ? match.id : 'custom';
}

/** 首次切歌事件的粗略字符量：提示串 + 评论 + 歌词 + 百科资料。只用于设置页估算。 */
export function estimateEventChars(cfg: MusicConfig): { cue: number; total: number } {
  const level = detailLevelOf(cfg);
  const cue = ESTIMATE_CHARS.cue[level === 'custom' ? 'standard' : level];
  const total = cue
    + commentLimits(cfg).excerpts * ESTIMATE_CHARS.comment
    + lyricLimits(cfg).lines * ESTIMATE_CHARS.lyric
    + (cfg.artistContext !== false ? ESTIMATE_CHARS.artist : 0)
    + (cfg.songContext !== false ? ESTIMATE_CHARS.song : 0)
    + ESTIMATE_CHARS.base;
  return { cue, total };
}
const owner = 'world:netease-music' as const;

/** 配置按用途拆成多个组，标准配置页会分成短分区；WebUI 的「设置」页再把它们做成可折叠卡片。 */
export const configGroups: ConfigGroup[] = [
  {
    id: 'world:netease-music:commentary', owner, schema: {
      type: 'object', title: '陪听与评论', description: '目前支持网易云音乐、QQ 音乐、酷狗音乐、酷我音乐、汽水音乐、Spotify、Apple Music 与 YouTube Music（桌面客户端）；评论、歌曲百科、歌手资料和歌词通过网易云数据补充，其他平台独家内容可能无法匹配；搜歌会同时查询网易云与 QQ 音乐。',
      properties: {
        'worlds.netease-music.commentary': { type: 'boolean', title: '允许切歌评论', 'x-hot': true },
        'worlds.netease-music.announceTracks': { type: 'boolean', title: '切歌报幕', description: '新歌稳定后先用半句自然报出歌名/歌手，再说感受；信息缺失或不确定时不硬报。', 'x-hot': true },
        'worlds.netease-music.segmentComments': { type: 'boolean', title: '同曲分段陪听', description: '同一首歌按设置的次数追加短评；有 SMTC 位置时按播放比例，没有位置时按间隔估算，仍受评论间隔与安静开关约束。默认关闭。', 'x-hot': true },
        'worlds.netease-music.segmentCount': { type: 'integer', title: '每首分段次数', description: '1–4，默认 2。每首最多追加几次分段短评；次数越多越容易变成刷屏。', minimum: 1, maximum: 4, 'x-hot': true },
        'worlds.netease-music.segmentEverySeconds': { type: 'integer', title: '无播放位置时的分段间隔（秒）', description: '0–300，默认 60。播放器不提供播放位置或时长时，按已播放时间每 N 秒检查一次分段；0 = 只按位置分段。', minimum: 0, maximum: 300, 'x-hot': true },
        'worlds.netease-music.actionHints': { type: 'boolean', title: '动作/表情提示', description: '按歌曲情绪提示桌宠使用形象已有的动作/表情；只使用当前形象支持的词，不会新增动作。', 'x-hot': true },
        'worlds.netease-music.actionCooldownSeconds': { type: 'integer', title: '动作最短间隔（秒）', description: '0–600，默认 90。两次动作建议之间至少间隔这么久；0 = 不限制。只影响副歌动作提示，不影响评论。', minimum: 0, maximum: 600, 'x-hot': true },
        'worlds.netease-music.quietHours': { type: 'boolean', title: '安静时段', description: '开启后，在设定时段内不主动发切歌、分段与播放器状态提示；用户主动对话不受影响。', 'x-hot': true },
        'worlds.netease-music.quietStart': { type: 'integer', title: '安静开始（小时）', description: '0–23。与结束时间一起表示跨零点的时段，例如 23 到 7。', minimum: 0, maximum: 23, 'x-hot': true },
        'worlds.netease-music.quietEnd': { type: 'integer', title: '安静结束（小时）', description: '0–23。结束小时本身不再算安静；开始与结束相同视为不启用。', minimum: 0, maximum: 23, 'x-hot': true },
        'worlds.netease-music.allowPlaybackControl': { type: 'boolean', title: '允许替用户暂停/切歌', description: '开启后，桌宠只在用户明确要求时暂停、继续、上一首或下一首；不会主动控制播放。默认关闭。', 'x-hot': true },
        'worlds.netease-music.stateComments': { type: 'boolean', title: '播放器状态提示', description: '播放器暂停、恢复或结束时，用一句很短的话回应；不会每首歌都发。默认开启。', 'x-hot': true },
        'worlds.netease-music.settleSeconds': { type: 'number', title: '曲目稳定等待（秒）', minimum: 2, maximum: 120, 'x-hot': true },
        'worlds.netease-music.cooldownSeconds': { type: 'integer', title: '主动评论最短间隔（秒）', description: '30–3600 秒。间隔越大评论越少；陪听画像会按用户明确要求的互动频率自动缩放实际间隔。仅在曲目稳定且满足间隔时触发，不是定时重复评论。', minimum: 30, maximum: 3600, 'x-hot': true },
        'worlds.netease-music.maxCommentChars': { type: 'integer', title: '评论最大字数', description: '10–500，默认 80。包含标点、数字与外语字符；只约束音乐主动评论，由桌宠模型遵循，不截断其他聊天。', minimum: 10, maximum: 500, 'x-hot': true },
        'worlds.netease-music.commentExcerpts': { type: 'integer', title: '评论参考条数', description: '3–50，默认 10。会先过滤求赞、打卡等低信息评论，再按信息量、点赞和新鲜度排序；条数越多上下文越长。', minimum: 3, maximum: 50, 'x-hot': true },
        'worlds.netease-music.eventCharBudget': { type: 'integer', title: '事件字符预算', description: '0–32000，默认 0。0＝跟随信息档位（轻量 6000 / 标准 10000 / 详尽 16000 字符）；填大于 0 的数时按该上限裁剪。超出后先少给评论、再截断长文本，并在事件里标记裁剪项，可用工具补读。', minimum: 0, maximum: 32000, 'x-hot': false },
      },
    },
  },
  {
    id: 'world:netease-music:context', owner, schema: {
      type: 'object', title: '联网背景资料', description: '评论区、歌手资料与歌曲背景各自独立；关闭评论区后不会单独请求歌曲背景。',
      properties: {
        'worlds.netease-music.commentReference': { type: 'boolean', title: '参考评论区（联网）', 'x-hot': true },
        'worlds.netease-music.artistContext': { type: 'boolean', title: '联网搜索歌手背景资料', description: '开启后读取歌手简介、代表作品与专辑，并补充百度百科概述和 Discogs 社区档案；与「参考评论区」相互独立。', 'x-hot': true },
        'worlds.netease-music.songContext': { type: 'boolean', title: '联网搜索歌曲背景资料', description: '开启后随评论参考读取百度百科歌曲词条（创作背景、词曲、专辑、发行日期）和歌曲百科（曲风、标签、BPM、获奖、乐评、相似歌曲）；关闭评论区参考时不会单独请求。', 'x-hot': true },
      },
    },
  },
  {
    id: 'world:netease-music:lyrics', owner, schema: {
      type: 'object', title: '歌词', description: '官方 LRC 只作引用；没有官方翻译时不生成译文。',
      properties: {
        'worlds.netease-music.lyricsContext': { type: 'boolean', title: '参考歌词（联网）', description: '开启后按当前曲目获取官方 LRC，切歌时随事件带上歌词摘要（默认前 12 行 + 当前行）；与「参考评论区」相互独立。', 'x-hot': true },
        'worlds.netease-music.lyricsTranslation': { type: 'boolean', title: '歌词附带中文翻译', description: '外文歌有官方翻译时按时间戳逐行合并；没有翻译的曲目不会输出伪造译文。', 'x-hot': true },
        'worlds.netease-music.lyricsLines': { type: 'integer', title: '歌词摘要行数', description: '3–80，默认 12。切歌事件里带多少行歌词；调小可节省上下文，想听全首时可以让桌宠调用 music_lyrics。', minimum: 3, maximum: 80, 'x-hot': true },
      },
    },
  },
  {
    id: 'world:netease-music:listening', owner, schema: {
      type: 'object', title: '听歌排名', description: '收录上限影响本地保存数量，显示范围只影响榜单展示；显示范围超过收录上限时按上限显示。',
      properties: {
        'worlds.netease-music.listeningTrackLimit': { type: 'integer', title: '听歌排名歌曲收录上限', description: '10–500，默认 100。超过上限时保留播放次数与歌手出现次数更高的歌曲；同分时随机替换，新听到的歌先进入候补。', minimum: 10, maximum: 500, 'x-hot': true },
        'worlds.netease-music.listeningArtistLimit': { type: 'integer', title: '听歌排名歌手收录上限', description: '5–100，默认 30。超过上限时保留出现次数更高的歌手；同分时随机替换，新听到的歌手先进入候补。', minimum: 5, maximum: 100, 'x-hot': true },
        'worlds.netease-music.listeningRankTrackRange': { type: 'integer', title: '听歌排名显示歌曲数', description: '1–500，默认 100。只改变榜单显示前多少名，不改变实际收录上限；超过收录上限时按收录上限显示。', minimum: 1, maximum: 500, 'x-hot': true },
        'worlds.netease-music.listeningRankArtistRange': { type: 'integer', title: '听歌排名显示歌手数', description: '1–100，默认 30。只改变榜单显示前多少名，不改变实际收录上限；超过收录上限时按收录上限显示。', minimum: 1, maximum: 100, 'x-hot': true },
      },
    },
  },
  {
    id: 'world:netease-music:memory', owner, schema: {
      type: 'object', title: '记录与位置', description: '记忆可以放在同步盘或移动硬盘里，公司与家里接同一份；换位置不会丢本机旧记录。',
      properties: {
        'worlds.netease-music.memoryDir': { type: 'string', title: '记忆保存位置', description: '留空＝跟着这台机器。填一个 OneDrive、坚果云、NAS 或移动硬盘里的文件夹，公司和家里就是同一份记忆（听过什么、单曲笔记、听感标签、口味档案、想听清单）。当前播放状态与歌词缓存不写这里。换位置后写入走新目录，读取仍会把本机旧目录一起读；目录不可用时会退回本机并在「数据一览」说明原因。' },
        'worlds.netease-music.soulEnabled': { type: 'boolean', title: '允许她写口味档案', description: '开启后，她可以在音乐记忆目录里写自己的 `music-soul.md`（第一人称、整篇读进系统提示词）。只支持追加与删除，不能整篇覆写。', 'x-hot': true },
        'worlds.netease-music.relayPick': { type: 'boolean', title: '接力点歌', description: '她递出去的那首快结束时，提醒一次下一首（最多连 6 首）；同一首只提醒一次。需要她先用 music_pick 记下这一棒。', 'x-hot': true },
      },
    },
  },
  {
    id: 'world:netease-music:reader', owner, schema: {
      type: 'object', title: '媒体读取', description: '官方播放器按优先级读取；开启通用识别（默认关闭）后，其他向系统媒体控件上报会话的播放器也能参与陪听。修改后需重启 World。',
      properties: {
        'worlds.netease-music.playerPriority': { type: 'array', title: '播放器优先级（重启生效）', description: '官方支持的音乐软件与已保存的软件，用拖动或上移/下移调整顺序，靠前的优先读取；默认只显示已安装的官方播放器，可点下方按钮显示未安装项。官方项不能删除，已保存的软件可到「连接检查」取消保存。新保存的软件会先追加到末尾，之后按这里的顺序生效。修改后重启 World。', 'x-hot': false },
        'worlds.netease-music.windowFallback': { type: 'boolean', title: '启用窗口标题降级（重启生效）', description: 'SMTC 不可用时读取官方播放器窗口标题里的「歌名 - 歌手」；无法确认暂停与播放进度，也不会匹配其他软件。', 'x-hot': false },
        'worlds.netease-music.autoDetect': { type: 'boolean', title: '通用识别（重启生效）', description: '默认关闭。开启后，官方清单之外、但向 Windows 系统媒体控件上报会话的播放器也纳入陪听（视频/图片类会话除外）。有官方或已保存的播放器正在播放时不会接管；没有时未知播放器才参与，只有它一个会话时暂停也允许兜底。可在「连接检查」把常用软件保存为支持播放器；关闭时未保存的未知播放器不参与，「连接检查」仍会列出它们的会话。', 'x-hot': false },
        'worlds.netease-music.autoBlacklist': { type: 'string', title: '通用识别黑名单（重启生效）', description: '不想让通用识别接管的软件，填应用 ID 或名称关键词（如 msteams、zoom、wemeetapp），逗号、分号或换行分隔；关键词需是完整片段，避免误伤名称相近的软件。默认已屏蔽常见会议/办公软件，可在「连接检查」一键移出。', 'x-hot': false },
      },
    },
  },
  {
    id: 'world:netease-music:hearing', owner, schema: {
      type: 'object', title: '音频陪听', description: '把最近几秒系统声音交给支持音频输入的模型；也可另配一个外部听歌模型。默认关闭，修改后重启 World 生效。',
      properties: {
        'worlds.netease-music.audioHearing': { type: 'boolean', title: '音频陪听（重启生效）', description: '默认关闭。开启后，主动评论会附带最近几秒的系统声音（WASAPI 回环），只有当前端点支持音频输入（如开了多模态的 Gemini）时才采集；音频只随本次请求发给你配置的模型服务，临时文件用完即删。不支持音频的端点只按文字评论。', 'x-hot': false },
        'worlds.netease-music.audioClipSeconds': { type: 'integer', title: '音频切片长度（秒）', description: '5–30，默认 10。只保留最近这么久的系统声音；越长越贵，也越容易把系统提示音带进去。', minimum: 5, maximum: 30, 'x-hot': false },
        'worlds.netease-music.audioSegments': { type: 'boolean', title: '分段也附带音频', description: '默认关闭。关闭时只有开场评论带音频，分段只按文字与歌词；开启后每个分段事件也会附一段最近的系统声音。', 'x-hot': false },
        'worlds.netease-music.listenSession': { type: 'boolean', title: '允许会话式听音', description: '默认关闭。开启后，用户明确要求时可以按间隔连续截取系统声音陪你听/评论；只对当前歌曲或视频生效，换歌或换视频自动停止。关闭时桌宠会说明未开启。', 'x-hot': false },
        'worlds.netease-music.hearingModel': { type: 'boolean', title: '外部听歌模型（重启生效）', description: '默认关闭。开启后把同一段音频切片发给下面配置的 OpenAI 兼容音频端点，换回简短的文字分析（调性/乐器/人声片段）放进评论事件；需要另填密钥。与「音频陪听」相互独立，可只开一个。', 'x-hot': false },
        'worlds.netease-music.hearingBaseUrl': { type: 'string', title: '外部听歌模型地址', description: 'OpenAI 兼容地址，默认阿里云百炼 compatible-mode；会请求 /chat/completions。', 'x-hot': false },
        'worlds.netease-music.hearingModelName': { type: 'string', title: '外部听歌模型名称', description: '默认 qwen-omni-turbo；也可填其他支持音频输入的模型。', 'x-hot': false },
        'worlds.netease-music.hearingDetail': { type: 'string', title: '提示词档位', enum: HEARING_DETAILS.map(item => item.id), description: '简略＝一句话；标准＝默认的结构化字段；专业＝补充曲风、编曲与录音质感；原样（实验）＝只发音频、不发提示词，回答按纯文本截断。', 'x-hot': false },
        'worlds.netease-music.localHearing': { type: 'string', title: '本机听音标签', enum: LOCAL_HEARING_ENGINES.map(item => item.id), description: '默认关闭。离线在本机给音频打标签，结果放进事件 hearing.local；只改选择不会下载模型，需要在下方对应模型行点「下载」。', 'x-hot': false },
        'worlds.netease-music.localHearingThreshold': { type: 'number', title: '本机标签分数阈值', minimum: 0.05, maximum: 0.95, description: '0.05–0.95，默认 0.2；低于该分数的标签不写入事件。CLAP 标签多时分数会被摊薄，可适当调低。', 'x-hot': false },
        'worlds.netease-music.localHearingIdleSeconds': { type: 'integer', title: '空闲自动卸载（秒）', minimum: 0, maximum: 3600, description: '默认 180；本机模型闲置超过这个秒数后退出释放内存，只释放内存、不删除模型文件；0 表示不自动卸载。', 'x-hot': false },
        'worlds.netease-music.localHearingPreload': { type: 'boolean', title: '开始播放时预热', description: '默认关闭（有音频要分析时才加载）。开启后，本机听音已配置且模型已下载时，检测到音乐开始播放就在后台加载模型；不会触发下载。', 'x-hot': false },
      },
    },
  },
];

const CONFIG_PREFIX = 'worlds.netease-music.';
const SETTINGS_FIELDS = new Map<string, ConfigProperty>();
for (const group of configGroups)
  for (const [path, prop] of Object.entries(group.schema.properties))
    SETTINGS_FIELDS.set(path.slice(CONFIG_PREFIX.length), prop);

/** 设置页不再经过宿主配置页；保存前按同一份分组声明校验类型、范围与正则。 */
export function normalizeConfigPatch(values: Record<string, unknown>, options: { saved?: readonly string[] } = {}): Partial<MusicConfig> {
  const patch: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(values)) {
    const prop = SETTINGS_FIELDS.get(key);
    if (!prop) continue;
    if (prop.type === 'boolean') { patch[key] = raw === true; continue; }
    if (prop.type === 'string') {
      const rawValue = String(raw ?? '');
      const value = key === 'memoryDir' ? rawValue.trim().slice(0, 300)
        : key === 'autoBlacklist' ? rawValue.trim().slice(0, 500) : rawValue;
      if (prop.enum && !prop.enum.includes(value)) throw new Error(`「${prop.title}」不是有效选项`);
      patch[key] = value;
      continue;
    }
    if (prop.type === 'array') {
      if (!Array.isArray(raw)) throw new Error(`「${prop.title}」不是有效列表`);
      patch[key] = playerOrder(raw, options.saved);
      continue;
    }
    if (prop.type === 'integer' || prop.type === 'number') {
      let value = Number(raw);
      if (!Number.isFinite(value)) throw new Error(`「${prop.title}」不是有效数字`);
      if (prop.type === 'integer') value = Math.floor(value);
      if (prop.minimum != null && value < prop.minimum) throw new Error(`「${prop.title}」不能小于 ${prop.minimum}`);
      if (prop.maximum != null && value > prop.maximum) throw new Error(`「${prop.title}」不能大于 ${prop.maximum}`);
      patch[key] = value;
    }
  }
  return patch as Partial<MusicConfig>;
}
