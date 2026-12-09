import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { basename } from 'node:path';
import { autoPlayerId } from './config.ts';
import type { ControlAction, ControlResult } from './control.ts';
import type { Reader, ReaderDiagnostics } from './reader.ts';
import type { SessionCandidate, Snapshot, Track } from './state.ts';

/**
 * macOS 的「正在播放」读取。
 *
 * macOS 15.4 起，第三方进程直接调用 MediaRemote 的 C 函数只会拿到空数据；
 * 但 Apple 签名的 /usr/bin/osascript 可以通过 ObjC 桥访问 MediaRemote 的
 * `MRNowPlayingRequest`，所以这里每次读取起一个 osascript，读完即退。
 *
 * 这条路依赖私有框架，未来系统更新可能失效；失效时只降级为「读不到」，
 * 不影响评论、歌词、百科与本地记忆。
 */
export const OSASCRIPT_PATH = '/usr/bin/osascript';
const READ_TIMEOUT_MS = 4000;
const CONTROL_TIMEOUT_MS = 6000;
const READ_INTERVAL_MS = 2000;

const READ_JXA = `ObjC.import('Foundation');
(function () {
  var MR = $.NSBundle.bundleWithPath('/System/Library/PrivateFrameworks/MediaRemote.framework/');
  if (!MR) return JSON.stringify({ error: '找不到 MediaRemote.framework' });
  MR.load;
  var Req = $.NSClassFromString('MRNowPlayingRequest');
  if (!Req) return JSON.stringify({ error: '这个系统上 MediaRemote 没有 MRNowPlayingRequest' });
  var app = '', bundle = '';
  try {
    var pp = Req.localNowPlayingPlayerPath;
    if (pp && !pp.isNil()) {
      var client = pp.client;
      if (client && !client.isNil()) {
        try { app = String(ObjC.unwrap(client.displayName) || ''); } catch (e) {}
        try { bundle = String(ObjC.unwrap(client.bundleIdentifier) || ''); } catch (e) {}
      }
    }
  } catch (e) {}
  var item = null;
  try { item = Req.localNowPlayingItem; } catch (e) { item = null; }
  if (!item || item.isNil()) return JSON.stringify({ app: app, bundle: bundle, empty: true });
  var info = null;
  try { info = item.nowPlayingInfo; } catch (e) { info = null; }
  if (!info || info.isNil()) return JSON.stringify({ app: app, bundle: bundle, empty: true });
  function str(k) {
    try {
      var v = info.valueForKey(k);
      if (!v || v.isNil()) return '';
      return String(ObjC.unwrap(v) || '');
    } catch (e) { return ''; }
  }
  function num(k) {
    try {
      var v = info.valueForKey(k);
      if (!v || v.isNil()) return null;
      var x = Number(v.js);
      return isFinite(x) ? x : null;
    } catch (e) { return null; }
  }
  var out = {
    app: app, bundle: bundle,
    title: str('kMRMediaRemoteNowPlayingInfoTitle'),
    artist: str('kMRMediaRemoteNowPlayingInfoArtist'),
    album: str('kMRMediaRemoteNowPlayingInfoAlbum'),
    rate: num('kMRMediaRemoteNowPlayingInfoPlaybackRate'),
    duration: num('kMRMediaRemoteNowPlayingInfoDuration'),
    elapsed: num('kMRMediaRemoteNowPlayingInfoElapsedTime'),
    ts: null,
    pos: null
  };
  try {
    var d = info.valueForKey('kMRMediaRemoteNowPlayingInfoTimestamp');
    if (d && !d.isNil()) out.ts = d.timeIntervalSince1970 * 1000;
  } catch (e) {}
  try {
    var md = item.metadata;
    if (md && !md.isNil()) {
      var p = md.calculatedPlaybackPosition;
      if (typeof p === 'number' && isFinite(p)) out.pos = p;
    }
  } catch (e) {}
  return JSON.stringify(out);
})();`;

/** MRMediaRemoteCommand：不做 toggle，避免状态错位时反向操作。 */
const CONTROL_VALUES: Record<ControlAction, number> = { resume: 0, pause: 1, next: 4, prev: 5 };

