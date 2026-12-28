import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DarwinReader, darwinAppStatus, darwinBundleName, darwinControlScript, darwinPlayerId, darwinTrack,
  estimatePosition, parseDarwinAdapterOutput, parseDarwinOutput, pickJsonLine, rateToStatus,
  readDarwinNowPlaying, runDarwinControl, type CommandOutcome, type CommandRunner,
} from '../src/darwin-media.ts';
import type { Snapshot } from '../src/state.ts';

const at = Date.parse('2026-12-01T00:00:00Z');
const raw = (over: Record<string, unknown> = {}) => JSON.stringify({
  app: '网易云音乐', bundle: 'com.netease.163music', title: '晴天', artist: '周杰伦', album: '叶惠美',
  rate: 1, duration: 269, elapsed: 10, ts: at - 5000, pos: null, ...over,
});
const run = (out: Partial<CommandOutcome>): CommandRunner => async () => ({ stdout: '', stderr: '', failed: false, ...out });

test('macOS 正在播放：解析字段、外推进度并映射播放器', () => {
  const parsed = parseDarwinOutput(`warning: something\n${raw()}`, at);
  assert.equal(parsed.error, undefined);
  assert.equal(parsed.empty, false);
  assert.equal(parsed.title, '晴天');
  assert.equal(parsed.status, 'playing');
  assert.equal(parsed.durationSeconds, 269);
  assert.ok(Math.abs((parsed.positionSeconds ?? 0) - 15) < 0.01);
  const track = darwinTrack(parsed)!;
  assert.equal(track.player, 'netease');
  assert.equal(track.method, 'mediaremote');
  assert.equal(track.timeline, true);
  assert.equal(darwinPlayerId('QQ音乐', 'com.tencent.QQMusicMac'), 'qq');
  assert.equal(darwinPlayerId('Music', 'com.apple.Music'), 'apple');
  assert.equal(darwinPlayerId('汽水音乐', ''), 'qishui');
  assert.equal(darwinPlayerId('SodaMusic', 'com.sodamusic.app'), 'qishui');
  assert.equal(darwinPlayerId('YouTube Music', 'com.github.th-ch.youtube-music'), 'youtube');
  assert.equal(darwinPlayerId('YouTube Music Desktop App', ''), 'youtube');
  assert.match(darwinPlayerId('某播放器', ''), /^auto:/);
});

test('macOS 正在播放：暂停、未知速率、空会话与错误', () => {
  assert.equal(rateToStatus(0), 'paused');
  assert.equal(rateToStatus(null), 'unknown');
  assert.equal(rateToStatus(1), 'playing');
  assert.equal(estimatePosition(10, at, 0, at + 99_000), 10);
  assert.equal(parseDarwinOutput(raw({ rate: 0 }), at).status, 'paused');
  assert.equal(parseDarwinOutput(raw({ rate: null }), at).status, 'unknown');
  assert.equal(parseDarwinOutput('{"empty":true}', at).empty, true);
  assert.match(parseDarwinOutput('{"error":"没有框架"}', at).error ?? '', /没有框架/);
  assert.match(parseDarwinOutput('not json', at).error ?? '', /没有返回|读不懂/);
  assert.equal(pickJsonLine('a\n b\n{"x":1}\n'), '{"x":1}');
});

