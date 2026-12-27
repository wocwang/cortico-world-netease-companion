import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MusicWorld } from '../src/world.ts';
import {
  audioLimits, autoLabel, autoPlayerId, configGroups, customPlayerIds, defaults, DEFAULT_AUTO_BLACKLIST, detailLevelOf,
  estimateEventChars, isAutoPlayer, isBlacklistedApp, isInternationalPlayer, matchPlayer, parseAutoBlacklist,
  parseCustomPlayers, PLAYERS, playerOrder,
} from '../src/config.ts';
import { parseCandidates, parseSnapshot, type Track } from '../src/state.ts';
import { TrackSelector } from '../src/selection.ts';

test('评论与状态提示要求语音 World 同步发声', () => {
  const world = new MusicWorld(defaults(), () => {});
  assert.match((world as any).voiceHint(), /sovits_speak/);
  assert.match((world as any).stateCueText({ kind: 'paused', track: null }), /sovits_speak/);
});

test('安静时段跨零点生效，用户主动对话不受影响', () => {
  const world = new MusicWorld({ ...defaults(), quietHours: true, quietStart: 23, quietEnd: 7 }, () => {});
  const at = (hour: number, minute = 0) => new Date(2026, 9, 29, hour, minute).getTime();
  assert.equal((world as any).quietNow(at(23, 30)), true);
  assert.equal((world as any).quietNow(at(3)), true);
  assert.equal((world as any).quietNow(at(6, 59)), true);
  assert.equal((world as any).quietNow(at(7)), false);
  assert.equal((world as any).quietNow(at(22, 59)), false);
});

test('webUi 提供实时状态面板与快照', async () => {
  const world = new MusicWorld(defaults(), () => {});
  const web = world.webUi();
  assert.equal(web.badges, undefined);
  assert.equal(web.panels?.[0]?.id, 'live-status');
  assert.equal(web.panels?.[1]?.id, 'connection-check');
  assert.equal(web.panels?.[2]?.id, 'reader-diagnostics');
  assert.equal(web.panels?.[3]?.id, 'listening-ranking');
  assert.equal(web.panels?.[4]?.id, 'profile-analysis');
  assert.equal(web.panels?.[5]?.id, 'data-overview');
  assert.equal(web.panels?.[6]?.id, 'data-cleanup');
  assert.equal(web.panels?.[7]?.id, 'settings');
  assert.equal(web.panels?.[8]?.id, 'event-sizes');
  assert.equal(web.config, undefined);
  assert.equal(web.storage, undefined);
  const snap = await web.invoke?.('live-status', 'snapshot', []) as any;
  assert.equal(snap.reading, '等待音乐播放器（未打开或无曲目）');
  assert.equal(snap.track, '无');
  assert.equal(snap.commentary, '开启');
  assert.equal(snap.comment, '尚未获取');
  assert.equal(snap.artist, '尚未获取');
  assert.equal(snap.preferences, '未启用');
  assert.equal(snap.interaction, '未启用');
  assert.equal(snap.listening, '未启用');
  assert.equal(snap.taste, '未启用');
  assert.equal(snap.requests, 0);
  assert.equal(snap.observedAt, null);
  const rank = await web.invoke?.('listening-ranking', 'snapshot', []) as any;
  assert.equal(rank.status, 'unavailable');
  assert.deepEqual(rank.tracks, []);
  const profile = await web.invoke?.('profile-analysis', 'snapshot', ['90']) as any;
  assert.equal(profile.status, 'unavailable');
  await assert.rejects(web.invoke!('profile-analysis', 'other', []), /未知的画像请求/);
  const overview = await web.invoke?.('data-overview', 'snapshot', []) as any;
  assert.equal(overview.status, 'unavailable');
  assert.deepEqual(overview.files, []);
  assert.equal(overview.totalBytes, 0);
  await assert.rejects(web.invoke!('data-overview', 'other', []), /未知的数据一览请求/);
  const cleanup = await web.invoke?.('data-cleanup', 'snapshot', []) as any;
  assert.equal(cleanup.status, 'unavailable');
  assert.equal((await web.invoke!('data-cleanup', 'preview', [30]) as any).status, 'unavailable');
  await assert.rejects(web.invoke!('data-cleanup', 'other', []), /未知的数据清理请求/);
  const settings = await web.invoke?.('settings', 'read', []) as any;
  const sizes = await web.invoke?.('event-sizes', 'snapshot', []) as any;
  assert.equal(sizes.status, 'empty');
  assert.equal(typeof sizes.budget, 'number');
  await assert.rejects(web.invoke!('event-sizes', 'other', []), /未知的事件占用请求/);
  assert.equal(settings.groups.length, configGroups.length);
  assert.equal(settings.groups[0].kind, 'commentary');
  assert.equal(settings.groups[0].fields[0].key, 'detailLevel');
  assert.equal(settings.groups[0].fields[0].value, 'standard');
  assert.deepEqual(settings.detail.levels.map((level: any) => level.id), ['light', 'standard', 'detailed']);
  assert.equal(settings.detail.estimate.cue, 800);
  assert.ok(settings.detail.estimate.total > settings.detail.estimate.cue);
  assert.equal(settings.detail.estimates.cue.standard, 800);
  assert.equal(settings.groups[0].fields.find((f: any) => f.key === 'cooldownSeconds').value, 120);
  assert.equal(settings.groups[0].fields.find((f: any) => f.key === 'announceTracks').value, true);
  assert.equal(settings.groups[0].fields.find((f: any) => f.key === 'eventCharBudget').value, 0);
  assert.equal(settings.groups[0].fields.find((f: any) => f.key === 'segmentComments').value, false);
  assert.equal(settings.groups[0].fields.find((f: any) => f.key === 'segmentCount').value, 2);
  assert.equal(settings.groups[0].fields.find((f: any) => f.key === 'segmentEverySeconds').value, 60);
  assert.equal(settings.groups[0].fields.find((f: any) => f.key === 'actionHints').value, true);
  assert.equal(settings.groups[0].fields.find((f: any) => f.key === 'allowPlaybackControl').value, false);
  assert.equal(settings.groups[0].fields.find((f: any) => f.key === 'stateComments').value, true);
  assert.equal(
    settings.groups.reduce((sum: number, group: any) => sum + group.fields.length, 0),
    configGroups.reduce((sum, group) => sum + Object.keys(group.schema.properties).length, 0) + 3,
  );
  const reader = settings.groups.find((group: any) => group.kind === 'reader');
  assert.ok(reader.fields.every((field: any) => field.hot === false));
  assert.deepEqual(reader.fields.map((field: any) => field.key),
    ['playerPriority', 'windowFallback', 'autoDetect', 'autoBlacklist']);
  const hearing = settings.groups.find((group: any) => group.kind === 'hearing');
  assert.equal(hearing.title, '音频陪听');
  assert.deepEqual(hearing.fields.map((field: any) => field.key),
    ['audioHearing', 'audioClipSeconds', 'audioSegments', 'listenSession', 'hearingModel', 'hearingBaseUrl', 'hearingModelName',
      'hearingDetail', 'localHearing', 'localHearingThreshold', 'localHearingIdleSeconds', 'localHearingPreload',
      'audioStatus', 'hearingApiKey']);
  assert.match(hearing.fields.at(-2).value, /音频陪听未开启/);
  assert.equal(hearing.fields.at(-1).secret, true);
  assert.equal(hearing.fields.at(-1).value, '');
  const detail = hearing.fields.find((field: any) => field.key === 'hearingDetail');
  assert.equal(detail.value, 'standard');
  assert.deepEqual(detail.options.map((option: any) => option.value),
    ['brief', 'standard', 'professional', 'raw']);
  const localEngine = hearing.fields.find((field: any) => field.key === 'localHearing');
  assert.equal(localEngine.value, 'off');
  assert.deepEqual(localEngine.options.map((option: any) => option.value), ['off', 'ced', 'clap', 'both']);
  assert.equal(hearing.fields.find((field: any) => field.key === 'localHearingThreshold').value, 0.2);
  assert.equal(hearing.fields.find((field: any) => field.key === 'localHearingIdleSeconds').value, 180);
  assert.equal(hearing.fields.find((field: any) => field.key === 'localHearingPreload').value, false);
  assert.equal(hearing.fields.some((field: any) => field.key === 'localHearingMirror'), false);
  assert.deepEqual(reader.players.map((player: any) => player.id), ['netease', 'qq', 'kugou', 'kuwo', 'qishui', 'spotify', 'apple', 'youtube']);
  assert.equal(reader.fields[0].value.join(','), 'netease,qq,kugou,kuwo,qishui,spotify,apple,youtube');
  const diagnostics = await web.invoke!('reader-diagnostics', 'snapshot', []) as any;
  assert.equal(diagnostics.status, 'ok');
  assert.deepEqual(diagnostics.priority.map((item: any) => item.id), ['netease', 'qq', 'kugou', 'kuwo', 'qishui', 'spotify', 'apple', 'youtube']);
  assert.equal(diagnostics.current, null);
  assert.equal(diagnostics.reader.running, false);
  assert.deepEqual(diagnostics.reader.sessions, []);
  assert.equal((await web.invoke!('reader-diagnostics', 'restart', []) as any).status, 'unavailable');
  await assert.rejects(web.invoke!('live-status', 'other', []), /未知的状态请求/);
  await assert.rejects(web.invoke!('connection-check', 'other', []), /未知的连接检查请求/);
  await assert.rejects(web.invoke!('reader-diagnostics', 'other', []), /未知的读取诊断请求/);
  await assert.rejects(web.invoke!('settings', 'other', []), /未知的设置请求/);
});

