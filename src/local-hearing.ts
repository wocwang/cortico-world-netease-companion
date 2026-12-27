/**
 * 本机听音模型管理：权重只由用户在设置页手动下载/删除，运行在独立 worker 里，
 * 首次需要音频时才启动，空闲到点自行退出释放内存。
 * CED 与 CLAP 各用一个 worker：两者依赖不同的 ONNX Runtime，同进程加载在 Windows 上会冲突。
 */

import { fork, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, statSync, createWriteStream } from 'node:fs';
import { rename, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { localHearingLimits, type MusicConfig } from './config.ts';
import { clapPrompts, mergeLocalTags, type LocalTagOutcome } from './local-tags.ts';

export type LocalEngineId = 'ced' | 'clap';

export interface ModelFile {
  /** 相对模型根目录的路径。 */
  path: string;
  /** 上游仓库，例如 Xenova/clap-htsat-unfused。 */
  repo: string;
  /** 仓库内相对路径。 */
  file: string;
  size: number;
}

const CED_REPO = 'k2-fsa/sherpa-onnx-ced-small-audio-tagging-2024-04-19';
const CLAP_REPO = 'Xenova/clap-htsat-unfused';

const CED_FILES: readonly ModelFile[] = [
  { path: 'ced-small/model.int8.onnx', repo: CED_REPO, file: 'model.int8.onnx', size: 22626947 },
  { path: 'ced-small/class_labels_indices.csv', repo: CED_REPO, file: 'class_labels_indices.csv', size: 14675 },
];

// 与 transformers.js 的 cacheDir 布局保持一致：<cacheDir>/<modelId>/<文件>。
const CLAP_FILES: readonly ModelFile[] = [
  { path: `clap/${CLAP_REPO}/config.json`, repo: CLAP_REPO, file: 'config.json', size: 699 },
  { path: `clap/${CLAP_REPO}/preprocessor_config.json`, repo: CLAP_REPO, file: 'preprocessor_config.json', size: 541 },
  { path: `clap/${CLAP_REPO}/tokenizer.json`, repo: CLAP_REPO, file: 'tokenizer.json', size: 2108774 },
  { path: `clap/${CLAP_REPO}/tokenizer_config.json`, repo: CLAP_REPO, file: 'tokenizer_config.json', size: 1392 },
  { path: `clap/${CLAP_REPO}/onnx/model_quantized.onnx`, repo: CLAP_REPO, file: 'onnx/model_quantized.onnx', size: 161024085 },
];

export function modelFiles(engine: LocalEngineId): readonly ModelFile[] {
  return engine === 'ced' ? CED_FILES : CLAP_FILES;
}

export function modelTotalBytes(engine: LocalEngineId): number {
  return modelFiles(engine).reduce((sum, file) => sum + file.size, 0);
}

/**
 * 拼出单个模型文件的下载地址。
 * 镜像默认是 Hugging Face 兼容根地址（<镜像>/<repo>/resolve/main/<file>）；
 * 也可以填自建镜像模板，支持 {repo}、{file}、{revision} 占位符。
 */
export function modelFileUrl(file: ModelFile, mirror: string): string {
  const base = String(mirror ?? '').trim().replace(/\/+$/, '') || 'https://huggingface.co';
  if (base.includes('{repo}') || base.includes('{file}')) {
    return base
      .replaceAll('{repo}', file.repo)
      .replaceAll('{file}', file.file)
      .replaceAll('{revision}', 'main');
  }
  return `${base}/${file.repo}/resolve/main/${file.file}`;
}

const RETRY_STATUS = new Set([429, 500, 502, 503, 504]);
const DOWNLOAD_HEADERS = {
  'user-agent': 'Coopanion-ListeningCompanion/1.27 (+https://github.com/wocwang/cortico-world-netease-companion)',
};

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(new Error('已取消')); return; }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => { clearTimeout(timer); reject(new Error('已取消')); };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function mirrorHost(mirror: string): string {
  try { return new URL(mirror.replace('{repo}', 'x').replace('{file}', 'x')).host; } catch { return mirror; }
}

function friendlyHttpError(status: number, attempt: number): string {
  if (status === 429) return `HTTP 429（限流，已尝试 ${attempt} 次）`;
  if (status === 404) return 'HTTP 404（镜像上没有这个文件）';
  if (status === 401 || status === 403) return `HTTP ${status}（镜像拒绝访问）`;
  if (status >= 500) return `HTTP ${status}（镜像暂时不可用）`;
  return `HTTP ${status}`;
}

