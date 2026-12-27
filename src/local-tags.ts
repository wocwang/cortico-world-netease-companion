/**
 * 本机听音标签的词表与合并逻辑。
 * CED-small 输出 AudioSet 固定类别；CLAP 用预设英文 prompt 做零样本分类。
 * 这里只放纯函数，模型推理在 local-hearing-worker.mjs 里。
 */

export type LocalTagSource = 'ced' | 'clap';

export interface LocalTag {
  source: LocalTagSource;
  /** 模型原名（AudioSet 英文类名或 CLAP 的英文 prompt）。 */
  name: string;
  /** 给提示词看的中文标签；没有翻译时与 name 相同。 */
  label: string;
  score: number;
  /** CLAP 的标签分组；CED 留空。 */
  group?: 'genre' | 'mood' | 'vocal' | 'instrument' | 'scene';
}

export interface LocalTagResult {
  status: 'ok';
  tags: LocalTag[];
  ms: number;
  engine: string;
}

export type LocalTagOutcome =
  | LocalTagResult
  | { status: 'skipped'; reason: 'model-not-downloaded' | 'disabled' | 'failed'; error?: string };

/** 常见 AudioSet 类别到中文的映射；未列出的类别直接保留英文原名。 */
export const CED_LABEL_ZH: Readonly<Record<string, string>> = {
  'Music': '音乐',
  'Musical instrument': '乐器',
  'Singing': '演唱',
  'Vocal music': '声乐',
  'A capella': '无伴奏合唱',
  'Choir': '合唱',
  'Female singing': '女声演唱',
  'Male singing': '男声演唱',
  'Child singing': '童声演唱',
  'Song': '歌曲',
  'Pop music': '流行音乐',
  'Rock music': '摇滚',
  'Electronic music': '电子音乐',
  'Hip hop music': '嘻哈',
  'Jazz': '爵士',
  'Classical music': '古典音乐',
  'Folk music': '民谣',
  'Country': '乡村音乐',
  'Heavy metal': '重金属',
  'Punk rock': '朋克',
  'Reggae': '雷鬼',
  'Blues': '布鲁斯',
  'Soul music': '灵魂乐',
  'Funk': '放克',
  'Disco': '迪斯科',
  'Gospel music': '福音音乐',
  'Latin music': '拉丁音乐',
  'Ambient music': '氛围音乐',
  'Dance music': '舞曲',
  'Electronic dance music': '电子舞曲',
  'Techno': '科技舞曲',
  'Dubstep': '达步',
  'Drum and bass': '鼓打贝斯',
  'House music': '浩室',
  'Swing music': '摇摆乐',
  'Bluegrass': '蓝草',
  'Salsa music': '萨尔萨',
  'Flamenco': '弗拉门戈',
  'Opera': '歌剧',
  'Synthesizer': '合成器',
  'Piano': '钢琴',
  'Electric piano': '电钢琴',
  'Keyboard (musical)': '键盘',
  'Guitar': '吉他',
  'Acoustic guitar': '木吉他',
  'Electric guitar': '电吉他',
  'Bass guitar': '贝斯',
  'String section': '弦乐',
  'Violin, fiddle': '小提琴',
  'Cello': '大提琴',
  'Double bass': '低音提琴',
  'Trumpet': '小号',
  'Trombone': '长号',
  'French horn': '圆号',
  'Saxophone': '萨克斯',
  'Flute': '长笛',
  'Clarinet': '单簧管',
  'Organ': '管风琴',
  'Harmonica': '口琴',
  'Drum': '鼓',
  'Snare drum': '军鼓',
  'Hi-hat': '踩镲',
  'Cymbal': '镲',
  'Percussion': '打击乐',
  'Tambourine': '铃鼓',
  'Ukulele': '尤克里里',
  'Harp': '竖琴',
  'Marimba, xylophone': '马林巴／木琴',
  'Speech': '说话',
  'Male speech, man speaking': '男声说话',
  'Female speech, woman speaking': '女声说话',
  'Child speech, kid speaking': '儿童说话',
  'Conversation': '交谈',
  'Laughter': '笑声',
  'Giggle': '咯咯笑',
  'Applause': '掌声',
  'Clapping': '拍手',
  'Cheering': '欢呼',
  'Crowd': '人群',
  'Whistling': '口哨',
  'Humming': '哼唱',
  'Beatboxing': '口技',
  'Rapping': '说唱',
  'Scratching (performance technique)': '搓碟',
  'Silence': '静音',
  'White noise': '白噪声',
  'Pink noise': '粉红噪声',
  'Noise': '噪声',
  'Background noise': '背景噪声',
  'Static': '静电噪声',
  'Sine wave': '正弦波',
  'Beep, bleep': '提示音',
  'Alarm': '警报',
  'Inside, small room': '室内小空间',
  'Inside, large room or hall': '室内大厅',
  'Outside, urban or manmade': '室外城市',
  'Outside, rural or natural': '室外自然',
};