test('macOS 控制命令使用明确的 play/pause/next/prev 枚举', () => {
  assert.match(darwinControlScript('resume'), /sendCommandOptionsCompletion\(0,/);
  assert.match(darwinControlScript('pause'), /sendCommandOptionsCompletion\(1,/);
  assert.match(darwinControlScript('next'), /sendCommandOptionsCompletion\(4,/);
  assert.match(darwinControlScript('prev'), /sendCommandOptionsCompletion\(5,/);
});

test('macOS MediaRemote 适配器：解析 bundle、播放状态与进度时间戳', () => {
  const adapterLine = JSON.stringify({
    bundleIdentifier: 'com.apple.Music', parentApplicationBundleIdentifier: '', playing: true,
    title: 'Back At One', artist: 'Brian McKnight', album: '', duration: 240, elapsedTime: 10,
    timestamp: '2026-11-30T23:59:55Z',
  });
  const parsed = parseDarwinAdapterOutput(`noise\n${adapterLine}`, at)!;
  assert.equal(parsed.error, undefined);
  assert.equal(parsed.app, '音乐');
  assert.equal(parsed.bundle, 'com.apple.Music');
  assert.equal(parsed.title, 'Back At One');
  assert.equal(parsed.status, 'playing');
  assert.ok(Math.abs((parsed.positionSeconds ?? 0) - 15) < 0.01);
  assert.equal(darwinBundleName('com.apple.Music'), '音乐');
  assert.equal(darwinBundleName('com.spotify.client'), 'Spotify');
  assert.equal(parseDarwinAdapterOutput('null')?.empty, true);
  assert.equal(parseDarwinAdapterOutput('not json at all'), null);
  assert.equal(parseDarwinAdapterOutput('{"playing":true}')?.empty, true);
  const raw = parseDarwinAdapterOutput(JSON.stringify({
    bundleIdentifier: 'com.apple.Music', playing: false, title: '敢爱敢恨', artist: '孟子坤', album: '敢爱敢恨',
  }), at)!;
  const track = darwinTrack(raw)!;
  assert.equal(track.app, '音乐');
  assert.equal(track.player, 'apple');
  assert.equal(track.status, 'paused');
});

test('macOS 读取链：适配器优先，失败时回退 JXA 与 Music/Spotify 脚本', async () => {
  const adapter = { script: '/tmp/mediaremote-adapter.pl', framework: '/tmp/MediaRemoteAdapter.framework' };
  const calls: Array<{ command: string; args: string[] }> = [];
  const makeRun = (handler: (command: string, args: string[]) => Partial<CommandOutcome>): CommandRunner =>
    async (command, args) => {
      calls.push({ command, args });
      return { stdout: '', stderr: '', failed: false, ...handler(command, args) };
    };

  // 1）适配器成功时不再走 osascript。
  const first = await readDarwinNowPlaying(makeRun(() => ({ stdout: JSON.stringify({
    bundleIdentifier: 'com.apple.Music', playing: true, title: 'Back At One', artist: 'Brian McKnight', duration: 240, elapsedTime: 20,
  }) })), at, { adapter });
  assert.equal(first.title, 'Back At One');
  assert.equal(first.app, '音乐');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].command, '/usr/bin/perl');
  assert.deepEqual(calls[0].args, [adapter.script, adapter.framework, 'get', '--no-artwork']);

  // 2）适配器不可用（failed 且无输出）时回退 JXA。
  const second = await readDarwinNowPlaying(makeRun((command, args) => {
    if (command === '/usr/bin/perl') return { failed: true, message: 'spawn perl ENOENT' };
    if (args.at(-1)?.includes('MRNowPlayingRequest')) return { stdout: raw() };
    return {};
  }), at, { adapter });
  assert.equal(second.title, '晴天');
  assert.equal(second.app, '网易云音乐');

  // 3）适配器与 JXA 都拿不到时，回退 Music 脚本。
  const third = await readDarwinNowPlaying(makeRun((command, args) => {
    if (command === '/usr/bin/perl') return { failed: true, message: 'no perl' };
    if (args.at(-1)?.includes('MRNowPlayingRequest')) return { stdout: JSON.stringify({ empty: true }) };
    if (args.at(-1)?.includes('playerState')) return { stdout: JSON.stringify({
      app: '音乐', bundle: 'com.apple.Music', title: '敢爱敢恨', artist: '孟子坤', album: '', rate: 1, duration: 200, elapsed: 5, ts: at,
    }) };
    return {};
  }), at, { adapter });
  assert.equal(third.title, '敢爱敢恨');
  assert.equal(third.status, 'playing');
  assert.equal(calls.filter(call => call.command === '/usr/bin/osascript').length, 3);

  // 4）适配器输出 null（可能只是权限被拒）时仍然尝试脚本兜底。
  const fourth = await readDarwinNowPlaying(makeRun((command, args) => {
    if (command === '/usr/bin/perl') return { stdout: 'null\n' };
    if (args.at(-1)?.includes('MRNowPlayingRequest')) return { stdout: JSON.stringify({ empty: true }) };
    if (args.at(-1)?.includes('playerState')) return { stdout: JSON.stringify({
      app: '音乐', bundle: 'com.apple.Music', title: 'Back At One', artist: 'Brian McKnight', album: '', rate: 1, duration: 240, elapsed: 5, ts: at,
    }) };
    return {};
  }), at, { adapter });
  assert.equal(fourth.title, 'Back At One');
  assert.equal(fourth.app, '音乐');
});

test('macOS 读取器与控制：注入命令执行器即可测试', async () => {
  const reader = new DarwinReader(run({ stdout: raw() }), 100);
  const snapshots: Snapshot[] = [];
  reader.start(snapshot => snapshots.push(snapshot), () => {});
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(snapshots.at(-1)?.track?.title, '晴天');
  const diagnostics = reader.diagnostics();
  assert.equal(diagnostics.sessions.length, 1);
  assert.equal(diagnostics.selection?.reason, 'mediaremote');
  assert.deepEqual(diagnostics.windows, []);
  await reader.stop();

  assert.deepEqual(await runDarwinControl('pause', run({ stdout: 'ok\n' })), { ok: true });
  assert.match((await runDarwinControl('next', run({ stdout: 'error: 没有控制器\n' }))).error ?? '', /没有控制器/);
  assert.equal((await runDarwinControl('next', run({ failed: true, message: 'spawn failed' }))).ok, false);
});

test('macOS 连接检查列出应用安装与运行状态', async () => {
  const apps = await darwinAppStatus(run({ stdout: '/Applications/NeteaseMusic.app/Contents/MacOS/NeteaseMusic\n/Applications/QQ.app/Contents/MacOS/QQ\n' }));
  const netease = apps.find(app => app.id === 'netease')!;
  const qq = apps.find(app => app.id === 'qq')!;
  const spotify = apps.find(app => app.id === 'spotify')!;
  assert.equal(netease.running, true);
  assert.equal(qq.running, true);
  assert.equal(spotify.running, false);
  assert.equal(apps.find(app => app.id === 'qishui')?.running, false);
  assert.equal(apps.find(app => app.id === 'youtube')?.running, false);
  assert.equal(apps.length, 8);
});
