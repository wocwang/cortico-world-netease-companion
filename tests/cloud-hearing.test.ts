import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { analyzeClip, buildHearingRequest, listHearingModels, parseHearingAnswer, probeToneWav } from '../src/cloud-hearing.ts';

test('外部听歌模型请求保持 OpenAI 兼容的音频消息形状', () => {
  const { url, body } = buildHearingRequest({
    base: 'https://example.com/v1/', model: 'qwen-omni-turbo', wavBase64: 'abc', seconds: 8,
  });
  assert.equal(url, 'https://example.com/v1/chat/completions');
  assert.equal(body.model, 'qwen-omni-turbo');
  assert.equal(body.stream, true);
  assert.deepEqual(body.modalities, ['text']);
  const messages = body.messages as any[];
  const content = messages[1].content as any[];
  assert.equal(content[0].type, 'input_audio');
  assert.equal(content[0].input_audio.data, 'data:audio/wav;base64,abc');
  assert.equal(content[0].input_audio.format, 'wav');
  assert.match(content[1].text, /8 秒/);
  const omni = buildHearingRequest({
    base: 'https://example.com/v1', model: 'qwen3.8-omni-flash', wavBase64: 'abc', seconds: 8,
  });
  assert.equal((omni.body as any).enable_thinking, false);
  const turbo = buildHearingRequest({
    base: 'https://example.com/v1', model: 'qwen-omni-turbo', wavBase64: 'abc', seconds: 8,
  });
  assert.equal('enable_thinking' in turbo.body, false);
});

test('外部听歌模型回答支持代码块和多余解释，缺 summary 视为无效', () => {
  const answer = parseHearingAnswer(
    '```json\n{"summary":"钢琴与弦乐为主","instruments":["钢琴","弦乐"],"voices":["钢琴"],"speech":"","tonic":"C 大调","tempo":"慢"}\n```',
    'qwen-omni-turbo',
  );
  assert.deepEqual(answer, {
    summary: '钢琴与弦乐为主', instruments: ['钢琴', '弦乐'], voices: ['钢琴'], speech: '',
    tonic: 'C 大调', tempo: '慢', model: 'qwen-omni-turbo',
  });
  assert.equal(parseHearingAnswer('{"instruments":["钢琴"]}', 'x'), null);
  assert.equal(parseHearingAnswer('不是 JSON', 'x'), null);
});

test('测试音是合法的单声道 16 kHz WAV，时长与声明一致', () => {
  const tone = probeToneWav(1.5);
  const view = new DataView(tone.bytes.buffer, tone.bytes.byteOffset, tone.bytes.byteLength);
  const text = (offset: number, length: number) => String.fromCharCode(...tone.bytes.slice(offset, offset + length));
  assert.equal(text(0, 4), 'RIFF');
  assert.equal(text(8, 4), 'WAVE');
  assert.equal(text(12, 4), 'fmt ');
  assert.equal(view.getUint16(20, true), 1);
  assert.equal(view.getUint16(22, true), 1);
  assert.equal(view.getUint32(24, true), 16_000);
  assert.equal(view.getUint16(34, true), 16);
  assert.equal(view.getUint32(40, true), tone.bytes.length - 44);
  assert.equal(tone.seconds, 1.5);
  assert.ok(tone.bytes.length > 44);
});

test('拉取模型列表兼容 OpenAI 形状，并对鉴权失败给出明确错误', async () => {
  const server = createServer((req, res) => {
    if (req.url === '/v1/models' && req.headers.authorization === 'Bearer good') {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ data: [{ id: 'qwen-omni-turbo' }, { id: 'other' }, { id: 'qwen-omni-turbo' }] }));
      return;
    }
    res.statusCode = 401;
    res.end('bad key');
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as { port: number }).port;
  try {
    const ok = await listHearingModels({ base: `http://127.0.0.1:${port}/v1`, key: 'good' });
    assert.equal(ok.ok, true);
    if (ok.ok) assert.deepEqual(ok.models, ['qwen-omni-turbo', 'other']);
    const bad = await listHearingModels({ base: `http://127.0.0.1:${port}/v1`, key: 'bad' });
    assert.equal(bad.ok, false);
    if (!bad.ok) assert.match(bad.error, /401/);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

test('外部听歌提示词档位：简略更短、专业更细、原样只发音频', () => {
  const request = (style: 'brief' | 'standard' | 'professional' | 'raw') => buildHearingRequest({
    base: 'https://example.com/v1', model: 'm', wavBase64: 'abc', seconds: 8, style,
  }).body.messages as any[];
  const brief = request('brief');
  assert.match(brief[0].content[0].text, /40/);
  assert.match(brief[1].content[1].text, /instruments":\[\]/);
  const professional = request('professional');
  assert.match(professional[0].content[0].text, /录音质感/);
  assert.match(professional[1].content[1].text, /最多 5 个/);
  const raw = request('raw');
  assert.equal(raw.length, 1);
  assert.equal(raw[0].content.length, 1);
  assert.equal(raw[0].content[0].type, 'input_audio');
});

test('原样档接受纯文本描述并截断，其他档位仍只认 JSON', () => {
  const prose = '这是一段' + '很长的环境声描述，'.repeat(40);
  assert.equal(parseHearingAnswer(prose, 'm'), null);
  const raw = parseHearingAnswer(prose, 'm', 'raw');
  assert.ok(raw);
  if (raw) {
    assert.equal(raw.summary.length, 300);
    assert.deepEqual(raw.instruments, []);
    assert.equal(raw.model, 'm');
  }
  const brief = parseHearingAnswer('{"summary":"' + '长'.repeat(100) + '"}', 'm', 'brief');
  assert.equal(brief?.summary.length, 60);
});

test('外部听歌模型走通 SSE 增量并在非 2xx 时降级', async () => {
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      if (req.url === '/bad/chat/completions') {
        res.statusCode = 401;
        res.end('bad key');
        return;
      }
      assert.match(body, /"input_audio"/);
      res.setHeader('content-type', 'text/event-stream');
      const parts = ['{"summary":"钢琴与', '弦乐为主","instruments":["钢琴"],"voices":["钢琴"],"speech":"","tonic":"","tempo":"慢"}'];
      for (const part of parts)
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: part } }] })}\n\n`);
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as { port: number }).port;
  try {
    const ok = await analyzeClip(new Uint8Array([1, 2, 3]), 8,
      { base: `http://127.0.0.1:${port}/v1`, model: 'm', key: 'k' });
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.equal(ok.answer.summary, '钢琴与弦乐为主');
      assert.deepEqual(ok.answer.instruments, ['钢琴']);
      assert.equal(ok.answer.tempo, '慢');
    }
    const bad = await analyzeClip(new Uint8Array([1]), 8,
      { base: `http://127.0.0.1:${port}/bad`, model: 'm', key: 'k' });
    assert.equal(bad.ok, false);
    if (!bad.ok) assert.match(bad.error, /401/);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

test('原样档把纯文本回答装进 summary，且请求不带提示词', async () => {
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      const parsed = JSON.parse(body) as { messages: any[] };
      assert.equal(parsed.messages.length, 1);
      assert.equal(parsed.messages[0].content.length, 1);
      res.setHeader('content-type', 'text/event-stream');
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: '一段自由描述，带环境声和人声。' } }] })}\n\n`);
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as { port: number }).port;
  try {
    const result = await analyzeClip(new Uint8Array([1, 2]), 1.5,
      { base: `http://127.0.0.1:${port}/v1`, model: 'captioner', key: 'k', style: 'raw' });
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.answer.summary, '一段自由描述，带环境声和人声。');
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