export function darwinControlScript(action: ControlAction): string {
  const value = CONTROL_VALUES[action];
  return `ObjC.import('Foundation');
(function () {
  var MR = $.NSBundle.bundleWithPath('/System/Library/PrivateFrameworks/MediaRemote.framework/');
  if (!MR) return 'error: 找不到 MediaRemote.framework';
  MR.load;
  var C = $.NSClassFromString('MRNowPlayingController');
  if (!C) return 'error: 这个系统上 MediaRemote 没有 MRNowPlayingController';
  var c = null;
  try { c = C.localRouteController; } catch (e) { c = null; }
  if (!c || c.isNil()) return 'error: 拿不到本机播放控制器';
  try { c.sendCommandOptionsCompletion(${value}, $.NSDictionary.alloc.init, null); } catch (e) { return 'error: ' + String(e); }
  return 'ok';
})();`;
}

export interface CommandOutcome {
  stdout: string;
  stderr: string;
  failed: boolean;
  message?: string;
}

export type CommandRunner = (command: string, args: string[], timeoutMs: number) => Promise<CommandOutcome>;

const execFileAsync = (command: string, args: string[], timeoutMs: number): Promise<CommandOutcome> =>
  new Promise(resolve => {
    execFile(command, args, { timeout: timeoutMs, encoding: 'utf8', maxBuffer: 4 << 20 },
      (error, stdout, stderr) => resolve({
        stdout: String(stdout ?? ''), stderr: String(stderr ?? ''),
        failed: error !== null, message: error ? error.message : undefined,
      }));
  });

export interface DarwinRaw {
  app?: string;
  bundle?: string;
  empty?: boolean;
  error?: string;
  title?: string;
  artist?: string;
  album?: string;
  rate?: number | null;
  duration?: number | null;
  elapsed?: number | null;
  ts?: number | null;
  pos?: number | null;
}

export interface DarwinNowPlaying {
  app: string;
  bundle: string;
  title: string;
  artist: string;
  album: string;
  status: 'playing' | 'paused' | 'unknown';
  positionSeconds?: number;
  durationSeconds?: number;
  empty: boolean;
  error?: string;
}

const clean = (value: unknown): string =>
  typeof value === 'string' ? value.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 300) : '';

/** osascript 可能在 JSON 前掺语言环境警告，只取最后一行以 `{` 开头的内容。 */
export function pickJsonLine(stdout: string): string | null {
  const lines = String(stdout ?? '').split(/\r?\n/).map(line => line.trim());
  for (let i = lines.length - 1; i >= 0; --i) if (lines[i].startsWith('{')) return lines[i];
  return null;
}

export function rateToStatus(rate: number | null | undefined): 'playing' | 'paused' | 'unknown' {
  if (typeof rate !== 'number' || !Number.isFinite(rate)) return 'unknown';
  return rate > 0 ? 'playing' : 'paused';
}

/** MediaRemote 的 elapsed 是上报时刻的位置，播放时按速率外推。 */
export function estimatePosition(elapsed: number | null | undefined, reportedAt: number | null | undefined,
  rate: number | null | undefined, now = Date.now()): number | undefined {
  if (typeof elapsed !== 'number' || !Number.isFinite(elapsed)) return undefined;
  if (typeof rate !== 'number' || !(rate > 0) || typeof reportedAt !== 'number' || !Number.isFinite(reportedAt)) return elapsed;
  const drift = (now - reportedAt) / 1000;
  if (!Number.isFinite(drift) || drift < 0 || drift > 3600) return elapsed;
  return elapsed + drift * rate;
}