/** 依次尝试的下载镜像：默认国内镜像；失败/限流时自动切换到官方地址。 */
export const LOCAL_MODEL_MIRRORS: readonly string[] = [
  'https://hf-mirror.com',
  'https://huggingface.co',
];
const ATTEMPTS_PER_MIRROR = 2;
const HEADER_TIMEOUT_MS = 20_000;

/** 只给等待响应头加超时；响应开始后继续用外层 signal，避免大文件被整体超时打断。 */
async function fetchWithHeaderTimeout(url: string, signal: AbortSignal, timeoutMs: number): Promise<Response> {
  const headerAbort = new AbortController();
  const timer = setTimeout(() => headerAbort.abort(), timeoutMs);
  const combined = AbortSignal.any([signal, headerAbort.signal]);
  try {
    return await fetch(url, { redirect: 'follow', signal: combined, headers: DOWNLOAD_HEADERS });
  } finally {
    clearTimeout(timer);
  }
}

export interface LocalModelState {
  installed: boolean;
  downloading: boolean;
  bytes: number;
  totalBytes: number;
  dir: string;
  error: string;
}

export interface LocalModelStatus {
  root: string;
  worker: boolean;
  engines: Record<LocalEngineId, LocalModelState>;
}

interface PendingItem {
  resolve: (value: any) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

interface EngineChannel {
  proc: ChildProcess;
  seq: number;
  pending: Map<number, PendingItem>;
}

const WORKER_SCRIPT = fileURLToPath(new URL('./local-hearing-worker.mjs', import.meta.url));
const TAG_TIMEOUT_MS = 180_000;
const WARM_TIMEOUT_MS = 60_000;

export class LocalHearingManager {
  private readonly root: string;
  private channels = new Map<LocalEngineId, EngineChannel>();
  private jobs = new Map<LocalEngineId, { controller: AbortController }>();
  private errors = new Map<LocalEngineId, string>();

  constructor(private dataDir: string, private readonly getCfg: () => MusicConfig) {
    const base = dataDir || join(tmpdir(), 'coopanion-netease-local');
    this.root = join(base, 'local-models');
  }

  /** 模型根目录（测试与状态展示用）。 */
  modelRoot(): string { return this.root; }

  private engineDir(engine: LocalEngineId): string {
    return engine === 'ced' ? join(this.root, 'ced-small') : join(this.root, 'clap');
  }

  /** 按完整性与文件大小判断模型是否已就绪；文件缺失或被删即视为未下载。 */
  installed(engine: LocalEngineId): boolean {
    for (const file of modelFiles(engine)) {
      const target = join(this.root, file.path);
      try {
        const info = statSync(target);
        if (!info.isFile() || info.size < file.size) return false;
      } catch {
        return false;
      }
    }
    return true;
  }

  engineState(engine: LocalEngineId): LocalModelState {
    let bytes = 0;
    for (const file of modelFiles(engine)) {
      try {
        const info = statSync(join(this.root, file.path));
        if (info.isFile()) { bytes += Math.min(info.size, file.size); continue; }
      } catch { /* 文件不存在时看临时文件进度 */ }
      try {
        const part = statSync(join(this.root, `${file.path}.part`));
        if (part.isFile()) bytes += Math.min(part.size, file.size);
      } catch { /* 还没有开始这个文件 */ }
    }
    return {
      installed: this.installed(engine),
      downloading: this.jobs.has(engine),
      bytes,
      totalBytes: modelTotalBytes(engine),
      dir: this.engineDir(engine),
      error: this.errors.get(engine) || '',
    };
  }

  status(): LocalModelStatus {
    return {
      root: this.root,
      worker: this.channels.size > 0,
      engines: { ced: this.engineState('ced'), clap: this.engineState('clap') },
    };
  }

  /** 当前配置里选中、且已下载就绪的引擎。 */
  availableEngines(): LocalEngineId[] {
    const { engines } = localHearingLimits(this.getCfg());
    return engines.filter(engine => this.installed(engine));
  }

  /** 配置里选中、但还没下载的引擎。 */
  missingEngines(): LocalEngineId[] {
    const { engines } = localHearingLimits(this.getCfg());
    return engines.filter(engine => !this.installed(engine));
  }

