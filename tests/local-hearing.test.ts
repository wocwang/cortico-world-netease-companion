import test from 'node:test';
import assert from 'node:assert/strict';
import { closeSync, ftruncateSync, mkdirSync, mkdtempSync, openSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { defaults, localHearingLimits, normalizeConfigPatch } from '../src/config.ts';
import { LOCAL_MODEL_MIRRORS, LocalHearingManager, modelFiles, modelFileUrl, modelTotalBytes } from '../src/local-hearing.ts';
import { CED_LABEL_ZH, LOCAL_CLAP_LABELS, clapPrompts, mergeLocalTags } from '../src/local-tags.ts';
import { MusicWorld } from '../src/world.ts';

function touchSparse(file: string, size: number): void {
  mkdirSync(dirname(file), { recursive: true });
  const fd = openSync(file, 'w');
  try { ftruncateSync(fd, size); } finally { closeSync(fd); }
}

test('localHearingLimits：默认关闭，引擎、阈值、卸载秒数归一化', () => {
  const base = defaults();
  const def = localHearingLimits(base);
  assert.equal(def.engine, 'off');
  assert.deepEqual(def.engines, []);
  assert.equal(def.threshold, 0.2);
  assert.equal(def.idleSeconds, 180);
  assert.equal(def.preload, false);
  assert.equal('mirror' in def, false);
  assert.deepEqual(localHearingLimits({ ...base, localHearing: 'both' }).engines, ['ced', 'clap']);
  assert.deepEqual(localHearingLimits({ ...base, localHearing: 'ced' }).engines, ['ced']);
  const odd = localHearingLimits({ ...base, localHearing: 'nope' as any, localHearingThreshold: 9, localHearingIdleSeconds: -5 });
  assert.equal(odd.engine, 'off');
  assert.equal(odd.threshold, 0.95);
  assert.equal(odd.idleSeconds, 0);
});

test('设置补丁接受本机听音字段并按范围校验；镜像不再是配置项', () => {
  const patch = normalizeConfigPatch({
    localHearing: 'clap', localHearingThreshold: 0.35, localHearingIdleSeconds: 300,
    localHearingPreload: true,
  });
  assert.deepEqual(patch, {
    localHearing: 'clap', localHearingThreshold: 0.35, localHearingIdleSeconds: 300,
    localHearingPreload: true,
  });
  assert.deepEqual(normalizeConfigPatch({ localHearingMirror: 'https://example.com' }), {});
  assert.throws(() => normalizeConfigPatch({ localHearing: 'all' }), /不是有效选项/);
  assert.throws(() => normalizeConfigPatch({ localHearingThreshold: 0.01 }), /不能小于/);
  assert.throws(() => normalizeConfigPatch({ localHearingIdleSeconds: 9999 }), /不能大于/);
});

test('本机标签词表与合并：阈值过滤、中文映射、每源最多 6 个', () => {
  const prompts = clapPrompts();
  assert.equal(new Set(prompts).size, prompts.length);
  assert.ok(prompts.length >= 60);
  assert.equal(LOCAL_CLAP_LABELS.every(item => item.prompt && item.label && item.group), true);
  assert.equal(CED_LABEL_ZH['Piano'], '钢琴');
  const tags = mergeLocalTags(
    [
      { name: 'Music', score: 0.9 }, { name: 'Piano', score: 0.5 }, { name: 'Unknown Thing', score: 0.3 },
      { name: 'Low', score: 0.1 },
    ],
    [
      { name: 'pop music', score: 0.25 }, { name: 'female vocal', score: 0.6 }, { name: 'not classified', score: 0.22 },
    ],
    0.2,
  );
  assert.deepEqual(tags.map(tag => [tag.source, tag.label, tag.score]), [
    ['ced', '音乐', 0.9], ['clap', '女声', 0.6], ['ced', '钢琴', 0.5], ['ced', 'Unknown Thing', 0.3],
    ['clap', '流行', 0.25], ['clap', 'not classified', 0.22],
  ]);
  assert.equal(mergeLocalTags(undefined, undefined, 0.2).length, 0);
  // 每个来源最多保留 6 个。
  const many = Array.from({ length: 10 }, (_, i) => ({ name: `ced-${i}`, score: 0.9 - i * 0.01 }));
  const capped = mergeLocalTags(many, [], 0.05);
  assert.equal(capped.filter(tag => tag.source === 'ced').length, 6);
});

test('模型清单：CED-small 与 CLAP 的文件与大小固定', () => {
  const ced = modelFiles('ced');
  assert.deepEqual(ced.map(file => file.path), ['ced-small/model.int8.onnx', 'ced-small/class_labels_indices.csv']);
  assert.equal(modelTotalBytes('ced'), 22626947 + 14675);
  const clap = modelFiles('clap');
  assert.equal(clap.length, 5);
  assert.ok(clap.some(file => file.path === 'clap/Xenova/clap-htsat-unfused/onnx/model_quantized.onnx'));
  assert.equal(clap.reduce((sum, file) => sum + file.size, 0), modelTotalBytes('clap'));
  assert.ok(modelTotalBytes('clap') > 160_000_000);
});

test('下载地址：默认镜像顺序与自建模板占位符', () => {
  assert.deepEqual([...LOCAL_MODEL_MIRRORS], ['https://hf-mirror.com', 'https://huggingface.co']);
  const file = modelFiles('ced')[0];
  assert.equal(modelFileUrl(file, 'https://hf-mirror.com/'),
    'https://hf-mirror.com/k2-fsa/sherpa-onnx-ced-small-audio-tagging-2024-04-19/resolve/main/model.int8.onnx');
  assert.equal(modelFileUrl(file, ''),
    'https://huggingface.co/k2-fsa/sherpa-onnx-ced-small-audio-tagging-2024-04-19/resolve/main/model.int8.onnx');
  assert.equal(modelFileUrl(file, 'https://my.mirror/{repo}/{file}'),
    'https://my.mirror/k2-fsa/sherpa-onnx-ced-small-audio-tagging-2024-04-19/model.int8.onnx');
  assert.equal(modelFileUrl(file, 'https://my.mirror/{repo}/raw/{revision}/{file}'),
    'https://my.mirror/k2-fsa/sherpa-onnx-ced-small-audio-tagging-2024-04-19/raw/main/model.int8.onnx');
});

test('模型状态与删除：只认完整文件，删除只清对应引擎（不触发下载）', () => {
  const root = mkdtempSync(join(tmpdir(), 'netease-local-test-'));
  try {
    const cfg = { ...defaults(), localHearing: 'ced' as const };
    const manager = new LocalHearingManager(root, () => cfg);
    assert.equal(manager.installed('ced'), false);
    assert.equal(manager.installed('clap'), false);
    assert.deepEqual(manager.availableEngines(), []);
    assert.deepEqual(manager.missingEngines(), ['ced']);
    // 缺一个文件或大小不足都不算就绪。
    touchSparse(join(manager.modelRoot(), 'ced-small/model.int8.onnx'), 22626947);
    assert.equal(manager.installed('ced'), false);
    touchSparse(join(manager.modelRoot(), 'ced-small/class_labels_indices.csv'), 14675);
    assert.equal(manager.installed('ced'), true);
    assert.deepEqual(manager.availableEngines(), ['ced']);
    assert.deepEqual(manager.missingEngines(), []);
    const status = manager.status();
    assert.equal(status.engines.ced.installed, true);
    assert.equal(status.engines.ced.bytes, 22626947 + 14675);
    assert.equal(status.engines.ced.downloading, false);
    assert.equal(status.worker, false);
    const deleted = manager.deleteModel('ced');
    assert.equal(deleted.installed, false);
    assert.equal(deleted.bytes, 0);
    assert.deepEqual(manager.missingEngines(), ['ced']);
    manager.stop();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('未下载模型时：陪听跳过并说明，设置页状态/删除/下载校验可用', async () => {
  const root = mkdtempSync(join(tmpdir(), 'netease-local-world-'));
  try {
    const cfg = { ...defaults(), localHearing: 'ced' as const };
    const world = new MusicWorld(cfg, patch => Object.assign(cfg, patch), undefined, undefined, root);
    const web = world.webUi();
    const status = await web.invoke!('settings', 'local-status', []) as any;
    assert.equal(status.status, 'ok');
    assert.equal(status.engine, 'ced');
    assert.equal(status.engines.ced.installed, false);
    assert.deepEqual(status.missing, ['ced']);
    assert.deepEqual(status.ready, []);
    const bad = await web.invoke!('settings', 'local-download', ['nope']) as any;
    assert.equal(bad.status, 'error');
    const removed = await web.invoke!('settings', 'local-delete', ['ced']) as any;
    assert.equal(removed.status, 'ok');
    assert.equal(removed.state.installed, false);
    const probe = await web.invoke!('settings', 'local-probe', []) as any;
    assert.equal(probe.status, 'error');

    const track = { title: '晴天', artist: '周杰伦', album: '叶惠美', player: 'netease', app: 'cloudmusic.exe',
      status: 'playing', method: 'smtc', timeline: true, positionSeconds: 60 } as any;
    const host = { modelFacts: { accepts: () => false } } as any;
    const skipping = await (world as any).audioBlobs(false, host, track);
    assert.equal(skipping.blobs.length, 0);
    assert.equal(skipping.meta.skipped, 'local-model-missing');
    assert.match((world as any).lastAudio, /本机听音模型未下载/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