test('设置面板直接持久化配置并校验范围', async () => {
  const cfg = defaults();
  const world = new MusicWorld(cfg, patch => Object.assign(cfg, patch));
  const web = world.webUi();
  assert.equal(web.config, undefined);
  await web.invoke!('settings', 'save', [{
    cooldownSeconds: 45, lyricsLines: 20.9, windowFallback: false,
    announceTracks: false, segmentComments: true, segmentCount: 3, segmentEverySeconds: 0,
    actionHints: false, allowPlaybackControl: true, stateComments: false, eventCharBudget: 4000,
    playerPriority: ['spotify', 'netease', 'spotify', 'unknown'], unknown: 1,
  }]);
  assert.equal(cfg.cooldownSeconds, 45);
  assert.equal(cfg.lyricsLines, 20);
  assert.equal(cfg.windowFallback, false);
  assert.equal(cfg.announceTracks, false);
  assert.equal(cfg.segmentComments, true);
  assert.equal(cfg.segmentCount, 3);
  assert.equal(cfg.segmentEverySeconds, 0);
  assert.equal(cfg.actionHints, false);
  assert.equal(cfg.allowPlaybackControl, true);
  assert.equal(cfg.stateComments, false);
  assert.equal(cfg.eventCharBudget, 4000);
  assert.deepEqual(cfg.playerPriority, ['spotify', 'netease', 'qq', 'kugou', 'kuwo', 'qishui', 'apple', 'youtube']);
  assert.equal((cfg as any).unknown, undefined);
  await assert.rejects(web.invoke!('settings', 'save', [{ cooldownSeconds: 5 }]), /不能小于/);
  await assert.rejects(web.invoke!('settings', 'save', [{ eventCharBudget: 40000 }]), /不能大于/);
  await assert.rejects(web.invoke!('settings', 'save', [{ hearingDetail: 'verbose' }]), /不是有效选项/);
  await web.invoke!('settings', 'save', [{ hearingDetail: 'professional' }]);
  assert.equal(cfg.hearingDetail, 'professional');
  await assert.rejects(web.invoke!('settings', 'save', [{ playerPriority: 'netease' }]), /不是有效列表/);
  await assert.rejects(web.invoke!('settings', 'save', [null]), /设置参数无效/);
});

test('信息档位一次展开为四项配置，手动改一项后为自定义', async () => {
  const cfg = defaults();
  const world = new MusicWorld(cfg, patch => Object.assign(cfg, patch));
  const web = world.webUi();
  await web.invoke!('settings', 'save', [{ detailLevel: 'light' }]);
  assert.equal(cfg.commentExcerpts, 3);
  assert.equal(cfg.lyricsLines, 6);
  assert.equal(cfg.artistContext, true);
  assert.equal(cfg.songContext, false);
  assert.equal(detailLevelOf(cfg), 'light');
  await web.invoke!('settings', 'save', [{ detailLevel: 'detailed' }]);
  assert.equal(cfg.commentExcerpts, 15);
  assert.equal(cfg.lyricsLines, 20);
  assert.equal(cfg.songContext, true);
  assert.equal(detailLevelOf(cfg), 'detailed');
  // 手动改一项后不再匹配任何档位。
  await web.invoke!('settings', 'save', [{ detailLevel: 'custom', commentExcerpts: 12 }]);
  assert.equal(detailLevelOf(cfg), 'custom');
  // 只选「自定义」不会写入任何字段。
  const before = { ...cfg };
  await web.invoke!('settings', 'save', [{ detailLevel: 'custom' }]);
  assert.deepEqual(cfg, before);
  const estimate = estimateEventChars(defaults());
  assert.ok(estimate.cue > 0 && estimate.total > estimate.cue);
});

test('小上下文模型自动降级提示串与数据上限，但不改用户设置', () => {
  const cfg = { ...defaults(), commentExcerpts: 15, lyricsLines: 20 };
  const world = new MusicWorld(cfg, () => {});
  const cueOf = () => (world as any).openingCueText({
    previousHint: '', announce: '', sectionHint: '', focusHint: '', styleHint: '', maxChars: 80, interaction: null,
  });
  (world as any).host = { modelFacts: { contextWindow: () => 32_000 } };
  assert.equal((world as any).degraded(), true);
  assert.equal((world as any).cueLevel(), 'light');
  assert.equal((world as any).limitsConfig().commentExcerpts, 3);
  assert.equal((world as any).limitsConfig().lyricsLines, 6);
  const shortCue = cueOf();
  assert.equal(cfg.commentExcerpts, 15);
  assert.equal(cfg.lyricsLines, 20);
  (world as any).host = { modelFacts: { contextWindow: () => 128_000 } };
  assert.equal((world as any).degraded(), false);
  assert.equal((world as any).cueLevel(), 'full');
  assert.ok(shortCue.length < cueOf().length);
  // 设置里的预算优先；填 0 时跟随档位/降级。
  cfg.eventCharBudget = 4000;
  assert.equal((world as any).eventBudget(), 4000);
  (world as any).host = { modelFacts: { contextWindow: () => 32_000 } };
  assert.equal((world as any).eventBudget(), 4000);
  cfg.eventCharBudget = 0;
  assert.equal((world as any).eventBudget(), 6000);
});