export interface ClapLabelDef {
  prompt: string;
  label: string;
  group: 'genre' | 'mood' | 'vocal' | 'instrument' | 'scene';
}

/** CLAP 的英文 prompt 表：英文描述效果明显好于中文；输出映射成中文标签。 */
export const LOCAL_CLAP_LABELS: ReadonlyArray<ClapLabelDef> = [
  // 曲风
  { prompt: 'pop music', label: '流行', group: 'genre' },
  { prompt: 'rock music', label: '摇滚', group: 'genre' },
  { prompt: 'electronic dance music', label: '电子舞曲', group: 'genre' },
  { prompt: 'hip hop music', label: '嘻哈', group: 'genre' },
  { prompt: 'rap music', label: '说唱', group: 'genre' },
  { prompt: 'jazz music', label: '爵士', group: 'genre' },
  { prompt: 'classical orchestral music', label: '古典管弦', group: 'genre' },
  { prompt: 'folk acoustic ballad', label: '民谣', group: 'genre' },
  { prompt: 'rhythm and blues soul music', label: 'R&B／灵魂乐', group: 'genre' },
  { prompt: 'country music', label: '乡村', group: 'genre' },
  { prompt: 'heavy metal music', label: '重金属', group: 'genre' },
  { prompt: 'punk rock music', label: '朋克', group: 'genre' },
  { prompt: 'reggae music', label: '雷鬼', group: 'genre' },
  { prompt: 'blues music', label: '布鲁斯', group: 'genre' },
  { prompt: 'ambient music', label: '氛围音乐', group: 'genre' },
  { prompt: 'cinematic soundtrack music', label: '影视配乐', group: 'genre' },
  { prompt: 'chinese traditional music', label: '国风／民乐', group: 'genre' },
  { prompt: 'japanese anime song', label: '日系／二次元', group: 'genre' },
  { prompt: 'lofi hip hop beat', label: '低保真', group: 'genre' },
  { prompt: 'funk music', label: '放克', group: 'genre' },
  { prompt: 'disco music', label: '迪斯科', group: 'genre' },
  { prompt: 'gospel music', label: '福音音乐', group: 'genre' },
  { prompt: 'latin music', label: '拉丁音乐', group: 'genre' },
  { prompt: 'electronic dance festival music', label: '音乐节电子舞曲', group: 'genre' },
  // 情绪与能量
  { prompt: 'energetic upbeat music', label: '燃／欢快', group: 'mood' },
  { prompt: 'calm relaxing music', label: '舒缓', group: 'mood' },
  { prompt: 'sad melancholic music', label: '悲伤', group: 'mood' },
  { prompt: 'romantic tender music', label: '温柔浪漫', group: 'mood' },
  { prompt: 'dark intense music', label: '暗黑激烈', group: 'mood' },
  { prompt: 'dreamy ethereal music', label: '梦幻空灵', group: 'mood' },
  { prompt: 'nostalgic music', label: '怀旧', group: 'mood' },
  { prompt: 'epic cinematic music', label: '史诗感', group: 'mood' },
  // 人声
  { prompt: 'female vocal', label: '女声', group: 'vocal' },
  { prompt: 'male vocal', label: '男声', group: 'vocal' },
  { prompt: 'child vocal', label: '童声', group: 'vocal' },
  { prompt: 'choir singing', label: '合唱', group: 'vocal' },
  { prompt: 'a cappella singing', label: '无伴奏合唱', group: 'vocal' },
  { prompt: 'solo singing', label: '独唱', group: 'vocal' },
  { prompt: 'rap vocals', label: '说唱人声', group: 'vocal' },
  { prompt: 'spoken word', label: '诵读', group: 'vocal' },
  { prompt: 'instrumental music with no vocals', label: '纯音乐', group: 'vocal' },
  { prompt: 'duet singing', label: '对唱', group: 'vocal' },
  { prompt: 'live concert audience', label: '现场观众', group: 'vocal' },
  // 乐器与编曲
  { prompt: 'piano', label: '钢琴', group: 'instrument' },
  { prompt: 'acoustic guitar', label: '木吉他', group: 'instrument' },
  { prompt: 'electric guitar', label: '电吉他', group: 'instrument' },
  { prompt: 'bass guitar', label: '贝斯', group: 'instrument' },
  { prompt: 'acoustic drums', label: '原声鼓', group: 'instrument' },
  { prompt: 'electronic drums', label: '电子鼓', group: 'instrument' },
  { prompt: 'synthesizer', label: '合成器', group: 'instrument' },
  { prompt: 'strings orchestra', label: '弦乐', group: 'instrument' },
  { prompt: 'violin', label: '小提琴', group: 'instrument' },
  { prompt: 'cello', label: '大提琴', group: 'instrument' },
  { prompt: 'brass instruments', label: '铜管', group: 'instrument' },
  { prompt: 'saxophone', label: '萨克斯', group: 'instrument' },
  { prompt: 'flute', label: '长笛', group: 'instrument' },
  { prompt: 'organ', label: '管风琴', group: 'instrument' },
  { prompt: 'ukulele', label: '尤克里里', group: 'instrument' },
  { prompt: 'harmonica', label: '口琴', group: 'instrument' },
  { prompt: 'percussion', label: '打击乐', group: 'instrument' },
  { prompt: 'hand claps', label: '拍手', group: 'instrument' },
  // 场景
  { prompt: 'music', label: '音乐', group: 'scene' },
  { prompt: 'speech', label: '说话', group: 'scene' },
  { prompt: 'silence', label: '静音', group: 'scene' },
  { prompt: 'applause', label: '掌声', group: 'scene' },
  { prompt: 'laughter', label: '笑声', group: 'scene' },
  { prompt: 'background noise', label: '背景噪声', group: 'scene' },
];