  /**
   * 手动下载一个引擎的权重；只有设置页「下载」按钮会调用，底座不会自动触发。
   * 按 LOCAL_MODEL_MIRRORS 顺序尝试镜像，某个镜像限流/不通/断流时自动换下一个；
   * 下载失败写入 error 并返回状态，不抛出。
   */
  async download(engine: LocalEngineId): Promise<LocalModelState> {
    if (this.installed(engine)) { this.errors.delete(engine); return this.engineState(engine); }
    if (this.jobs.has(engine)) return this.engineState(engine);
    const controller = new AbortController();
    this.jobs.set(engine, { controller });
    this.errors.delete(engine);
    try {
      for (const file of modelFiles(engine)) {
        const target = join(this.root, file.path);
        mkdirSync(dirname(target), { recursive: true });
        const existing = existsSync(target) ? statSync(target) : null;
        if (existing && existing.isFile() && existing.size === file.size) continue;
        const temp = `${target}.part`;
        const failures: string[] = [];
        let done = false;
        for (const mirror of LOCAL_MODEL_MIRRORS) {
          if (done || controller.signal.aborted) break;
          const url = modelFileUrl(file, mirror);
          const host = mirrorHost(mirror);
          for (let attempt = 1; attempt <= ATTEMPTS_PER_MIRROR; attempt++) {
            if (controller.signal.aborted) throw new Error('已取消');
            rmSync(temp, { force: true });
            try {
              const response = await fetchWithHeaderTimeout(url, controller.signal, HEADER_TIMEOUT_MS);
              if (RETRY_STATUS.has(response.status)) {
                const retryAfter = Number(response.headers.get('retry-after'));
                await response.body?.cancel().catch(() => {});
                failures.push(`${host} ${friendlyHttpError(response.status, attempt)}`);
                if (attempt < ATTEMPTS_PER_MIRROR) {
                  await sleep(Number.isFinite(retryAfter) && retryAfter > 0
                    ? Math.min(60, retryAfter) * 1000
                    : 1200 * attempt, controller.signal);
                  continue;
                }
                break;
              }
              if (!response.ok || !response.body) {
                failures.push(`${host} ${friendlyHttpError(response.status, attempt)}`);
                break;
              }
              await pipeline(Readable.fromWeb(response.body as any), createWriteStream(temp), { signal: controller.signal });
              const written = await stat(temp);
              if (written.size !== file.size) throw new Error(`文件大小不符（${written.size}/${file.size}）`);
              await rename(temp, target);
              done = true;
              break;
            } catch (error) {
              const message = error instanceof Error ? error.message : String(error);
              if (controller.signal.aborted) throw new Error('已取消');
              const friendly = /abort/i.test(message) ? '连接超时' : message;
              failures.push(`${host} ${friendly}`);
              if (/HTTP 40[0-3]/.test(friendly)) break;
              if (attempt < ATTEMPTS_PER_MIRROR) {
                await sleep(1200 * attempt, controller.signal);
                continue;
              }
              break;
            }
          }
        }
        if (!done) {
          const detail = [...new Set(failures)].join('；').slice(0, 220);
          throw new Error(`下载失败（已自动尝试多个镜像）：${detail || '未知错误'}`);
        }
      }
      this.errors.delete(engine);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.errors.set(engine, /abort/i.test(message) ? '已取消' : message.slice(0, 240));
    } finally {
      // 清理未完成的临时文件
      for (const file of modelFiles(engine)) rmSync(join(this.root, `${file.path}.part`), { force: true });
      this.jobs.delete(engine);
    }
    return this.engineState(engine);
  }

  /** 删除某个引擎的模型文件（先停掉对应 worker 释放占用）；另一个引擎不受影响。 */
  deleteModel(engine: LocalEngineId): LocalModelState {
    const job = this.jobs.get(engine);
    if (job) job.controller.abort();
    this.resetChannel(engine);
    rmSync(this.engineDir(engine), { recursive: true, force: true });
    this.errors.delete(engine);
    return this.engineState(engine);
  }