test('事件超出预算时按优先级裁剪并留下标记', () => {
  const world = new MusicWorld(defaults(), () => {});
  const payload: Record<string, any> = {
    track: { title: '晴天', artist: '周杰伦', album: '叶惠美' },
    commentReference: {
      status: 'ok',
      excerpts: Array.from({ length: 20 }, (_, i) => ({ text: '很长很长的评论'.repeat(12), kind: 'hot', likes: i })),
      songBackground: {
        status: 'ok', text: '背景'.repeat(1200), facts: [{ label: '专辑', value: '叶惠美' }],
        wiki: { genres: ['流行'], similar: [{ title: '七里香' }], playlists: [{ title: '歌单' }] },
      },
    },
    artistContext: {
      status: 'ok',
      artist: { id: 1, name: '周杰伦', aliases: [], bio: '简介'.repeat(600), musicSize: 1, albumSize: 1 },
      works: [{ title: '七里香', album: '七里香' }], albums: [{ name: '叶惠美' }],
      background: [{ source: '百度百科', kind: 'encyclopedia', text: '资料'.repeat(500) }],
    },
    lyrics: { status: 'ok', lines: Array.from({ length: 30 }, (_, i) => ({ at: i, text: '歌词'.repeat(4) })) },
    listeningProfile: { likes: '流行' },
    profileSummary: '常听周杰伦',
    commentPreferences: Array.from({ length: 12 }, (_, i) => ({ sentiment: 'like', note: `偏好 ${i}` })),
    listeningMemory: {
      status: 'ok', summary: '常听', topArtists: [{ name: '周杰伦', count: 5 }], recentTracks: [{ title: '晴天' }],
    },
  };
  const before = JSON.stringify(payload).length;
  const result = (world as any).fitPayload(payload, 2000);
  assert.ok(result.total <= 2000, String(result.total));
  assert.ok(result.trimmed.length > 0);
  assert.deepEqual(payload.budget.trimmed, result.trimmed);
  assert.ok(result.total < before);
  assert.ok(payload.commentReference.excerpts.length <= 3);
});