const CLAP_BY_PROMPT = new Map(LOCAL_CLAP_LABELS.map(item => [item.prompt, item]));

/** 送去 worker 的 CLAP prompt 列表，顺序固定。 */
export function clapPrompts(): string[] {
  return LOCAL_CLAP_LABELS.map(item => item.prompt);
}

export interface RawTagScore {
  name: string;
  score: number;
}

/** 把两个引擎的原始分数整理成事件里的 hearing.local 标签：过滤阈值、去重、每源最多 6 个。 */
export function mergeLocalTags(
  ced: ReadonlyArray<RawTagScore> | undefined,
  clap: ReadonlyArray<RawTagScore> | undefined,
  threshold: number,
): LocalTag[] {
  const limit = Number.isFinite(threshold) ? Math.max(0.05, Math.min(0.95, threshold)) : 0.2;
  const tags: LocalTag[] = [];
  const seen = new Set<string>();
  const push = (tag: LocalTag) => {
    const key = `${tag.source}\u0000${tag.name}`;
    if (seen.has(key)) return;
    seen.add(key);
    tags.push(tag);
  };
  for (const item of (ced ?? []).slice().sort((a, b) => b.score - a.score)) {
    if (!item || !item.name || !Number.isFinite(item.score) || item.score < limit) continue;
    push({ source: 'ced', name: item.name, label: CED_LABEL_ZH[item.name] ?? item.name, score: Math.round(item.score * 1000) / 1000 });
    if (tags.filter(tag => tag.source === 'ced').length >= 6) break;
  }
  let clapCount = 0;
  for (const item of (clap ?? []).slice().sort((a, b) => b.score - a.score)) {
    if (!item || !item.name || !Number.isFinite(item.score) || item.score < limit) continue;
    const def = CLAP_BY_PROMPT.get(item.name);
    push({
      source: 'clap', name: item.name, label: def?.label ?? item.name,
      score: Math.round(item.score * 1000) / 1000, ...(def ? { group: def.group } : {}),
    });
    clapCount += 1;
    if (clapCount >= 6) break;
  }
  return tags.sort((a, b) => b.score - a.score);
}