export function parseDarwinOutput(stdout: string, now = Date.now()): DarwinNowPlaying {
  const line = pickJsonLine(stdout);
  const empty: DarwinNowPlaying = { app: '', bundle: '', title: '', artist: '', album: '', status: 'unknown', empty: true };
  if (!line) return { ...empty, error: '播放器没有返回可读的「正在播放」信息' };
  let raw: DarwinRaw;
  try { raw = JSON.parse(line) as DarwinRaw; } catch { return { ...empty, error: '播放器的回应读不懂' }; }
  if (typeof raw.error === 'string' && raw.error) return { ...empty, error: raw.error };
  const app = clean(raw.app), bundle = clean(raw.bundle);
  const title = clean(raw.title);
  if (raw.empty === true || !title) return { ...empty, app, bundle };
  const duration = typeof raw.duration === 'number' && Number.isFinite(raw.duration) && raw.duration > 0 ? raw.duration : undefined;
  const rate = typeof raw.rate === 'number' && Number.isFinite(raw.rate) ? raw.rate : null;
  const reportedAt = typeof raw.ts === 'number' && Number.isFinite(raw.ts) ? raw.ts : null;
  const rawPos = typeof raw.pos === 'number' && Number.isFinite(raw.pos) ? raw.pos
    : estimatePosition(raw.elapsed, reportedAt, rate, now);
  const position = rawPos === undefined ? undefined : Math.max(0, duration === undefined ? rawPos : Math.min(rawPos, duration));
  return {
    app, bundle, title,
    artist: clean(raw.artist), album: clean(raw.album),
    status: rateToStatus(rate),
    ...(position !== undefined ? { positionSeconds: position } : {}),
    ...(duration !== undefined ? { durationSeconds: duration } : {}),
    empty: false,
  };
}

/** 把 MediaRemote 的应用名 / bundle id 映射到插件里稳定的播放器 id。 */
const DARWIN_PLAYERS: ReadonlyArray<{ id: string; bundle?: RegExp; name: RegExp }> = [
  { id: 'netease', bundle: /163music|netease/i, name: /网易云|netease/i },
  { id: 'qq', bundle: /qqmusic/i, name: /QQ\s*音乐|QQMusic/i },
  { id: 'spotify', bundle: /spotify/i, name: /spotify/i },
  { id: 'apple', bundle: /com\.apple\.Music/i, name: /^音乐$|^Music$/i },
  { id: 'kugou', bundle: /kugou/i, name: /酷狗|kugou/i },
  { id: 'kuwo', bundle: /kuwo/i, name: /酷我|kuwo/i },
  { id: 'qishui', bundle: /sodamusic|qishui|soda\.music/i, name: /汽水|soda\s*music|qishui/i },
  { id: 'youtube', bundle: /youtube[.\s_-]?music|ytmdesktop|th-ch/i, name: /youtube\s*music|ytmdesktop/i },
];

export function darwinPlayerId(app: string, bundle = ''): string {
  for (const rule of DARWIN_PLAYERS) if (rule.bundle && rule.bundle.test(bundle)) return rule.id;
  for (const rule of DARWIN_PLAYERS) if (rule.name.test(app)) return rule.id;
  return app ? autoPlayerId(app) : '';
}

export function darwinTrack(raw: DarwinNowPlaying): Track | null {
  if (raw.empty || !raw.title) return null;
  const player = darwinPlayerId(raw.app, raw.bundle);
  return {
    title: raw.title, artist: raw.artist, album: raw.album,
    app: raw.app || player || '系统正在播放',
    ...(player ? { player } : {}),
    status: raw.status,
    method: 'mediaremote',
    timeline: raw.durationSeconds !== undefined || raw.positionSeconds !== undefined,
    ...(raw.positionSeconds !== undefined ? { positionSeconds: raw.positionSeconds } : {}),
    ...(raw.durationSeconds !== undefined ? { durationSeconds: raw.durationSeconds } : {}),
  };
}

export async function readDarwinNowPlaying(run: CommandRunner = execFileAsync, now = Date.now()): Promise<DarwinNowPlaying> {
  const out = await run(OSASCRIPT_PATH, ['-l', 'JavaScript', '-e', READ_JXA], READ_TIMEOUT_MS);
  if (out.failed && !out.stdout.trim()) return {
    app: '', bundle: '', title: '', artist: '', album: '', status: 'unknown', empty: true,
    error: out.message ? `读取「正在播放」失败：${out.message.slice(0, 200)}` : '读取「正在播放」失败',
  };
  return parseDarwinOutput(out.stdout, now);
}