test('单曲笔记、听感标签与多日历史通过工具读写', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'netease-world-memory-'));
  try {
    const world = new MusicWorld(defaults(), () => {}, undefined, undefined, dir);
    const track = { title: '晴天', artist: '周杰伦', album: '叶惠美', app: 'cloudmusic', status: 'playing' as const, method: 'smtc' as const };
    (world as any).state.current = track;
    (world as any).state.observedAt = Date.now();
    const tools = world.tools();
    const call = async (name: string, args: Record<string, unknown> = {}) =>
      JSON.parse(String(await (tools.find(tool => tool.name === name)!.handler as any)(args, {})));

    const note = await call('music_note', { text: '高中回忆' });
    assert.equal(note.status, 'ok');
    assert.equal((await call('music_now_playing')).songNote.text, '高中回忆');
    const tag = await call('music_tag', { feel: 'hard', genre: '摇滚' });
    assert.equal(tag.status, 'ok');
    assert.equal((await call('music_now_playing')).songTag.feel, 'hard');
    assert.equal((await call('music_history', { days: 1 })).status, 'empty');
    await (world as any).listening.record(track, Date.now());
    assert.equal((await call('music_history', { days: 1 })).totalPlays, 1);
    assert.equal((await call('music_taste', { days: 7 })).totalPlays, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('数据清理按保留天数删除旧记录并报告清理量', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'netease-world-cleanup-'));
  try {
    const world = new MusicWorld(defaults(), () => {}, undefined, undefined, dir);
    const store = (world as any).listening;
    const now = Date.now();
    await store.record({ title: '旧歌', artist: '旧歌手', album: '旧专辑', app: 'cloudmusic' }, now - 40 * 86_400_000);
    await store.record({ title: '旧歌', artist: '旧歌手', album: '旧专辑', app: 'cloudmusic' }, now - 40 * 86_400_000 + 1000);
    await store.record({ title: '晴天', artist: '周杰伦', album: '叶惠美', app: 'cloudmusic' }, now - 2 * 86_400_000);
    const web = world.webUi();
    const before = await web.invoke!('data-cleanup', 'snapshot', []) as any;
    assert.equal(before.status, 'ok');
    assert.equal(before.days, 2);
    assert.equal(before.plays, 3);
    assert.ok(before.oldest);
    const preview = await web.invoke!('data-cleanup', 'preview', [30]) as any;
    assert.equal(preview.status, 'ok');
    assert.equal(preview.removedDays, 1);
    assert.equal(preview.removedPlays, 2);
    assert.equal(preview.keptDays, 1);
    assert.equal(preview.keptPlays, 1);
    const all = await web.invoke!('data-cleanup', 'preview', [365]) as any;
    assert.equal(all.removedDays, 0);
    const overview = await web.invoke!('data-overview', 'snapshot', []) as any;
    assert.equal(overview.status, 'ok');
    assert.equal(overview.files.length, 7);
    assert.equal(overview.files.filter((file: any) => file.cleanup).length, 1);
    assert.equal(overview.files.find((file: any) => file.cleanup).key, 'listening');
    assert.ok(overview.totalBytes > 0);
    assert.ok(overview.files.find((file: any) => file.key === 'listening').bytes > 0);
    const result = await web.invoke!('data-cleanup', 'prune', [30]) as any;
    assert.equal(result.status, 'ok');
    assert.equal(result.removedDays, 1);
    assert.equal(result.removedPlays, 2);
    assert.equal(result.keptDays, 1);
    assert.equal(result.keptPlays, 1);
    const after = await web.invoke!('data-cleanup', 'snapshot', []) as any;
    assert.equal(after.days, 1);
    assert.equal(after.plays, 1);
    assert.equal(after.tracks, 1);
    const rank = await web.invoke!('listening-ranking', 'snapshot', []) as any;
    assert.deepEqual(rank.tracks.map((item: any) => item.title), ['晴天']);
    assert.equal(rank.tracks[0].count, 1);
    const nothing = await web.invoke!('data-cleanup', 'prune', [30]) as any;
    assert.equal(nothing.removedDays, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('老版本只有累计排名时，个人画像用累计数据兜底而不是从零开始', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'netease-world-cumulative-'));
  try {
    const at = '2026-10-20T10:00:00.000Z';
    await writeFile(join(dir, 'listening.json'), JSON.stringify({
      version: 1, totalPlays: 7,
      tracks: [
        { title: '晴天', artist: '周杰伦', album: '叶惠美', count: 5, firstAt: at, lastAt: at },
        { title: '起风了', artist: '买辣椒也用券', album: '起风了', count: 2, firstAt: at, lastAt: at },
      ],
      artists: [
        { name: '周杰伦', count: 5, lastAt: at },
        { name: '买辣椒也用券', count: 2, lastAt: at },
      ],
    }), 'utf8');
    const world = new MusicWorld(defaults(), () => {}, undefined, undefined, dir);
    const web = world.webUi();
    const profile = await web.invoke!('profile-analysis', 'snapshot', ['90']) as any;
    assert.equal(profile.status, 'ok');
    assert.equal(profile.scope, 'cumulative');
    assert.equal(profile.totalPlays, 7);
    assert.equal(profile.recordedDays, 0);
    assert.equal(profile.topArtists[0].name, '周杰伦');
    assert.deepEqual(profile.repeatTracks.map((item: any) => item.title), ['晴天', '起风了']);
    assert.deepEqual(profile.daily, []);
    assert.deepEqual(profile.players, []);
    const taste = JSON.parse(String(await (world.tools().find(tool => tool.name === 'music_taste')!.handler as any)(
      { days: 7 }, {})));
    assert.equal(taste.status, 'ok');
    assert.equal(taste.scope, 'cumulative');
    assert.equal(taste.totalPlays, 7);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('已有逐日记录时仍保留更新前的累计排名', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'netease-world-mixed-'));
  try {
    const at = '2026-10-28T10:00:00.000Z';
    await writeFile(join(dir, 'listening.json'), JSON.stringify({
      version: 2, totalPlays: 9,
      tracks: [
        { title: '晴天', artist: '周杰伦', album: '叶惠美', count: 6, firstAt: at, lastAt: at },
        { title: '起风了', artist: '买辣椒也用券', album: '起风了', count: 2, firstAt: at, lastAt: at },
        { title: '童年', artist: '罗大佑', album: '', count: 1, firstAt: at, lastAt: at },
      ],
      artists: [
        { name: '周杰伦', count: 6, lastAt: at },
        { name: '买辣椒也用券', count: 2, lastAt: at },
        { name: '罗大佑', count: 1, lastAt: at },
      ],
      days: [{
        date: '2026-10-28', plays: 5,
        tracks: [
          { title: '晴天', artist: '周杰伦', album: '叶惠美', count: 4, lastAt: at },
          { title: '起风了', artist: '买辣椒也用券', album: '起风了', count: 1, lastAt: at },
        ],
        artists: [
          { name: '周杰伦', count: 4, lastAt: at },
          { name: '买辣椒也用券', count: 1, lastAt: at },
        ],
        hours: Array(24).fill(0).map((_, hour) => hour === 10 ? 4 : hour === 11 ? 1 : 0),
        players: [{ app: 'cloudmusic', count: 4 }, { app: 'QQMusic', count: 1 }],
      }],
    }), 'utf8');
    const world = new MusicWorld(defaults(), () => {}, undefined, undefined, dir);
    const web = world.webUi();
    const profile = await web.invoke!('profile-analysis', 'snapshot', ['90']) as any;
    assert.equal(profile.status, 'ok');
    assert.equal(profile.scope, 'mixed');
    assert.equal(profile.totalPlays, 9);
    assert.equal(profile.earlierPlays, 4);
    assert.equal(profile.recordedDays, 1);
    assert.equal(profile.topArtists[0].name, '周杰伦');
    assert.equal(profile.topArtists[0].count, 6);
    assert.deepEqual(profile.repeatTracks.map((item: any) => item.title), ['晴天', '起风了']);
    assert.equal(profile.hours.find((item: any) => item.hour === 10)?.count, 4);
    assert.equal(profile.players[0].count, 4);
    assert.match(profile.summary, /9 次播放/);
    assert.match(profile.summary, /4 次来自更新前/);
    const calendar = await web.invoke!('profile-analysis', 'calendar', ['2026-10']) as any;
    assert.equal(calendar.status, 'ok');
    assert.equal(calendar.days.length, 1);
    assert.equal(calendar.days[0].date, '2026-10-28');
    const day = await web.invoke!('profile-analysis', 'day', ['2026-10-28']) as any;
    assert.equal(day.status, 'ok');
    assert.equal(day.tracks.length, 2);
    assert.deepEqual(profile.playerBreakdown.map((item: any) => item.app), ['cloudmusic', 'QQMusic']);
    assert.equal(profile.playerBreakdown[0].plays, 4);
    const taste = JSON.parse(String(await (world.tools().find(tool => tool.name === 'music_taste')!.handler as any)(
      { days: 7 }, {})));
    assert.equal(taste.status, 'ok');
    assert.equal(taste.scope, 'mixed');
    assert.equal(taste.totalPlays, 9);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('新增播放控制与搜歌工具，默认不执行控制', async () => {
  const world = new MusicWorld(defaults(), () => {});
  const tools = world.tools();
  assert.ok(tools.some(tool => tool.name === 'music_control'));
  assert.ok(tools.some(tool => tool.name === 'music_pick'));
  assert.ok(tools.some(tool => tool.name === 'music_soul'));
  const control = tools.find(tool => tool.name === 'music_control')!;
  const disabled = JSON.parse(String(await (control.handler as any)({ action: 'pause' }, {})));
  assert.equal(disabled.status, 'disabled');
  await assert.rejects((control.handler as any)({ action: 'stop' }, {}), /action/);
  const pick = tools.find(tool => tool.name === 'music_pick')!;
  // 没有记忆目录时想听清单不可用：空 query 不再报错，而是如实返回 unavailable。
  const noQuery = JSON.parse(String(await (pick.handler as any)({ query: '' }, {})));
  assert.equal(noQuery.status, 'unavailable');
  const soul = tools.find(tool => tool.name === 'music_soul')!;
  const soulDisabled = JSON.parse(String(await (soul.handler as any)({ action: 'read' }, {})));
  assert.equal(soulDisabled.status, 'unavailable');
  const vars = world.envPromptVars();
  assert.equal(vars['music.segmentCount'], '2');
  assert.equal(vars['music.actionHints'], '开启');
  assert.equal(vars['music.controlAllowed'], '关闭');
  assert.equal(typeof vars['music.actionHints'], 'string');
  // 动作词表改由桌宠自己的环境提示词提供，World 不再读取形象文件。
  assert.equal(vars['music.actionVocab'], undefined);
});

test('解析媒体快照时保留播放位置、曲目时长与播放器能力', () => {
  const snap = parseSnapshot({ track: {
    title: '晴天', artist: '周杰伦', album: '叶惠美', app: 'cloudmusic', player: 'netease', timeline: true,
    status: 'playing', method: 'smtc', positionSeconds: 12, durationSeconds: 269,
  } });
  assert.equal(snap.track?.positionSeconds, 12);
  assert.equal(snap.track?.durationSeconds, 269);
  assert.equal(snap.track?.player, 'netease');
  assert.equal(snap.track?.timeline, true);
  const fallback = parseSnapshot({ track: {
    title: '晴天 - 周杰伦', artist: '', album: '', app: 'KuGou', player: 'kugou', timeline: false,
    status: 'unknown', method: 'window-title',
  } });
  assert.equal(fallback.track?.timeline, false);
  assert.equal(fallback.track?.player, 'kugou');
});

test('解析读取候选并过滤无效项', () => {
  const parsed = parseCandidates({
    sessions: [
      { app: 'QQMusic.exe', player: 'qq', status: 'playing', title: '晴天', artist: '周杰伦',
        album: '叶惠美', timeline: true, positionSeconds: 3, durationSeconds: 269 },
      { app: '', player: 'qq', status: 'playing', title: '', timeline: false },
      { app: 'KuGou.exe', player: 'kugou', status: 'paused', title: '起风了', timeline: false },
    ],
    windowCandidates: [
      { app: 'cloudmusic', player: 'netease', title: '晴天 - 周杰伦' },
      { app: 'cloudmusic', player: 'netease' },
    ],
    error: '示例错误',
  });
  assert.equal(parsed.sessions.length, 2);
  assert.equal(parsed.sessions[0].timeline, true);
  assert.equal(parsed.sessions[0].positionSeconds, 3);
  assert.equal(parsed.sessions[1].status, 'paused');
  assert.equal(parsed.windows.length, 1);
  assert.equal(parsed.error, '示例错误');
});

test('官方播放器清单、优先级归一化与匹配', () => {
  assert.deepEqual(PLAYERS.map(player => player.id), ['netease', 'qq', 'kugou', 'kuwo', 'qishui', 'spotify', 'apple', 'youtube']);
  assert.deepEqual(playerOrder(undefined), ['netease', 'qq', 'kugou', 'kuwo', 'qishui', 'spotify', 'apple', 'youtube']);
  assert.deepEqual(playerOrder(['spotify', 'qq', 'spotify', 'unknown']), ['spotify', 'qq', 'netease', 'kugou', 'kuwo', 'qishui', 'apple', 'youtube']);
  // 已保存的播放器进入优先级：保留用户排的位置，旧配置缺项补末尾，删除后不留残项。
  const custom = 'auto:vutronmusic';
  assert.deepEqual(playerOrder(['netease', custom, 'qq'], [custom]),
    ['netease', custom, 'qq', 'kugou', 'kuwo', 'qishui', 'spotify', 'apple', 'youtube']);
  assert.deepEqual(playerOrder(['netease', 'qq'], [custom]),
    ['netease', 'qq', 'kugou', 'kuwo', 'qishui', 'spotify', 'apple', 'youtube', custom]);
  assert.deepEqual(playerOrder([custom, 'netease', 'qq'], []),
    ['netease', 'qq', 'kugou', 'kuwo', 'qishui', 'spotify', 'apple', 'youtube']);
  assert.equal(matchPlayer('Spotify.exe')?.id, 'spotify');
  assert.equal(matchPlayer('SodaMusic.exe')?.id, 'qishui');
  assert.equal(matchPlayer('com.soda.music')?.id, 'qishui');
  assert.equal(matchPlayer('汽水音乐')?.id, 'qishui');
  assert.equal(matchPlayer('QishuiMusic.exe')?.id, 'qishui');
  assert.equal(matchPlayer('SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify')?.id, 'spotify');
  assert.equal(matchPlayer('AppleInc.AppleMusicWin_nzyj5cx40ttqa!App')?.id, 'apple');
  assert.equal(matchPlayer('AppleMusic.exe')?.id, 'apple');
  assert.equal(matchPlayer('com.github.th-ch.youtube-music')?.id, 'youtube');
  assert.equal(matchPlayer('YouTube Music.exe')?.id, 'youtube');
  assert.equal(matchPlayer('youtube-music-desktop-app.exe')?.id, 'youtube');
  // 浏览器 AUMID 不能被 YouTube Music 规则误吞。
  assert.equal(matchPlayer('Chrome'), null);
  assert.equal(matchPlayer('MSEdge'), null);
  // 通用识别：清单外的应用折算成 auto:<短名>，展示名取 exe 名或 MSIX 包名。
  assert.equal(autoPlayerId('VutronMusic.exe'), 'auto:vutronmusic');
  assert.equal(autoPlayerId('foo.bar.exe'), 'auto:foo-bar');
  assert.equal(isAutoPlayer('auto:foo'), true);
  assert.equal(isAutoPlayer('qq'), false);
  assert.equal(autoLabel('VutronMusic.exe'), 'VutronMusic');
  assert.equal(autoLabel('Microsoft.ZuneMusic_8wekyb3d8bbwe!Microsoft.ZuneMusic'), 'Microsoft.ZuneMusic');
  // 国际曲库标记不再靠枚举播放器 id。
  assert.equal(isInternationalPlayer('spotify'), true);
  assert.equal(isInternationalPlayer('apple'), true);
  assert.equal(isInternationalPlayer('youtube'), true);
  assert.equal(isInternationalPlayer('netease'), false);
  assert.equal(isInternationalPlayer('auto:foo'), false);
  assert.deepEqual(parseAutoBlacklist(' Foo.exe, auto:bar\nbaz；qux '), ['foo.exe', 'auto:bar', 'baz', 'qux']);
  assert.equal(isBlacklistedApp('VutronMusic.exe', ['vutronmusic']), true);
  assert.equal(isBlacklistedApp('VutronMusic.exe', ['auto:vutronmusic']), true);
  assert.equal(isBlacklistedApp('VutronMusic.exe', ['other']), false);
  // 默认黑名单用关键词覆盖不同发行版的会议/办公软件；关键词按完整片段匹配。
  assert.match(DEFAULT_AUTO_BLACKLIST, /teams/);
  assert.equal(isBlacklistedApp('MSTeams_8wekyb3d8bbwe!MSTeams', parseAutoBlacklist(DEFAULT_AUTO_BLACKLIST)), true);
  assert.equal(isBlacklistedApp('MSTeams_8wekyb3d8bbwe!MSTeams', ['teams']), false);
  assert.equal(isBlacklistedApp('Teams.exe', ['teams']), true);
  assert.equal(isBlacklistedApp('Zoom.exe', ['zoom']), true);
  // 关键词是其完整片段才命中；默认清单写的是完整产品名，缩写不会误伤也不会漏拦。
  assert.equal(isBlacklistedApp('wemeetapp.exe', ['wemeetapp']), true);
  assert.equal(isBlacklistedApp('wemeetapp.exe', ['wemeet']), false);
  // 不误伤包含关键词的其它产品。
  assert.equal(isBlacklistedApp('MyTeamsPlayer.exe', ['teams']), false);
  assert.equal(isBlacklistedApp('WeComic.exe', ['wecom']), false);
  // 默认黑名单只含会议/办公类，浏览器与编辑器不会被静默排除。
  const defaultsList = parseAutoBlacklist(DEFAULT_AUTO_BLACKLIST);
  assert.equal(isBlacklistedApp('msedge.exe', defaultsList), false);
  assert.equal(isBlacklistedApp('ByteDance.TraeCN_zp6j6v1nqm6jc!TraeCN', defaultsList), false);
  // 保存的播放器去重、保序，并折算成 auto:<短名>。
  assert.deepEqual(parseCustomPlayers(['foo.exe', ' FOO.exe ', '', null, 'bar.exe']), ['foo.exe', 'bar.exe']);
  assert.deepEqual(customPlayerIds(['foo.exe', 'bar.exe']), ['auto:foo', 'auto:bar']);
  assert.equal(matchPlayer('KuGou.exe')?.id, 'kugou');
  assert.equal(matchPlayer('KwMusic.exe')?.id, 'kuwo');
  assert.equal(matchPlayer('QQMusic.exe')?.id, 'qq');
  assert.equal(matchPlayer('chrome.exe'), null);
});

test('连接检查保存/取消保存未知播放器并解除同名黑名单', () => {
  const cfg = defaults();
  cfg.autoBlacklist = 'vutronmusic, msteams, teams';
  const world = new MusicWorld(cfg, patch => Object.assign(cfg, patch));
  (world as any).saveCustomPlayer('VutronMusic.exe');
  assert.deepEqual(cfg.customPlayers, ['VutronMusic.exe']);
  assert.equal(cfg.autoBlacklist, 'msteams, teams');
  assert.equal(cfg.playerPriority.at(-1), 'auto:vutronmusic');
  (world as any).saveCustomPlayer('VutronMusic.exe');
  assert.deepEqual(cfg.customPlayers, ['VutronMusic.exe']);
  (world as any).forgetCustomPlayer('VutronMusic.exe');
  assert.deepEqual(cfg.customPlayers, []);
  // 取消保存只清支持列表与优先级，不写黑名单。
  assert.ok(!cfg.playerPriority.includes('auto:vutronmusic'));
  assert.equal(cfg.playerPriority.length, 8);
  assert.equal(cfg.autoBlacklist, 'msteams, teams');
  // 回到普通未知播放器：没有已知项在播时，按通用识别照常参与。
  assert.equal(new TrackSelector().select(cfg.playerPriority, [{
    app: 'VutronMusic.exe', player: 'auto:vutronmusic', status: 'playing',
    title: '晴天', artist: '', album: '', timeline: false,
  }], [], {
    enabled: true, blacklist: parseAutoBlacklist(cfg.autoBlacklist), saved: customPlayerIds(cfg.customPlayers),
  })?.player, 'auto:vutronmusic');
  // 一键移出只删除能匹配到该应用的词，别的黑名单项保留。
  (world as any).unblockCustomPlayer('MSTeams_8wekyb3d8bbwe!MSTeams');
  assert.equal(cfg.autoBlacklist, 'teams');
});

test('设置里的播放器优先级包含已保存项，调整顺序后实际选择随之变化', async () => {
  const id = 'auto:vutronmusic';
  const cfg = {
    ...defaults(),
    customPlayers: ['VutronMusic.exe'],
    playerPriority: ['netease', 'qq', 'kugou', 'kuwo', 'qishui', 'spotify', 'apple', 'youtube', id],
  };
  const world = new MusicWorld(cfg, patch => Object.assign(cfg, patch));
  const web = world.webUi();
  const settings = await web.invoke!('settings', 'read', []) as any;
  const reader = settings.groups.find((group: any) => group.kind === 'reader');
  assert.deepEqual(reader.players.map((player: any) => player.id), ['netease', 'qq', 'kugou', 'kuwo', 'qishui', 'spotify', 'apple', 'youtube', id]);
  assert.equal(reader.players.at(-1).custom, true);
  assert.equal(reader.players.at(-1).app, 'VutronMusic.exe');
  // 通用识别默认关闭；缺字段的旧配置由 preflight 补成关闭。
  assert.equal(reader.fields.find((field: any) => field.key === 'autoDetect').value, false);

  const sessions = [
    { app: 'VutronMusic.exe', player: id, status: 'playing' as const, title: '晴天', artist: '', album: '', timeline: false },
    { app: 'cloudmusic.exe', player: 'netease', status: 'playing' as const, title: '晴天', artist: '', album: '', timeline: false },
  ];
  const pick = () => new TrackSelector().select(cfg.playerPriority, sessions, [], {
    enabled: true, blacklist: [], saved: customPlayerIds(cfg.customPlayers),
  })?.player;
  assert.equal(pick(), 'netease');
  // 把保存项拖到最前，选择结果立即跟着变。
  await web.invoke!('settings', 'save', [{ playerPriority: [id, 'netease', 'qq', 'kugou', 'kuwo', 'qishui', 'spotify', 'apple', 'youtube'] }]);
  assert.equal(cfg.playerPriority[0], id);
  assert.equal(pick(), id);
  // 官方项仍然一个不少，只调整相对顺序。
  await web.invoke!('settings', 'save', [{ playerPriority: ['qq'] }]);
  assert.deepEqual(cfg.playerPriority, ['qq', 'netease', 'kugou', 'kuwo', 'qishui', 'spotify', 'apple', 'youtube', id]);
});

test('连接检查：保存项持久化、去重，最多 20 个', () => {
  const cfg = defaults();
  const persisted: any[] = [];
  const world = new MusicWorld(cfg, patch => { persisted.push(patch); Object.assign(cfg, patch); });
  for (let i = 0; i < 20; i++) (world as any).saveCustomPlayer(`Player${i}.exe`);
  assert.equal(cfg.customPlayers.length, 20);
  assert.deepEqual(cfg.customPlayers.slice(0, 2), ['Player0.exe', 'Player1.exe']);
  // 重复保存不占新名额，也不报错。
  assert.doesNotThrow(() => (world as any).saveCustomPlayer('Player0.exe'));
  assert.equal(cfg.customPlayers.length, 20);
  assert.throws(() => (world as any).saveCustomPlayer('Overflow.exe'), /最多保存 20 个/);
  assert.equal(cfg.customPlayers.length, 20);
  // 新配置对象（模拟重启）仍能读回保存项。
  const restored = new MusicWorld({ ...cfg }, () => {});
  assert.deepEqual((restored as any).cfg.customPlayers, cfg.customPlayers);
  assert.deepEqual(customPlayerIds(cfg.customPlayers).slice(0, 1), ['auto:player0']);
  assert.ok(persisted.some(patch => Array.isArray(patch.customPlayers)));
});

test('连接检查：移出黑名单后该应用立即恢复参与选择', () => {
  const app = 'MyTeamsPlayer.exe';
  const cfg = { ...defaults(), autoBlacklist: 'myteamsplayer, zoom' };
  const world = new MusicWorld(cfg, patch => Object.assign(cfg, patch));
  const blocked = new TrackSelector().select(['netease', 'qq'], [
    { app, player: 'auto:myteamsplayer', status: 'playing', title: '晴天', artist: '', album: '', timeline: false },
  ], [], { enabled: true, blacklist: parseAutoBlacklist(cfg.autoBlacklist) });
  assert.equal(blocked, null);
  const result = (world as any).unblockCustomPlayer(app) as { autoBlacklist: string };
  assert.equal(result.autoBlacklist, 'zoom');
  const picked = new TrackSelector().select(['netease', 'qq'], [
    { app, player: 'auto:myteamsplayer', status: 'playing', title: '晴天', artist: '', album: '', timeline: false },
  ], [], { enabled: true, blacklist: parseAutoBlacklist(cfg.autoBlacklist) });
  assert.equal(picked?.player, 'auto:myteamsplayer');
});

test('重启后同一首还在放不会补一次开场评论，换歌后照常评论并更新标记', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'netease-world-resume-'));
  try {
    const t0 = Date.now();
    const world = new MusicWorld(defaults(), () => {}, undefined, {
      get: async () => ({ status: 'disabled' }),
      getArtist: async () => ({ status: 'unavailable' }),
    }, dir);
    (world as any).abort = new AbortController();
    const track: Track = { title: '晴天', artist: '周杰伦', album: '叶惠美', app: 'cloudmusic', player: 'netease', status: 'playing', method: 'smtc' };
    (world as any).rememberLastComment(track, t0 - 60_000);
    (world as any).readLastComment();
    const events: Array<Record<string, any>> = [];
    (world as any).host = { pushEvent: async (event: Record<string, any>) => { events.push(event); return { cursor: events.length }; } };
    (world as any).observe({ track });
    await (world as any).tick(t0 + 9000);
    assert.equal(events.length, 0);
    const next: Track = { ...track, title: '起风了', artist: '买辣椒也用券', album: '起风了' };
    (world as any).observe({ track: next });
    await (world as any).tick(Date.now() + 9000);
    assert.equal(events.length, 2);
    assert.equal(events[1].type, 'netease-music.comment_requested');
    assert.deepEqual(JSON.parse(await readFile(join(dir, 'last-comment.json'), 'utf8')).track,
      { title: '起风了', artist: '买辣椒也用券', album: '起风了' });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('配置分组只暴露官方播放器优先级与通用识别，功能标签不带平台名', () => {
  assert.equal(new Set(configGroups.map(group => group.id)).size, configGroups.length);
  assert.ok(configGroups.length >= 5);
  for (const group of configGroups) {
    assert.equal(group.owner, 'world:netease-music');
    assert.ok(group.schema.title);
    assert.ok(group.schema.description);
  }
  const descriptions = configGroups.map(group => group.schema.description).join(' ');
  assert.match(descriptions, /官方播放器按优先级读取/);
  assert.match(descriptions, /通用识别/);
  const props = Object.assign({}, ...configGroups.map(group => group.schema.properties)) as any;
  assert.equal(props['worlds.netease-music.commentReference'].title, '参考评论区（联网）');
  assert.doesNotMatch(props['worlds.netease-music.commentReference'].title, /网易云/);
  assert.doesNotMatch(props['worlds.netease-music.artistContext'].description, /网易云/);
  assert.doesNotMatch(props['worlds.netease-music.songContext'].description, /网易云/);
  assert.equal(props['worlds.netease-music.playerPriority'].type, 'array');
  assert.equal(props['worlds.netease-music.playerPriority']['x-hot'], false);
  assert.equal(props['worlds.netease-music.autoDetect'].type, 'boolean');
  assert.equal(props['worlds.netease-music.autoBlacklist'].type, 'string');
  assert.equal(props['worlds.netease-music.sessionPattern'], undefined);
  assert.equal(props['worlds.netease-music.windowFallbackProcess'], undefined);
});

test('音频陪听按开关、模型能力与已听范围决定是否附带切片', async () => {
  const calls: number[] = [];
  const clip = { bytes: new Uint8Array([82, 73, 70, 70]), mime: 'audio/wav' as const, name: 'clip.wav', seconds: 7,
    fallbackText: '最近 7 秒系统声音' };
  const hearing = {
    capture: async (seconds: number) => { calls.push(seconds); return clip; },
    stop: async () => {},
  };
  const host = (accepts: boolean) => ({ modelFacts: { accepts: (mime: string) => accepts && mime === 'audio/wav' } } as any);
  const track = { title: '晴天', artist: '周杰伦', album: '叶惠美', player: 'netease', app: 'cloudmusic.exe',
    status: 'playing', method: 'smtc', timeline: true, positionSeconds: 60 } as any;
  const on = new MusicWorld({ ...defaults(), audioHearing: true, audioClipSeconds: 7 },
    () => {}, undefined, undefined, '', hearing);
  const opening = await (on as any).audioBlobs(false, host(true), track);
  assert.equal(opening.blobs.length, 1);
  assert.equal(opening.blobs[0].mime, 'audio/wav');
  assert.equal(opening.blobs[0].bytes.length, 4);
  assert.deepEqual(calls, [7]);
  assert.deepEqual(opening.meta, { seconds: 7, from: 53, to: 60, estimated: false, heardBefore: [] });
  // 同一段已经听过：不重复采集，事件里只标记 already-heard。
  const again = await (on as any).audioBlobs(false, host(true), track);
  assert.equal(again.blobs.length, 0);
  assert.equal(again.meta.skipped, 'already-heard');
  assert.deepEqual(calls, [7]);
  // 分段默认不带音频；端点不接受音频时说明原因，不静默失败。
  assert.equal((await (on as any).audioBlobs(true, host(true), track)).blobs.length, 0);
  const noAudio = await (on as any).audioBlobs(false, host(false), track);
  assert.equal(noAudio.blobs.length, 0);
  assert.equal(noAudio.meta.skipped, 'model-no-audio');
  assert.deepEqual(calls, [7]);
  // 打开分段音频后才带，并带上之前听过的区间。
  const segmented = new MusicWorld({ ...defaults(), audioHearing: true, audioSegments: true },
    () => {}, undefined, undefined, '', hearing);
  const first = await (segmented as any).audioBlobs(false, host(true), track);
  assert.equal(first.blobs.length, 1);
  assert.equal(first.meta.seconds, 7);
  assert.deepEqual({ from: first.meta.from, to: first.meta.to }, { from: 50, to: 57 });
  const later = { ...track, positionSeconds: 100 };
  const second = await (segmented as any).audioBlobs(true, host(true), later);
  assert.equal(second.blobs.length, 1);
  assert.deepEqual(second.meta.heardBefore, [{ from: 50, to: 57 }]);
  assert.equal(second.meta.from, 90);
  // 总开关关闭时一律不采集。
  const off = new MusicWorld(defaults(), () => {}, undefined, undefined, '', hearing);
  assert.equal((await (off as any).audioBlobs(false, host(true), track)).blobs.length, 0);
  // 切片长度限制在 5–30 秒。
  assert.equal(audioLimits({ ...defaults(), audioClipSeconds: 99 }).seconds, 30);
  assert.equal(audioLimits({ ...defaults(), audioClipSeconds: 1 }).seconds, 5);
});

test('按需听音：主模型能听就直接附音频，关闭时给出说明', async () => {
  const calls: number[] = [];
  const clip = { bytes: new Uint8Array([82, 73, 70, 70]), mime: 'audio/wav' as const, name: 'clip.wav', seconds: 7,
    fallbackText: '最近 7 秒系统声音' };
  const hearing = { capture: async (seconds: number) => { calls.push(seconds); return clip; }, warm: () => {}, stop: async () => {} };
  const world = new MusicWorld({ ...defaults(), audioHearing: true, audioClipSeconds: 7 },
    () => {}, undefined, undefined, '', hearing);
  (world as any).host = { modelFacts: { accepts: (mime: string) => mime === 'audio/wav' } };
  (world as any).state.current = { title: '晴天', artist: '周杰伦', album: '叶惠美', player: 'netease',
    app: 'cloudmusic.exe', status: 'playing', method: 'smtc' };
  const tool = world.tools().find(item => item.name === 'music_listen');
  assert.ok(tool);
  const out = await tool!.handler({ mode: 'recent' }, {} as any);
  assert.equal(typeof out, 'object');
  if (typeof out !== 'string') {
    assert.equal(out.blobs?.length, 1);
    const blob = out.blobs?.[0];
    assert.ok(blob && 'mime' in blob);
    if (blob && 'mime' in blob) assert.equal(blob.mime, 'audio/wav');
    assert.match(out.text, /7 秒/);
  }
  assert.deepEqual(calls, [7]);
  const off = new MusicWorld(defaults(), () => {}, undefined, undefined, '', hearing);
  const offTool = off.tools().find(item => item.name === 'music_listen')!;
  const disabled = JSON.parse(await offTool.handler({}, {} as any) as string);
  assert.equal(disabled.status, 'disabled');
});

test('按需听音：主模型不能听时交给外部模型', async () => {
  const server = createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      res.setHeader('content-type', 'text/event-stream');
      const text = JSON.stringify({ summary: '按需听到钢琴', instruments: ['钢琴'], voices: [], speech: '', tonic: 'C 大调', tempo: '慢' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`);
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as { port: number }).port;
  const calls: number[] = [];
  const clip = { bytes: new Uint8Array([1, 2, 3]), mime: 'audio/wav' as const, name: 'clip.wav', seconds: 7,
    fallbackText: '最近 7 秒系统声音' };
  const hearing = { capture: async (seconds: number) => { calls.push(seconds); return clip; }, warm: () => {}, stop: async () => {} };
  try {
    const world = new MusicWorld({
      ...defaults(), hearingModel: true, hearingBaseUrl: `http://127.0.0.1:${port}/v1`,
      hearingModelName: 'm', hearingDetail: 'brief',
    }, () => {}, undefined, undefined, '', hearing, { getKey: () => 'k', storeKey: () => {} });
    (world as any).host = { modelFacts: { accepts: () => false } };
    (world as any).state.current = { title: '晴天', artist: '周杰伦', album: '叶惠美', player: 'netease',
      app: 'cloudmusic.exe', status: 'playing', method: 'smtc' };
    const tool = world.tools().find(item => item.name === 'music_listen')!;
    const out = JSON.parse(await tool.handler({ mode: 'recent', seconds: 5 }, {} as any) as string);
    assert.equal(out.status, 'ok');
    assert.equal(out.style, 'brief');
    assert.equal(out.seconds, 7);
    assert.equal(out.hearing.summary, '按需听到钢琴');
    assert.deepEqual(calls, [5]);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

test('未保存的播放器不能按需听音，也不附带自动音频', async () => {
  const calls: number[] = [];
  const clip = { bytes: new Uint8Array([1]), mime: 'audio/wav' as const, name: 'clip.wav', seconds: 7,
    fallbackText: '最近 7 秒系统声音' };
  const hearing = { capture: async (seconds: number) => { calls.push(seconds); return clip; }, warm: () => {}, stop: async () => {} };
  const host = { modelFacts: { accepts: () => true }, pushEvent: async () => ({ cursor: 1 }) } as any;
  const track = { title: '视频 A', artist: '', album: '', player: 'auto:chrome', app: 'chrome.exe',
    status: 'playing', method: 'smtc' } as any;
  const world = new MusicWorld({ ...defaults(), audioHearing: true }, () => {}, undefined, undefined, '', hearing);
  (world as any).host = host;
  (world as any).state.current = track;
  const tool = world.tools().find(item => item.name === 'music_listen')!;
  const out = JSON.parse(await tool.handler({ mode: 'recent' }, {} as any) as string);
  assert.equal(out.status, 'unavailable');
  assert.match(out.reason, /白名单/);
  const auto = await (world as any).audioBlobs(false, host, track);
  assert.equal(auto.blobs.length, 0);
  assert.equal(auto.meta.skipped, 'unsaved-source');
  assert.deepEqual(calls, []);
  // 保存到白名单后，同一个应用可以听。
  const saved = new MusicWorld({ ...defaults(), audioHearing: true, customPlayers: ['chrome.exe'] },
    () => {}, undefined, undefined, '', hearing);
  (saved as any).host = host;
  (saved as any).state.current = track;
  const savedTool = saved.tools().find(item => item.name === 'music_listen')!;
  const ok = await savedTool.handler({ mode: 'recent' }, {} as any);
  assert.equal(typeof ok, 'object');
  assert.deepEqual(calls, [10]);
});

test('会话式听音按次数推送分段，换歌自动停止，未开启时明确拒绝', async () => {
  const clip = { bytes: new Uint8Array([82, 73, 70, 70]), mime: 'audio/wav' as const, name: 'clip.wav', seconds: 5,
    fallbackText: '最近 5 秒系统声音' };
  const calls: number[] = [];
  const hearing = { capture: async (seconds: number) => { calls.push(seconds); return clip; }, warm: () => {}, stop: async () => {} };
  const events: any[] = [];
  const host = {
    modelFacts: { accepts: (mime: string) => mime === 'audio/wav' },
    pushEvent: async (event: any) => { events.push(event); return { cursor: events.length }; },
  } as any;
  const track = { title: '晴天', artist: '周杰伦', album: '叶惠美', player: 'netease', app: 'cloudmusic.exe',
    status: 'playing', method: 'smtc', timeline: true, positionSeconds: 60 } as any;
  const world = new MusicWorld({ ...defaults(), audioHearing: true, listenSession: true }, () => {},
    undefined, undefined, '', hearing);
  (world as any).host = host;
  (world as any).state.current = track;
  const tool = world.tools().find(item => item.name === 'music_listen_session')!;
  const started = JSON.parse(await tool.handler({ action: 'start', intervalSeconds: 5, chunkSeconds: 5, count: 2 }, {} as any) as string);
  assert.equal(started.status, 'started');
  assert.equal(started.scope, 'track');
  assert.equal((world as any).listenRun.remaining, 2);
  // 不到间隔不采集。
  assert.equal(events.length, 0);
  (world as any).listenRun.nextAt = 0;
  await (world as any).runListenSession();
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'netease-music.listen_chunk');
  assert.equal(events[0].blobs?.length, 1);
  assert.match(events[0].text, /第 1 段/);
  (world as any).listenRun.nextAt = 0;
  await (world as any).runListenSession();
  assert.equal(events.filter((event: any) => event.type === 'netease-music.listen_chunk').length, 2);
  const ended = events.find((event: any) => event.type === 'netease-music.listen_session_ended');
  assert.ok(ended);
  assert.equal(ended.meta.listen.reason, 'count');
  assert.equal((world as any).listenRun, undefined);
  assert.deepEqual(calls, [5, 5]);
  // 换歌即使还没到下一轮也会停止。
  (world as any).state.current = track;
  const again = JSON.parse(await tool.handler({ action: 'start', intervalSeconds: 5 }, {} as any) as string);
  assert.equal(again.status, 'started');
  (world as any).state.current = { ...track, title: '七里香' };
  (world as any).listenRun.nextAt = 0;
  await (world as any).runListenSession();
  assert.equal((world as any).listenRun, undefined);
  const trackEnded = events.filter((event: any) => event.type === 'netease-music.listen_session_ended').at(-1);
  assert.equal(trackEnded.meta.listen.reason, 'track-changed');
  // 开关关闭时明确说明，不启动。
  const off = new MusicWorld({ ...defaults(), audioHearing: true, listenSession: false }, () => {},
    undefined, undefined, '', hearing);
  (off as any).host = host;
  const offTool = off.tools().find(item => item.name === 'music_listen_session')!;
  const disabled = JSON.parse(await offTool.handler({ action: 'start' }, {} as any) as string);
  assert.equal(disabled.status, 'disabled');
  assert.match(disabled.reason, /允许会话式听音/);
});

test('会话式听音跟随视频标题变化', async () => {
  const videos = [{ app: 'chrome.exe', title: '上下集：第一集', status: 'playing' as const }];
  const reader = {
    start: () => {}, stop: async () => {},
    diagnostics: () => ({
      running: true, updatedAt: null, sessions: [], windows: [], videos,
      selection: null, selector: {}, invalidPlayers: [], error: '',
    }),
  } as any;
  const clip = { bytes: new Uint8Array([1]), mime: 'audio/wav' as const, name: 'clip.wav', seconds: 5,
    fallbackText: '最近 5 秒系统声音' };
  const hearing = { capture: async () => clip, warm: () => {}, stop: async () => {} };
  const host = {
    modelFacts: { accepts: (mime: string) => mime === 'audio/wav' },
    pushEvent: async () => ({ cursor: 1 }),
  } as any;
  const world = new MusicWorld({ ...defaults(), audioHearing: true, listenSession: true, customPlayers: ['chrome.exe'] },
    () => {}, reader, undefined, '', hearing);
  (world as any).host = host;
  const tool = world.tools().find(item => item.name === 'music_listen_session')!;
  const started = JSON.parse(await tool.handler({ action: 'start', scope: 'video', intervalSeconds: 5 }, {} as any) as string);
  assert.equal(started.status, 'started');
  assert.equal(started.scope, 'video');
  videos[0] = { app: 'chrome.exe', title: '上下集：第二集', status: 'playing' };
  (world as any).listenRun.nextAt = 0;
  await (world as any).runListenSession();
  // 标题刚变先观察 5 秒；持续不一致才结束。
  assert.ok((world as any).listenRun);
  (world as any).listenRun.videoMismatchAt = Date.now() - 6000;
  await (world as any).runListenSession();
  assert.equal((world as any).listenRun, undefined);
});

test('设置页可拉取外部听歌模型并发送测试音，失败原因留在当前状态', async () => {
  const server = createServer((req, res) => {
    if (req.url === '/v1/models' && req.headers.authorization === 'Bearer good') {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ data: [{ id: 'qwen-omni-turbo' }, { id: 'other' }] }));
      return;
    }
    if (req.url === '/v1/chat/completions' && req.headers.authorization === 'Bearer good') {
      res.setHeader('content-type', 'text/event-stream');
      const text = JSON.stringify({ summary: '一段测试音', instruments: [], voices: [], speech: '', tonic: '不明确', tempo: '不明确' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`);
      res.end('data: [DONE]\n\n');
      return;
    }
    res.statusCode = 401;
    res.end('bad key');
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as { port: number }).port;
  const base = `http://127.0.0.1:${port}/v1`;
  try {
    const cfg = defaults();
    const world = new MusicWorld(cfg, patch => Object.assign(cfg, patch), undefined, undefined, undefined, undefined,
      { getKey: () => 'good', storeKey: () => {} });
    const web = world.webUi();
    const models = await web.invoke!('settings', 'hearing-models', [base, 'qwen-omni-turbo', '']) as any;
    assert.equal(models.status, 'ok');
    assert.equal(models.matched, true);
    assert.deepEqual(models.models, ['qwen-omni-turbo', 'other']);
    const probe = await web.invoke!('settings', 'hearing-probe', [base, 'qwen-omni-turbo', '']) as any;
    assert.equal(probe.status, 'ok');
    assert.equal(probe.mode, 'standard');
    assert.equal(probe.answer.summary, '一段测试音');
    const brief = await web.invoke!('settings', 'hearing-probe', [base, 'qwen-omni-turbo', '', 'brief']) as any;
    assert.equal(brief.status, 'ok');
    assert.equal(brief.mode, 'brief');
    const failed = await web.invoke!('settings', 'hearing-probe', [base, 'qwen-omni-turbo', 'bad']) as any;
    assert.equal(failed.status, 'error');
    const settings = await web.invoke!('settings', 'read', []) as any;
    const hearing = settings.groups.find((group: any) => group.kind === 'hearing');
    const status = hearing.fields.find((field: any) => field.key === 'audioStatus').value;
    assert.match(status, /上次外部听歌失败：HTTP 401/);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