  /** 有音频要分析时才启动对应引擎的独立进程；不会触发模型下载。 */
  private ensureChannel(engine: LocalEngineId): EngineChannel {
    const existing = this.channels.get(engine);
    if (existing && existing.proc.exitCode === null && !existing.proc.killed) return existing;
    const proc = fork(WORKER_SCRIPT, [], {
      serialization: 'advanced',
      silent: true,
      windowsHide: true,
      execArgv: [],
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: '1',
        MUSIC_LOCAL_MODEL_ROOT: this.root,
        MUSIC_LOCAL_ENGINE: engine,
      },
    });
    // 子进程的 stdout/stderr 用于日志，持续读掉避免管道堵塞。
    proc.stdout?.resume();
    proc.stderr?.resume();
    const channel: EngineChannel = { proc, seq: 0, pending: new Map() };
    const fail = (error: Error) => {
      if (this.channels.get(engine) === channel) this.channels.delete(engine);
      for (const [id, item] of channel.pending) {
        clearTimeout(item.timer);
        channel.pending.delete(id);
        item.reject(error);
      }
    };
    proc.on('message', (message: any) => {
      const id = typeof message?.id === 'number' ? message.id : -1;
      const item = channel.pending.get(id);
      if (!item) return;
      channel.pending.delete(id);
      clearTimeout(item.timer);
      if (message.ok === false) item.reject(new Error(String(message.error || '本机听音失败')));
      else item.resolve(message);
    });
    proc.on('error', error => fail(error instanceof Error ? error : new Error(String(error))));
    proc.on('exit', () => fail(new Error('本机听音进程已退出')));
    this.channels.set(engine, channel);
    return channel;
  }

  private resetChannel(engine?: LocalEngineId): void {
    const targets = engine ? [engine] : [...this.channels.keys()];
    for (const id of targets) {
      const channel = this.channels.get(id);
      if (!channel) continue;
      this.channels.delete(id);
      try { channel.proc.kill(); } catch { /* 进程已退出 */ }
      for (const [reqId, item] of channel.pending) {
        clearTimeout(item.timer);
        channel.pending.delete(reqId);
        item.reject(new Error('本机听音进程已停止'));
      }
    }
  }

  private request<T>(engine: LocalEngineId, message: Record<string, unknown>, timeoutMs: number): Promise<T> {
    const channel = this.ensureChannel(engine);
    const id = ++channel.seq;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        channel.pending.delete(id);
        reject(new Error('本机听音超时'));
      }, timeoutMs);
      channel.pending.set(id, { resolve: resolve as (value: any) => void, reject, timer });
      channel.proc.send({ ...message, id, modelRoot: this.root, engine });
    });
  }

  /** 开始播放时预热（可选）；模型未下载时什么都不做。 */
  warm(): void {
    const engines = this.availableEngines();
    if (!engines.length) return;
    const { idleSeconds } = localHearingLimits(this.getCfg());
    for (const engine of engines)
      void this.request(engine, { cmd: 'warm', idleMs: idleSeconds * 1000 }, WARM_TIMEOUT_MS).catch(() => {});
  }

  /** 对一段 WAV 做本机标签；模型未下载或引擎关闭时返回 skipped，不抛错。 */
  async tag(wav: Uint8Array, seconds: number): Promise<LocalTagOutcome> {
    const limits = localHearingLimits(this.getCfg());
    if (!limits.engines.length) return { status: 'skipped', reason: 'disabled' };
    const engines = this.availableEngines();
    if (!engines.length) return { status: 'skipped', reason: 'model-not-downloaded' };
    const started = Date.now();
    const prompts = clapPrompts();
    let ced: Array<{ name: string; score: number }> | undefined;
    let clap: Array<{ name: string; score: number }> | undefined;
    const okEngines: LocalEngineId[] = [];
    const errors: string[] = [];
    await Promise.all(engines.map(async engine => {
      try {
        const reply = await this.request<{
          ced?: Array<{ name: string; score: number }>;
          clap?: Array<{ name: string; score: number }>;
        }>(engine, {
          cmd: 'tag', wav, threshold: limits.threshold, idleMs: limits.idleSeconds * 1000, prompts,
        }, TAG_TIMEOUT_MS);
        if (engine === 'ced') ced = reply.ced;
        else clap = reply.clap;
        okEngines.push(engine);
      } catch (error) {
        errors.push(`${engine.toUpperCase()}：${error instanceof Error ? error.message.slice(0, 120) : String(error).slice(0, 120)}`);
      }
    }));
    void seconds;
    if (!okEngines.length) return { status: 'skipped', reason: 'failed', error: errors.join('；').slice(0, 200) };
    const tags = mergeLocalTags(ced, clap, limits.threshold);
    return { status: 'ok', tags, ms: Date.now() - started, engine: okEngines.sort().join('+') };
  }

  stop(): void {
    for (const job of this.jobs.values()) job.controller.abort();
    this.resetChannel();
  }
}
