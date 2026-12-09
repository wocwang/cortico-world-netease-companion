import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DarwinReader, darwinAppStatus, darwinControlScript, darwinPlayerId, darwinTrack,
  estimatePosition, parseDarwinOutput, pickJsonLine, rateToStatus, runDarwinControl,
  type CommandOutcome, type CommandRunner,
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