export async function runDarwinControl(action: ControlAction, run: CommandRunner = execFileAsync): Promise<ControlResult> {
  const out = await run(OSASCRIPT_PATH, ['-l', 'JavaScript', '-e', darwinControlScript(action)], CONTROL_TIMEOUT_MS);
  const line = String(out.stdout ?? '').split(/\r?\n/).map(value => value.trim()).filter(Boolean).pop() ?? '';
  if (line === 'ok') return { ok: true };
  if (line.startsWith('error:')) return { ok: false, error: line.slice(6).trim().slice(0, 200) };
  if (out.failed) return { ok: false, error: (out.message || '播放器没有回应').slice(0, 200) };
  return { ok: false, error: '播放器的回应读不懂' };
}

/** macOS 读取器：与 WindowsReader 同形，只有一条系统「正在播放」会话。 */
export class DarwinReader implements Reader {
  private timer?: ReturnType<typeof setInterval>;
  private busy = false;
  private stopped = true;
  private updatedAt = 0;
  private latest: DarwinNowPlaying | null = null;
  private latestTrack: Track | null = null;
  private error = '';

  constructor(private run: CommandRunner = execFileAsync, private intervalMs = READ_INTERVAL_MS) {}

  start(onSnapshot: (snapshot: Snapshot) => void, _onError?: (message: string) => void): void {
    if (this.timer) return;
    this.stopped = false;
    const poll = () => void this.pollOnce(onSnapshot);
    poll();
    this.timer = setInterval(poll, Math.max(100, this.intervalMs));
  }

  private async pollOnce(onSnapshot: (snapshot: Snapshot) => void): Promise<void> {
    if (this.busy || this.stopped) return;
    this.busy = true;
    try {
      const raw = await readDarwinNowPlaying(this.run);
      if (this.stopped) return;
      this.latest = raw;
      this.error = raw.error ?? '';
      if (raw.error) {
        // 读取失败时保留上一首，避免一次超时被当成切歌/暂停。
        onSnapshot({ track: this.latestTrack, error: raw.error });
        return;
      }
      this.updatedAt = Date.now();
      this.latestTrack = darwinTrack(raw);
      onSnapshot({ track: this.latestTrack });
    } finally {
      this.busy = false;
    }
  }

  diagnostics(): ReaderDiagnostics {
    const sessions: SessionCandidate[] = this.latestTrack ? [{
      app: this.latestTrack.app, player: this.latestTrack.player ?? '', status: this.latestTrack.status,
      title: this.latestTrack.title, artist: this.latestTrack.artist, album: this.latestTrack.album,
      timeline: this.latestTrack.timeline === true,
      ...(this.latestTrack.positionSeconds !== undefined ? { positionSeconds: this.latestTrack.positionSeconds } : {}),
      ...(this.latestTrack.durationSeconds !== undefined ? { durationSeconds: this.latestTrack.durationSeconds } : {}),
    }] : [];
    return {
      running: this.timer !== undefined,
      updatedAt: this.updatedAt || null,
      sessions,
      windows: [],
      videos: [],
      selection: this.latestTrack && this.latestTrack.player ? {
        track: this.latestTrack, reason: 'mediaremote',
        player: this.latestTrack.player, app: this.latestTrack.app, method: 'mediaremote',
      } : null,
      selector: {},
      invalidPlayers: [],
      error: this.error,
    };
  }

  async stop(): Promise<void> {
    this.stopped = true;
    clearInterval(this.timer);
    this.timer = undefined;
    this.latest = null;
    this.latestTrack = null;
    this.error = '';
  }
}

/** 连接检查用：macOS 常见播放器的安装路径与进程名。 */
const DARWIN_APPS: ReadonlyArray<{
  id: string; paths: readonly string[]; processes: readonly string[]; note: string; noteEn: string;
}> = [
  { id: 'netease', paths: ['/Applications/NeteaseMusic.app'], processes: ['NeteaseMusic'],
    note: '通过系统「正在播放」读取曲目、状态与进度。', noteEn: 'Read through the system Now Playing session.' },
  { id: 'qq', paths: ['/Applications/QQMusic.app', '/Applications/QQ音乐.app'], processes: ['QQ'],
    note: '通过系统「正在播放」读取；macOS 版 QQ 音乐通常不需要额外开关。', noteEn: 'Read through the system Now Playing session; the macOS build usually needs no extra toggle.' },
  { id: 'kugou', paths: ['/Applications/KugouMusic.app', '/Applications/酷狗音乐.app'], processes: ['KugouMusic', 'Kugou'],
    note: '通过系统「正在播放」读取，曲库匹配以网易云为准。', noteEn: 'Read through the system Now Playing session; catalogue matching still uses NetEase.' },
  { id: 'kuwo', paths: ['/Applications/KuwoMusic.app', '/Applications/酷我音乐.app'], processes: ['KuwoMusic', 'Kuwo'],
    note: '通过系统「正在播放」读取，曲库匹配以网易云为准。', noteEn: 'Read through the system Now Playing session; catalogue matching still uses NetEase.' },
  { id: 'qishui', paths: ['/Applications/SodaMusic.app', '/Applications/汽水音乐.app'], processes: ['SodaMusic', '汽水音乐', 'Qishui'],
    note: '通过系统「正在播放」读取；曲库匹配以网易云/QQ 为准。', noteEn: 'Read through the system Now Playing session; catalogue matching uses NetEase/QQ.' },
  { id: 'spotify', paths: ['/Applications/Spotify.app'], processes: ['Spotify'],
    note: '通过系统「正在播放」读取；歌词优先查 LRCLIB。', noteEn: 'Read through the system Now Playing session; lyrics prefer LRCLIB.' },
  { id: 'apple', paths: ['/System/Applications/Music.app', '/Applications/Music.app'], processes: ['Music'],
    note: '通过系统「正在播放」读取；歌词优先查 LRCLIB。', noteEn: 'Read through the system Now Playing session; lyrics prefer LRCLIB.' },
  { id: 'youtube', paths: ['/Applications/YouTube Music.app', '/Applications/YouTube Music Desktop App.app', '/Applications/youtube-music-desktop-app.app'],
    processes: ['YouTube Music', 'youtube-music-desktop-app'],
    note: '实验性：桌面客户端主动上报时通过系统「正在播放」读取；网页版不识别。',
    noteEn: 'Experimental: read through system Now Playing when the desktop client reports it; the web player is not identified.' },
];

export interface DarwinAppStatus {
  id: string; name: string; label: string; labelEn: string;
  installed: boolean; running: boolean; path: string; note: string; noteEn: string;
}

export async function darwinAppStatus(run: CommandRunner = execFileAsync): Promise<DarwinAppStatus[]> {
  const out = await run('/bin/ps', ['-Ao', 'comm='], 5000);
  const processes = new Set(String(out.stdout ?? '').split(/\r?\n/)
    .map(line => basename(line.trim())).filter(Boolean));
  const names: Record<string, [string, string]> = {
    netease: ['网易云音乐', 'NetEase Cloud Music'], qq: ['QQ 音乐', 'QQ Music'],
    kugou: ['酷狗音乐', 'Kugou Music'], kuwo: ['酷我音乐', 'Kuwo Music'],
    qishui: ['汽水音乐', 'Qishui Music'],
    spotify: ['Spotify', 'Spotify'], apple: ['Apple Music', 'Apple Music'],
    youtube: ['YouTube Music', 'YouTube Music'],
  };
  return DARWIN_APPS.map(app => {
    const path = app.paths.find(candidate => existsSync(candidate)) ?? '';
    const [label, labelEn] = names[app.id] ?? [app.id, app.id];
    return {
      id: app.id, name: label, label, labelEn,
      installed: Boolean(path), running: app.processes.some(name => processes.has(name)),
      path, note: app.note, noteEn: app.noteEn,
    };
  });
}
