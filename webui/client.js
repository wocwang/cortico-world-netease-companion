/**
 * 设置页按用途折叠配置分组；实时状态页在打开期间每 2 秒读取一次 World 快照。
 * 宿主的顶部徽章只在开页或手动刷新时取一次。
 */
// 宿主已经给 panelslot 的直接子节点设了 max-width 与左右 auto；但 .sectionhead
// 的 margin 简写会把左右外边距重置成 0，导致内容偏左。这里补回居中并保持其它条目一致。
if (typeof document !== 'undefined' && !document.getElementById('netease-companion-center-style')) {
  const style = document.createElement('style');
  style.id = 'netease-companion-center-style';
  style.textContent = '.panelslot > .sectionhead { margin-left: auto; margin-right: auto; }';
  document.head.appendChild(style);
}
export default {
  panels: {
    'settings': {
      mount(ctx) {
        const ui = ctx.ui;
        const zh = String(ctx.language ?? 'zh').startsWith('zh');
        const text = {
          refresh: zh ? '刷新' : 'Refresh',
          autoSave: zh ? '修改后自动保存' : 'Auto-save',
          restart: zh ? '重启 World' : 'Restart World',
          restarting: zh ? '正在重启 World…' : 'Restarting World…',
          on: zh ? '开启' : 'On',
          off: zh ? '关闭' : 'Off',
          saving: zh ? '正在保存…' : 'Saving…',
          saved: zh ? '已保存' : 'Saved',
          empty: zh ? '没有可显示的配置项' : 'No settings to show',
          invalidNumber: title => zh ? `「${title}」不是有效数字，未保存` : `"${title}" is not a valid number; not saved`,
          outOfRange: (title, min, max) => zh
            ? `「${title}」需在 ${min}–${max} 之间，未保存`
            : `"${title}" must be between ${min} and ${max}; not saved`,
          moveUp: zh ? '上移' : 'Up',
          moveDown: zh ? '下移' : 'Down',
          dragHint: zh ? '拖动条目标调整顺序' : 'Drag an item to reorder',
          noTimeline: zh ? '无进度' : 'No timeline',
          forget: zh ? '取消保存' : 'Remove',
          notInstalled: zh ? '未安装' : 'Not installed',
          checkingInstalled: zh ? '正在检测已安装的官方播放器…' : 'Checking installed official players…',
          showUninstalled: count => zh ? `显示未安装的官方播放器（${count}）` : `Show ${count} uninstalled official players`,
          hideUninstalled: zh ? '只显示已安装' : 'Show installed only',
          saveFailed: msg => zh ? `保存失败：${msg}` : `Save failed: ${msg}`,
          loadFailed: msg => zh ? `读取配置失败：${msg}` : `Could not read settings: ${msg}`,
        };

        // null 表示还没拿到或检测失败：检测失败时显示全部官方播放器，避免误隐藏。
        let installedPlayers = null;
        let installedChecked = false;
        let showAllOfficial = false;
        let refreshPlayersUI = () => {};
        // 本机听音模型状态（手动下载/删除，不自动下载）。
        let localModels = null;
        let localBusy = false;
        let refreshLocalUI = () => {};
        let localProbeLine = null;

        const bar = ui.rowbar();
        const status = ui.msgline('');
        const host = ui.h('div');
        bar.append(
          ui.pill(text.autoSave, 'plain'),
          ui.h('span', 'grow'),
          ui.button(text.restart, { size: 'sm', variant: 'danger', onClick: async () => {
            try {
              status.classList.remove('bad');
              status.textContent = text.restarting;
              await ctx.invoke('restart-world');
            } catch (e) {
              invalid(text.saveFailed(e instanceof Error ? e.message : String(e)));
            }
          } }),
          ui.button(text.refresh, { size: 'sm', onClick: () => void load() }),
        );
        ctx.root.append(bar, host, status);

        let groups = [];
        let detailInfo = null;
        let initial = {};
        let detailDesc = null;

        const readerOf = key => {
          for (const group of groups) {
            const reader = group.readers.find(item => item.key === key);
            if (reader) return reader;
          }
          return null;
        };
        const currentValue = key => {
          const reader = readerOf(key);
          return reader ? reader.read() : initial[key];
        };
        const matchLevel = () => {
          if (!detailInfo || !Array.isArray(detailInfo.levels)) return 'custom';
          const fields = Array.isArray(detailInfo.fields) ? detailInfo.fields : [];
          for (const level of detailInfo.levels) {
            const values = level.values || {};
            let hit = true;
            for (const key of fields) {
              const value = currentValue(key);
              if (value === undefined || values[key] === undefined || value !== values[key]) { hit = false; break; }
            }
            if (hit) return level.id;
          }
          return 'custom';
        };
        const levelLabel = () => {
          const id = matchLevel();
          const level = detailInfo && Array.isArray(detailInfo.levels)
            ? detailInfo.levels.find(item => item.id === id) : null;
          return level ? (zh ? level.label : level.labelEn) : (zh ? '自定义' : 'Custom');
        };
        const detailEstimate = () => {
          const est = detailInfo && detailInfo.estimates ? detailInfo.estimates : null;
          if (!est) return '';
          const id = matchLevel();
          const cue = est.cue && typeof est.cue === 'object'
            ? (est.cue[id] ?? est.cue.standard ?? 0) : 0;
          const comments = Number(currentValue('commentExcerpts') ?? 0) * (est.comment ?? 0);
          const lyrics = Number(currentValue('lyricsLines') ?? 0) * (est.lyric ?? 0);
          const artist = currentValue('artistContext') !== false ? (est.artist ?? 0) : 0;
          const song = currentValue('songContext') !== false ? (est.song ?? 0) : 0;
          const total = Math.round(cue + comments + lyrics + artist + song + (est.base ?? 0));
          return zh ? `首次事件约 ${total} 字符（提示串约 ${cue}）` : `First event ~${total} chars (cue ~${cue})`;
        };
        const detailText = () => {
          const parts = [zh
            ? '选一个档位会同时改写「评论参考条数」「歌词摘要行数」「联网歌手背景资料」「联网歌曲背景资料」；手动改动其中任一项后会显示自定义。'
            : 'A level rewrites comment excerpts, lyric lines, artist profile and song background together; changing any one of them by hand shows Custom.'];
          const estimate = detailEstimate();
          if (estimate) parts.push(estimate);
          if (detailInfo && detailInfo.degraded) parts.push(zh
            ? '当前模型上下文较小，实际按轻量数据与精简提示串运行；保存的设置不会被改动。'
            : 'The current model has a small context window, so lighter data and a shorter cue are used; saved settings are unchanged.');
          return parts.join(' ');
        };

        const valueOf = (group, key) => {
          const reader = group.readers.find(item => item.key === key);
          return reader ? reader.read() : undefined;
        };
        const visiblePlayerIds = (group, order) => {
          const players = Array.isArray(group.players) ? group.players : [];
          return order.filter(id => {
            const player = players.find(item => item.id === id);
            if (!player || player.custom || installedPlayers === null || showAllOfficial) return true;
            return installedPlayers.has(player.id);
          });
        };
        const onOff = value => value === true ? text.on : value === false ? text.off : '—';
        const localEngineIds = value => value === 'both' ? ['ced', 'clap'] : (value === 'ced' || value === 'clap') ? [value] : [];
        const localEngineName = id => id === 'ced' ? 'CED-small' : id === 'clap' ? 'CLAP' : String(id || '—');
        const localEngines = () => (localModels && localModels.engines) ? localModels.engines : null;
        let localPollTimer = null;
        const applyLocalStatus = res => {
          if (!res || !res.engines) return;
          localModels = { root: res.root, worker: res.worker, engines: res.engines, ready: res.ready, missing: res.missing, engine: res.engine };
          refreshLocalUI();
          refreshSummaries();
        };
        const loadLocalStatus = async () => {
          try {
            const res = await ctx.invoke('local-status', []);
            applyLocalStatus(res);
          } catch { /* 状态读取失败不影响设置页 */ }
        };
        const scheduleLocalPoll = () => {
          if (localPollTimer || ctx.signal.aborted) return;
          const engines = localEngines();
          if (!engines || !['ced', 'clap'].some(id => engines[id] && engines[id].downloading)) return;
          localPollTimer = setTimeout(async () => {
            localPollTimer = null;
            if (ctx.signal.aborted) return;
            await loadLocalStatus();
            scheduleLocalPoll();
          }, 800);
        };
        const summary = group => {
          const get = key => valueOf(group, key);
          if (Array.isArray(group.fields) && group.fields.length === 1 && group.fields[0].type === 'info')
            return String(group.fields[0].value ?? '');
          const estimate = detailEstimate();
          switch (group.kind) {
            case 'commentary':
              return zh
                ? `评论 ${onOff(get('commentary'))} · 报幕 ${onOff(get('announceTracks'))} · 分段 ${onOff(get('segmentComments'))}（${get('segmentCount') ?? '—'} 次 / ${get('segmentEverySeconds') ?? '—'} 秒）· 动作 ${onOff(get('actionHints'))} · 控制 ${onOff(get('allowPlaybackControl'))} · 状态 ${onOff(get('stateComments'))} · 稳定 ${get('settleSeconds') ?? '—'} 秒 · 间隔 ${get('cooldownSeconds') ?? '—'} 秒 · ${get('maxCommentChars') ?? '—'} 字 · ${get('commentExcerpts') ?? '—'} 条 · 档位 ${levelLabel()}${estimate ? ` · ${estimate}` : ''} · 预算 ${get('eventCharBudget') ? `${get('eventCharBudget')} 字符` : '跟随档位'}`
                : `Comments ${onOff(get('commentary'))} · announce ${onOff(get('announceTracks'))} · segments ${onOff(get('segmentComments'))} (${get('segmentCount') ?? '—'} / ${get('segmentEverySeconds') ?? '—'}s) · actions ${onOff(get('actionHints'))} · control ${onOff(get('allowPlaybackControl'))} · state ${onOff(get('stateComments'))} · settle ${get('settleSeconds') ?? '—'}s · gap ${get('cooldownSeconds') ?? '—'}s · ${get('maxCommentChars') ?? '—'} chars · ${get('commentExcerpts') ?? '—'} excerpts · level ${levelLabel()}${estimate ? ` · ${estimate}` : ''} · budget ${get('eventCharBudget') ? `${get('eventCharBudget')} chars` : 'follow level'}`;
            case 'context':
              return zh
                ? `评论区 ${onOff(get('commentReference'))} · 歌手 ${onOff(get('artistContext'))} · 歌曲 ${onOff(get('songContext'))}`
                : `Comments ${onOff(get('commentReference'))} · artist ${onOff(get('artistContext'))} · song ${onOff(get('songContext'))}`;
            case 'lyrics':
              return zh
                ? `歌词 ${onOff(get('lyricsContext'))} · 翻译 ${onOff(get('lyricsTranslation'))} · ${get('lyricsLines') ?? '—'} 行`
                : `Lyrics ${onOff(get('lyricsContext'))} · translation ${onOff(get('lyricsTranslation'))} · ${get('lyricsLines') ?? '—'} lines`;
            case 'listening':
              return zh
                ? `收录 ${get('listeningTrackLimit') ?? '—'} 首 / ${get('listeningArtistLimit') ?? '—'} 位 · 显示 ${get('listeningRankTrackRange') ?? '—'} / ${get('listeningRankArtistRange') ?? '—'}`
                : `Store ${get('listeningTrackLimit') ?? '—'} / ${get('listeningArtistLimit') ?? '—'} · show ${get('listeningRankTrackRange') ?? '—'} / ${get('listeningRankArtistRange') ?? '—'}`;
            case 'hearing':
              {
                const levelField = group.fields.find(item => item.key === 'hearingDetail');
                const level = levelField && Array.isArray(levelField.options)
                  ? levelField.options.find(item => item.value === get('hearingDetail')) : null;
                const levelText = level ? (zh ? level.label : (level.labelEn ?? level.label)) : (get('hearingDetail') || '—');
                const localIds = localEngineIds(get('localHearing'));
                const engines = localEngines();
                const localText = !localIds.length
                  ? (zh ? '关闭' : 'Off')
                  : localIds.map(id => {
                    const st = engines ? engines[id] : null;
                    return `${localEngineName(id)}${st && !st.installed ? (zh ? '（未下载）' : ' (not downloaded)') : ''}`;
                  }).join(' + ');
                return zh
                  ? `音频 ${onOff(get('audioHearing'))} · ${get('audioClipSeconds') ?? '—'} 秒 · 分段音频 ${onOff(get('audioSegments'))} · 会话听音 ${onOff(get('listenSession'))} · 外部模型 ${onOff(get('hearingModel'))} · 档位 ${levelText} · 本机标签 ${localText}`
                  : `Audio ${onOff(get('audioHearing'))} · ${get('audioClipSeconds') ?? '—'}s · segments ${onOff(get('audioSegments'))} · sessions ${onOff(get('listenSession'))} · external ${onOff(get('hearingModel'))} · ${levelText} · local ${localText}`;
              }
            case 'reader': {
              const stored = get('playerPriority');
              const order = Array.isArray(stored) && stored.length
                ? stored
                : (group.players || []).map(player => player.id);
              const names = visiblePlayerIds(group, order).map(id => {
                const player = (group.players || []).find(item => item.id === id);
                return player ? (zh ? player.label : player.labelEn) : id;
              });
              return zh
                ? `优先级 ${names.join(' > ') || '—'} · 窗口降级 ${onOff(get('windowFallback'))}`
                : `Priority ${names.join(' > ') || '—'} · window fallback ${onOff(get('windowFallback'))}`;
            }
            default:
              return `${group.fields.length} ${zh ? '项' : 'fields'}`;
          }
        };

        const invalid = message => {
          status.classList.add('bad');
          status.textContent = message;
        };

        let timers = new Map();
        const refreshSummaries = () => {
          for (const group of groups) {
            if (group.sheet) group.sheet.note.textContent = summary(group);
          }
          if (detailDesc) detailDesc.textContent = detailText();
        };
        const queueSave = group => {
          refreshSummaries();
          if (group.kind === 'hearing') refreshLocalUI();
          timers.get(group.id)?.dispose();
          timers.set(group.id, ctx.timeout(() => {
            timers.delete(group.id);
            void save(group);
          }, 400));
        };

        const save = async group => {
          if (ctx.signal.aborted) return;
          const values = {};
          for (const reader of group.readers) {
            if (!reader.read) continue;
            const value = reader.read();
            if (value === undefined) {
              invalid(text.invalidNumber(reader.title));
              return;
            }
            if ((reader.type === 'integer' || reader.type === 'number')
              && typeof value === 'number') {
              if (reader.minimum != null && value < reader.minimum) {
                invalid(text.outOfRange(reader.title, reader.minimum, reader.maximum));
                return;
              }
              if (reader.maximum != null && value > reader.maximum) {
                invalid(text.outOfRange(reader.title, reader.minimum, reader.maximum));
                return;
              }
            }
            values[reader.key] = value;
          }
          try {
            status.classList.remove('bad');
            status.textContent = text.saving;
            await ctx.invoke('save', [values]);
            if (ctx.signal.aborted) return;
            status.textContent = text.saved;
            refreshSummaries();
          } catch (e) {
            if (e && e.name === 'AbortError') return;
            invalid(text.saveFailed(e instanceof Error ? e.message : String(e)));
          }
        };

        /** 手动改动单项后，档位下拉回到「自定义」。 */
        const syncDetail = () => {
          const reader = readerOf('detailLevel');
          if (reader && typeof reader.set === 'function') reader.set(matchLevel());
        };
        /** 选档后把四项配置写进对应控件，并让三张卡片各自保存。 */
        const applyDetailLevel = value => {
          const level = detailInfo && Array.isArray(detailInfo.levels)
            ? detailInfo.levels.find(item => item.id === value) : null;
          if (!level || !level.values) return;
          const keys = Array.isArray(detailInfo.fields) ? detailInfo.fields : Object.keys(level.values);
          const touched = new Set();
          for (const key of keys) {
            const reader = readerOf(key);
            if (!reader) continue;
            if (typeof reader.set === 'function') reader.set(level.values[key]);
            const target = groups.find(group => group.readers.includes(reader));
            if (target) touched.add(target);
          }
          if (!touched.size) { refreshSummaries(); return; }
          for (const group of touched) queueSave(group);
        };

        const control = (group, field) => {
          const changed = () => { queueSave(group); syncDetail(); };
          if (field.key === 'playerPriority') {
            // 官方项与已保存项都可排序；官方项不能删除，已保存项可直接取消保存。
            const players = Array.isArray(group.players) ? group.players : [];
            const nameOf = id => {
              const player = players.find(item => item.id === id);
              return player ? (zh ? player.label : player.labelEn) : id;
            };
            let order = Array.isArray(field.value) ? field.value.slice() : players.map(player => player.id);
            // 配置可能还没跟上新保存的播放器：缺失项补到末尾，保证条目一定可见。
            for (const player of players) if (!order.includes(player.id)) order.push(player.id);
            let dragId = null;
            const node = ui.h('div');
            const visibleEntries = () => visiblePlayerIds(group, order).map(id => ({
              id,
              index: order.indexOf(id),
              player: players.find(item => item.id === id),
            }));
            const move = (visibleIndex, delta) => {
              const visible = visibleEntries();
              const target = visibleIndex + delta;
              if (target < 0 || target >= visible.length) return;
              const a = visible[visibleIndex];
              const b = visible[target];
              [order[a.index], order[b.index]] = [order[b.index], order[a.index]];
              render();
              changed();
            };
            const render = () => {
              node.replaceChildren();
              if (!installedChecked) {
                node.appendChild(ui.h('div', 'tdesc', text.checkingInstalled));
                return;
              }
              const visible = visibleEntries();
              visible.forEach(({ id, player }, visibleIndex) => {
                const row = ui.rowbar();
                row.draggable = true;
                row.title = text.dragHint;
                row.addEventListener('dragstart', () => { dragId = id; });
                row.addEventListener('dragover', event => event.preventDefault());
                row.addEventListener('drop', event => {
                  event.preventDefault();
                  if (!dragId || dragId === id) { dragId = null; return; }
                  const ids = visible.map(item => item.id);
                  const from = ids.indexOf(dragId);
                  const to = ids.indexOf(id);
                  dragId = null;
                  if (from < 0 || to < 0 || from === to) return;
                  const [moved] = ids.splice(from, 1);
                  ids.splice(to, 0, moved);
                  // 只交换可见项占用的位置，被隐藏的未安装官方项保持原位。
                  visible.forEach((item, pos) => { order[item.index] = ids[pos]; });
                  render();
                  changed();
                });
                row.addEventListener('dragend', () => { dragId = null; });
                row.append(ui.pill(String(visibleIndex + 1), 'plain'), ui.h('span', 'grow'), ui.h('span', '', nameOf(id)));
                if (player && !player.timeline) row.append(ui.pill(text.noTimeline, 'plain'));
                if (player && !player.custom && installedPlayers !== null && !installedPlayers.has(player.id))
                  row.append(ui.pill(text.notInstalled, 'plain'));
                if (player && player.custom) {
                  row.append(ui.pill(text.saved, 'plain'));
                  row.append(ui.button(text.forget, {
                    size: 'sm',
                    onClick: async () => {
                      try {
                        await ctx.invoke('forget', [player.app]);
                        await load();
                      } catch (e) {
                        invalid(text.saveFailed(e instanceof Error ? e.message : String(e)));
                      }
                    },
                  }));
                }
                const up = ui.button(text.moveUp, { size: 'sm', onClick: () => move(visibleIndex, -1) });
                const down = ui.button(text.moveDown, { size: 'sm', onClick: () => move(visibleIndex, 1) });
                up.disabled = visibleIndex === 0;
                down.disabled = visibleIndex === visible.length - 1;
                row.append(up, down);
                node.appendChild(row);
              });
              if (!visible.length) node.appendChild(ui.h('div', 'tdesc', zh ? '没有检测到已安装的官方播放器。' : 'No installed official player detected.'));
              const hidden = installedPlayers === null
                ? 0
                : players.filter(item => !item.custom && !installedPlayers.has(item.id)).length;
              if (hidden > 0) {
                const toggleRow = ui.rowbar();
                toggleRow.append(ui.button(showAllOfficial ? text.hideUninstalled : text.showUninstalled(hidden), {
                  size: 'sm',
                  onClick: () => {
                    showAllOfficial = !showAllOfficial;
                    render();
                    refreshSummaries();
                  },
                }));
                node.appendChild(toggleRow);
              }
            };
            refreshPlayersUI = render;
            render();
            return { node, read: () => order.slice() };
          }
          if (Array.isArray(field.options) && field.options.length) {
            const options = field.options.map(item => ({
              value: item.value,
              label: zh ? item.label : (item.labelEn ?? item.label),
            }));
            const selectEl = ui.select({
              value: field.value == null ? '' : String(field.value),
              options,
              onChange: value => {
                if (field.key === 'detailLevel') applyDetailLevel(value);
                else changed();
              },
            });
            if (field.key === 'detailLevel') selectEl.title = field.description || '';
            return {
              node: selectEl,
              read: () => selectEl.value,
              set: value => { selectEl.value = String(value); },
            };
          }
          if (field.type === 'boolean') {
            const box = ui.checkbox(text.on, { checked: field.value === true, onChange: changed });
            return { node: box.el, read: () => box.checked, set: value => box.setChecked(value === true) };
          }
          if (field.type === 'integer' || field.type === 'number') {
            const input = ui.input({
              type: 'number',
              value: field.value == null ? '' : String(field.value),
              onChange: changed,
            });
            if (field.minimum != null) input.min = String(field.minimum);
            if (field.maximum != null) input.max = String(field.maximum);
            input.step = field.type === 'integer' ? '1' : 'any';
            return {
              node: input,
              read: () => {
                const raw = input.value.trim();
                if (raw === '') return undefined;
                const value = Number(raw);
                if (!Number.isFinite(value)) return undefined;
                return field.type === 'integer' ? Math.floor(value) : value;
              },
              set: value => { input.value = value == null ? '' : String(value); },
            };
          }
          if (field.key === 'memoryDir') {
            const wrap = ui.h('div');
            wrap.style.display = 'flex';
            wrap.style.gap = '6px';
            wrap.style.alignItems = 'center';
            const input = ui.input({
              type: 'text',
              value: field.value == null ? '' : String(field.value),
              onChange: changed,
            });
            input.style.flex = '1';
            input.placeholder = zh ? '留空＝跟本机；填同步盘文件夹' : 'Empty = local; or a synced folder';
            const pick = ui.button(zh ? '选择文件夹' : 'Choose folder', { size: 'sm', onClick: async () => {
              try {
                const picked = await ctx.pickPath({
                  kind: 'directory',
                  title: zh ? '选择记忆保存位置' : 'Choose memory folder',
                  currentPath: input.value.trim() || undefined,
                });
                if (!picked) return;
                input.value = picked;
                changed();
              } catch (e) {
                invalid(e instanceof Error ? e.message : String(e));
              }
            } });
            wrap.append(input, pick);
            return { node: wrap, read: () => input.value.trim() };
          }
          if (field.type === 'string') {
            const input = ui.input({
              type: field.secret ? 'password' : 'text',
              value: field.value == null ? '' : String(field.value),
              onChange: changed,
            });
            if (field.secret) input.placeholder = zh ? '已配置则留空；填写后保存到本机 .env' : 'Leave empty to keep the saved key';
            return { node: input, read: () => input.value, set: value => { input.value = value == null ? '' : String(value); } };
          }
          return { node: ui.h('span', 'tdesc', String(field.value ?? '')), read: null };
        };

        /** 「音频陪听」分组的连通性测试：拉取模型列表，或发一段测试音验证真的能听。 */
        const hearingProbeRow = group => {
          const row = ui.h('div', 'trow');
          const label = ui.h('span', 'tlabel', zh ? '连通性测试' : 'Connection test');
          const fieldWrap = ui.h('div', 'tfield');
          const bar = ui.rowbar();
          const resultLine = ui.h('div', 'tdesc', zh
            ? '测试使用当前页面上的地址、模型名、档位与密钥；改了还没保存也可以先测。'
            : 'Uses the address, model, style and key currently on this page; saving first is optional.');
          const modelsBtn = ui.button(zh ? '拉取模型' : 'Fetch models', { size: 'sm', onClick: () => void runModels() });
          const testBtn = ui.button(zh ? '测试听音' : 'Test audio', { size: 'sm', onClick: () => void runTest() });
          bar.append(modelsBtn, testBtn, ui.h('span', 'grow'));
          fieldWrap.append(bar, resultLine);
          const desc = ui.h('span', 'tdesc', zh
            ? '「测试听音」会发送一段 1.5 秒合成音，验证模型确实接受音频并返回约定 JSON，只产生一次很小的请求。'
            : 'Test audio sends a 1.5 s tone to verify the model accepts audio and returns the expected JSON; one small request.');
          row.append(label, fieldWrap, desc);

          const args = () => [
            String(currentValue('hearingBaseUrl') ?? ''),
            String(currentValue('hearingModelName') ?? ''),
            String(currentValue('hearingApiKey') ?? ''),
            String(currentValue('hearingDetail') ?? ''),
          ];
          const busy = value => {
            modelsBtn.disabled = value;
            testBtn.disabled = value;
          };
          const fail = message => {
            resultLine.classList.add('bad');
            resultLine.textContent = message;
          };
          const done = text => {
            resultLine.classList.remove('bad');
            resultLine.textContent = text;
          };

          const runModels = async () => {
            busy(true);
            done(zh ? '正在获取模型列表…' : 'Fetching models…');
            try {
              const res = await ctx.invoke('hearing-models', args());
              if (!res || res.status !== 'ok') {
                fail((zh ? '获取失败：' : 'Fetch failed: ') + (res?.error || 'unknown'));
                return;
              }
              const names = Array.isArray(res.models) ? res.models : [];
              done(zh
                ? `共 ${res.count ?? names.length} 个模型${res.matched ? `，包含「${res.wanted}」` : `，未找到「${res.wanted || '未填写'}」`}。点名称填入模型名：`
                : `${res.count ?? names.length} models${res.matched ? `, includes "${res.wanted}"` : `, "${res.wanted || 'empty'}" not listed`}. Click one to fill:`);
              const list = ui.h('div');
              list.style.display = 'flex';
              list.style.flexWrap = 'wrap';
              list.style.gap = '4px';
              list.style.maxHeight = '16vh';
              list.style.overflow = 'auto';
              for (const name of names.slice(0, 120)) {
                list.appendChild(ui.button(name, { size: 'sm', onClick: () => {
                  readerOf('hearingModelName')?.set?.(name);
                  queueSave(group);
                  done(zh ? `已填入「${name}」` : `Filled "${name}"`);
                } }));
              }
              resultLine.appendChild(list);
            } catch (e) {
              fail((zh ? '获取失败：' : 'Fetch failed: ') + (e instanceof Error ? e.message : String(e)));
            } finally {
              busy(false);
            }
          };

          const runTest = async () => {
            busy(true);
            done(zh ? '正在发送测试音…' : 'Sending test tone…');
            try {
              const res = await ctx.invoke('hearing-probe', args());
              if (res && res.status === 'ok') {
                const summary = res.answer && res.answer.summary ? res.answer.summary : (zh ? '（无摘要）' : '(no summary)');
                const levelField = group.fields.find(item => item.key === 'hearingDetail');
                const level = levelField && Array.isArray(levelField.options)
                  ? levelField.options.find(item => item.value === res.mode) : null;
                const levelText = level ? (zh ? level.label : (level.labelEn ?? level.label)) : (res.mode || '');
                done(zh
                  ? `连通正常 · ${levelText ? `${levelText}档 · ` : ''}${res.ms} ms · 模型回答：${summary}`
                  : `OK · ${levelText ? `${levelText} · ` : ''}${res.ms} ms · ${summary}`);
              } else {
                fail((zh ? '测试失败：' : 'Test failed: ') + (res?.error || 'unknown'));
              }
            } catch (e) {
              fail((zh ? '测试失败：' : 'Test failed: ') + (e instanceof Error ? e.message : String(e)));
            } finally {
              busy(false);
            }
          };

          return row;
        };

        /** 「音频陪听」的本机听音模型：只手动下载/删除/测试；选择引擎不会触发下载。 */
        const localModelsRow = group => {
          const row = ui.h('div', 'trow');
          const label = ui.h('span', 'tlabel', zh ? '本机听音模型' : 'Local audio models');
          const fieldWrap = ui.h('div', 'tfield');
          const list = ui.h('div');
          const bar = ui.rowbar();
          const testBtn = ui.button(zh ? '测试本机听音' : 'Test local tagging', { size: 'sm', onClick: () => void probe() });
          const resultLine = ui.h('div', 'tdesc', '');
          const hint = ui.h('div', 'tdesc', zh
            ? '模型只在点「下载」后才会下载；删除只移除对应引擎的文件，不影响另一个。worker 首次分析音频时加载，空闲超过设定秒数后自动退出。'
            : 'Models download only when you click Download; Remove deletes that engine\'s files only. The worker loads on first analysis and exits after the idle timeout.');
          const rootLine = ui.h('div', 'tdesc', '');
          bar.append(testBtn, ui.h('span', 'grow'));
          fieldWrap.append(list, rootLine, bar, resultLine, hint);
          const desc = ui.h('span', 'tdesc', zh
            ? 'CED-small ≈ 23MB；CLAP ≈ 156MB。下载失败或限流时会自动切换镜像；测试会发送 1.5 秒合成音验证已下载模型。'
            : 'CED-small ≈ 23MB; CLAP ≈ 156MB. Mirrors switch automatically on failure; Test sends a 1.5 s tone to verify downloaded models.');
          row.append(label, fieldWrap, desc);
          localProbeLine = resultLine;

          const fail = message => { resultLine.classList.add('bad'); resultLine.textContent = message; };
          const done = message => { resultLine.classList.remove('bad'); resultLine.textContent = message; };

          const downloadModel = async id => {
            done(zh ? `正在下载 ${localEngineName(id)}（约 ${id === 'ced' ? '23MB' : '156MB'}）…` : `Downloading ${localEngineName(id)}…`);
            try {
              const pending = ctx.invoke('local-download', [id]);
              // 下载期间轮询字节进度；下载完成后由 await 的结果刷新最终状态。
              setTimeout(async () => {
                if (ctx.signal.aborted) return;
                await loadLocalStatus();
                scheduleLocalPoll();
              }, 400);
              const res = await pending;
              applyLocalStatus(res);
              if (res && res.status === 'error') fail((zh ? '下载失败：' : 'Download failed: ') + (res.error || 'unknown'));
              else done(zh ? `${localEngineName(id)} 已就绪` : `${localEngineName(id)} ready`);
            } catch (e) {
              fail((zh ? '下载失败：' : 'Download failed: ') + (e instanceof Error ? e.message : String(e)));
            }
            await loadLocalStatus();
            scheduleLocalPoll();
          };
          const removeModel = async id => {
            try {
              const res = await ctx.invoke('local-delete', [id]);
              if (res) applyLocalStatus(res);
              done(zh ? `已删除 ${localEngineName(id)} 的模型文件` : `Removed ${localEngineName(id)} models`);
            } catch (e) {
              fail((zh ? '删除失败：' : 'Remove failed: ') + (e instanceof Error ? e.message : String(e)));
            }
          };
          const probe = async () => {
            if (localBusy) return;
            localBusy = true;
            refreshLocalUI();
            done(zh ? '正在用测试音验证本机听音…' : 'Testing local tagging…');
            try {
              const res = await ctx.invoke('local-probe', []);
              if (res && res.status === 'ok') {
                const tags = Array.isArray(res.tags) ? res.tags.map(t => `${t.label}(${t.score})`).join('、') : '';
                done(zh ? `本机听音可用 · ${res.ms} ms · ${tags || '无标签'}` : `OK · ${res.ms} ms · ${tags || 'no tags'}`);
              } else fail((zh ? '本机听音测试失败：' : 'Test failed: ') + (res?.error || 'unknown'));
            } catch (e) {
              fail((zh ? '本机听音测试失败：' : 'Test failed: ') + (e instanceof Error ? e.message : String(e)));
            } finally {
              localBusy = false;
              refreshLocalUI();
            }
          };

          const render = () => {
            list.replaceChildren();
            const engines = localEngines();
            rootLine.textContent = localModels && localModels.root
              ? (zh ? `模型目录：${localModels.root}` : `Model folder: ${localModels.root}`)
              : '';
            const selectedIds = localEngineIds(currentValue('localHearing'));
            for (const id of ['ced', 'clap']) {
              const st = engines ? engines[id] : null;
              const line = ui.rowbar();
              line.append(ui.h('span', '', id === 'ced'
                ? (zh ? 'CED-small（固定 AudioSet 标签，约 23MB）' : 'CED-small (fixed AudioSet tags, ~23MB)')
                : (zh ? 'CLAP（开放词表零样本，约 156MB）' : 'CLAP (open vocabulary, ~156MB)')));
              if (selectedIds.includes(id)) line.append(ui.pill(zh ? '已选择' : 'Selected', 'plain'));
              line.append(ui.h('span', 'grow'));
              if (!st) {
                line.append(ui.pill(zh ? '读取中…' : 'Checking…', 'plain'));
              } else if (st.downloading) {
                const pct = st.totalBytes > 0 ? Math.min(100, Math.round(st.bytes / st.totalBytes * 100)) : 0;
                line.append(ui.pill(zh ? `下载中 ${pct}%（${(st.bytes / 1048576).toFixed(0)}/${(st.totalBytes / 1048576).toFixed(0)}MB）` : `Downloading ${pct}%`, 'plain'));
              } else if (st.installed) {
                line.append(ui.pill(zh ? `已下载 ${(st.bytes / 1048576).toFixed(1)}MB` : `${(st.bytes / 1048576).toFixed(1)}MB`, 'plain'));
                line.append(ui.button(zh ? '删除模型' : 'Remove', { size: 'sm', variant: 'danger', onClick: () => void removeModel(id) }));
              } else {
                line.append(ui.pill(zh ? '未下载' : 'Not downloaded', 'plain'));
                line.append(ui.button(st.error ? (zh ? '重试' : 'Retry') : (zh ? '下载' : 'Download'), { size: 'sm', onClick: () => void downloadModel(id) }));
              }
              list.appendChild(line);
              if (st && st.error && !st.downloading) list.appendChild(ui.h('div', 'tdesc', (zh ? '上次失败：' : 'Last error: ') + st.error));
            }
            if (engines) {
              const missing = selectedIds.filter(id => !engines[id] || !engines[id].installed);
              if (selectedIds.length && missing.length) {
                list.appendChild(ui.h('div', 'tdesc', zh
                  ? `已选择 ${selectedIds.map(localEngineName).join(' + ')}，但 ${missing.map(localEngineName).join('、')} 尚未下载；点上方对应行的「下载」后才会生效。`
                  : `${selectedIds.map(localEngineName).join(' + ')} selected, but ${missing.map(localEngineName).join(', ')} not downloaded; click Download above to enable.`));
              }
              if (engines && (engines.ced?.error || engines.clap?.error)) {
                // 错误已在对应行显示；这里保留 resultLine 给操作反馈。
              }
            }
            const ready = engines && selectedIds.some(id => engines[id] && engines[id].installed && !engines[id].downloading);
            testBtn.disabled = !ready || localBusy;
            void group;
          };
          refreshLocalUI = render;
          render();
          return row;
        };

        const load = async () => {
          for (const timer of timers.values()) timer.dispose();
          timers.clear();
          if (localPollTimer) { clearTimeout(localPollTimer); localPollTimer = null; }
          localModels = null;
          localBusy = false;
          refreshLocalUI = () => {};
          if (localProbeLine) localProbeLine.textContent = '';
          status.classList.remove('bad');
          status.textContent = '';
          let payload;
          const installedSettled = result => {
            if (ctx.signal.aborted) return;
            installedPlayers = result && result.known === true && Array.isArray(result.installed)
              ? new Set(result.installed.map(id => String(id)))
              : null;
            installedChecked = true;
            refreshPlayersUI();
            refreshSummaries();
          };
          void ctx.invoke('installed').then(installedSettled, () => installedSettled(null));
          try {
            payload = await ctx.invoke('read');
          } catch (e) {
            invalid(text.loadFailed(e instanceof Error ? e.message : String(e)));
            return;
          }
          if (ctx.signal.aborted) return;
          refreshPlayersUI = () => {};
          detailInfo = payload?.detail ?? null;
          initial = {};
          detailDesc = null;
          groups = (Array.isArray(payload?.groups) ? payload.groups : []).map(group => ({ ...group, readers: [] }));
          for (const group of groups) {
            for (const field of group.fields) initial[field.key] = field.value;
          }
          host.replaceChildren();
          for (const group of groups) {
            const sheet = ui.foldSheet(`settings-${group.kind}`, {
              title: group.title, desc: group.description || undefined,
            });
            group.sheet = sheet;
            for (const field of group.fields) {
              const row = ui.h('div', 'trow');
              const label = ui.h('span', 'tlabel', field.title);
              const fieldWrap = ui.h('div', 'tfield');
              const built = control(group, field);
              fieldWrap.appendChild(built.node);
              const desc = ui.h('span', 'tdesc', field.description || '');
              row.append(label, fieldWrap, desc);
              if (field.key === 'detailLevel') {
                detailDesc = desc;
                desc.textContent = detailText();
              }
              sheet.body.appendChild(row);
              if (built.read) {
                group.readers.push({
                  key: field.key, title: field.title, type: field.type,
                  minimum: field.minimum, maximum: field.maximum, read: built.read,
                  ...(built.set ? { set: built.set } : {}),
                });
              }
            }
            // 外部听歌模型支持模型列表与试听；macOS 的音频分组只有一条说明，不显示这行。
            if (group.kind === 'hearing' && group.fields.some(field => field.key === 'hearingModel'))
              sheet.body.appendChild(hearingProbeRow(group));
            if (group.kind === 'hearing' && group.fields.some(field => field.key === 'localHearing'))
              sheet.body.appendChild(localModelsRow(group));
            sheet.note.textContent = summary(group);
            host.appendChild(sheet.el);
          }
          refreshSummaries();
          if (!groups.length) host.appendChild(ui.placeholder(text.empty));
          void loadLocalStatus();
          scheduleLocalPoll();
        };

        void load();
      },
    },
    'connection-check': {
      mount(ctx) {
        const ui = ctx.ui;
        const zh = String(ctx.language ?? 'zh').startsWith('zh');
        const text = {
          recheck: zh ? '重新检测' : 'Recheck',
          checking: zh ? '正在检测…' : 'Checking…',
          installed: zh ? '已安装' : 'Installed',
          missing: zh ? '未安装' : 'Not installed',
          running: zh ? '运行中' : 'Running',
          stopped: zh ? '未运行' : 'Not running',
          connected: zh ? 'SMTC 已连接' : 'SMTC connected',
          disconnected: zh ? '未检测到 SMTC' : 'No SMTC session',
          connectedMac: zh ? '系统「正在播放」已连接' : 'Now Playing connected',
          disconnectedMac: zh ? '未检测到系统「正在播放」' : 'No Now Playing session',
          supported: zh ? '官方支持' : 'Supported',
          saved: zh ? '已保存' : 'Saved',
          auto: zh ? '通用识别' : 'Auto detected',
          waiting: zh ? '通用识别·待命' : 'Auto detected · standby',
          blocked: zh ? '已加入黑名单' : 'Blocked',
          unsupported: zh ? '未支持' : 'Unsupported',
          save: zh ? '保存' : 'Save',
          forget: zh ? '取消保存' : 'Remove',
          unblock: zh ? '移出黑名单' : 'Unblock',
          actions: zh ? '操作' : 'Action',
          readingNow: zh ? '正在读取' : 'Reading now',
          sessions: zh ? '当前媒体会话' : 'Media sessions',
          sessionsDesc: zh ? '系统当前暴露的媒体会话；macOS 下为系统「正在播放」' : 'Media sessions the system exposes; on macOS this is the system Now Playing session',
          empty: zh ? '当前没有可用的媒体会话' : 'No media session available',
          summary: (installed, running, sessions) => zh
            ? `已安装 ${installed} · 运行中 ${running} · 媒体会话 ${sessions}`
            : `Installed ${installed} · Running ${running} · Sessions ${sessions}`,
          checked: time => zh ? `检测于 ${time}` : `Checked ${time}`,
          failed: msg => zh ? `检测失败：${msg}` : `Check failed: ${msg}`,
          notRunning: zh ? '已安装但当前未运行。打开音乐软件并播放一首歌后重新检测。' : 'Installed but not running. Open the music app, play a track and recheck.',
          connectedHint: zh ? '已检测到媒体会话。如果「实时状态」仍显示无曲目，请到「读取诊断」重启读取器。' : 'A media session is visible. If Live status still shows no track, restart the reader from Reader diagnostics.',
          macHint: zh ? '播放一首歌后再检测；macOS 通过系统「正在播放」读取，通常不需要额外开关。' : 'Play a track and recheck; macOS reads the system Now Playing session, usually with no extra toggle.',
          qqHint: zh ? '在 QQ 音乐「设置 → 常规设置 → 通知」勾选「显示系统媒体传输控件（SMTC）」，然后重启 QQ 音乐再检测。' : 'In QQ Music, open Settings → General → Notifications and enable "Show system media transport controls (SMTC)", then restart QQ Music and recheck.',
          neteaseHint: zh ? '网易云音乐较新版本默认开启 SMTC。若未检测到，请更新到最新版，并在设置中查找「系统媒体控制 / SMTC」相关选项，重启客户端后再检测。' : 'Recent NetEase Cloud Music versions enable SMTC by default. If no session appears, update the client, look for a system media / SMTC option in its settings, then restart and recheck.',
          officialTitle: zh ? '官方适配播放器' : 'Official players',
          officialDesc: zh ? '折叠时只显示已安装的播放器；展开可查看全部与开启方式。' : 'Collapsed shows installed players only; expand for the full list and setup hints.',
          officialEmpty: zh ? '没有检测到已安装的官方播放器。展开可查看全部播放器与安装、开启方式。' : 'No installed official player detected. Expand for the full list and setup hints.',
          officialNoneNote: zh ? '未检测到已安装，展开查看全部' : 'None installed; expand to view all',
          officialNote: (installed, total) => zh ? `已安装 ${installed} / ${total}` : `${installed} of ${total} installed`,
        };

        const bar = ui.rowbar();
        const status = ui.msgline('');
        const summary = ui.h('span', 'tdesc', '');
        // 官方播放器统一收进折叠卡：折叠时只列已安装的，展开后给出全部与开启方式。
        const official = ui.foldSheet('connection-official', { title: text.officialTitle, desc: text.officialDesc });
        const sessions = ui.table({
          head: zh ? ['应用', '状态', '曲目', '歌手', '支持', '操作'] : ['App', 'State', 'Track', 'Artist', 'Support', 'Action'],
          maxHeight: '28vh',
        });
        const sessionSection = ui.section(text.sessions, text.sessionsDesc);
        sessionSection.append(sessions.el);
        bar.append(summary, ui.h('span', 'grow'), ui.button(text.recheck, { size: 'sm', onClick: () => void load() }));
        ctx.root.append(bar, official.el, sessionSection, status);

        let state = { apps: [], sessions: [], error: '', currentPlayer: null, currentTrack: '', platform: '' };

        const appName = app => (zh ? app.label : app.labelEn) || app.name || app.id;
        const hasSession = app => (state.sessions || []).some(session => session.player === app.id);
        const stateLabel = value => {
          const name = String(value || '').toLowerCase();
          if (name === 'playing') return zh ? '播放中' : 'Playing';
          if (name === 'paused') return zh ? '已暂停' : 'Paused';
          if (name === 'stopped') return zh ? '已停止' : 'Stopped';
          return value || '-';
        };
        const stateHint = app => {
          if (!app.installed) return '';
          if (hasSession(app)) return text.connectedHint;
          if (!app.running) return text.notRunning;
          if (state.platform === 'darwin') return text.macHint;
          return app.id === 'netease' ? text.neteaseHint : '';
        };
        const renderApps = () => {
          const installed = state.apps.filter(app => app.installed);
          const list = official.el.open ? state.apps : installed;
          official.note.textContent = !official.el.open && !installed.length
            ? text.officialNoneNote
            : text.officialNote(installed.length, state.apps.length);
          official.body.replaceChildren();
          for (const app of list) {
            const linked = hasSession(app);
            const sheet = ui.sheet({ title: app.version ? `${appName(app)} · ${app.version}` : appName(app) });
            const pills = ui.rowbar();
            const isMac = state.platform === 'darwin';
            pills.append(
              ui.pill(app.installed ? text.installed : text.missing, app.installed ? 'on' : 'plain'),
              ui.pill(app.running ? text.running : text.stopped, app.running ? 'on' : 'plain'),
              ui.pill(linked ? (isMac ? text.connectedMac : text.connected) : (isMac ? text.disconnectedMac : text.disconnected), linked ? 'on' : 'off'),
            );
            if (state.currentPlayer === app.id) pills.append(ui.pill(text.readingNow, 'on'));
            sheet.body.appendChild(pills);
            if (app.installed && app.path) sheet.body.appendChild(ui.h('div', 'tdesc', String(app.path)));
            const capability = zh ? app.note : app.noteEn;
            if (capability) sheet.body.appendChild(ui.h('div', 'tdesc', capability));
            const hint = stateHint(app);
            if (hint && hint !== capability) sheet.body.appendChild(ui.h('div', 'tdesc', hint));
            official.body.appendChild(sheet.el);
          }
          if (!list.length) official.body.appendChild(ui.placeholder(text.officialEmpty));
        };
        official.el.addEventListener('toggle', renderApps);

        const draw = data => {
          state = {
            apps: Array.isArray(data?.apps) ? data.apps : [],
            sessions: Array.isArray(data?.sessions) ? data.sessions : [],
            error: data?.error ? String(data.error) : '',
            currentPlayer: data?.currentPlayer ? String(data.currentPlayer) : null,
            currentTrack: data?.currentTrack ? String(data.currentTrack) : '',
            platform: data?.platform ? String(data.platform) : '',
          };
          const installedCount = state.apps.filter(app => app.installed).length;
          const runningCount = state.apps.filter(app => app.running).length;
          summary.textContent = text.summary(installedCount, runningCount, state.sessions.length);
          renderApps();
          sessions.clear(state.sessions.length ? '' : text.empty);
          const actionCell = session => {
            if (session.saved) return ui.button(text.forget, { size: 'sm', onClick: () => void mutate('forget', session.app) });
            if (session.blocked) return ui.button(text.unblock, { size: 'sm', onClick: () => void mutate('unblock', session.app) });
            if (session.savable) return ui.button(text.save, { size: 'sm', onClick: () => void mutate('save', session.app) });
            return '-';
          };
          for (const session of state.sessions) {
            const support = session.official ? text.supported
              : session.saved ? text.saved
                : session.blocked ? text.blocked
                  : session.auto ? text.auto
                    : session.waiting ? text.waiting
                      : text.unsupported;
            sessions.addRow([session.label || session.app || '-', stateLabel(session.status), session.title || '-', session.artist || '-',
              support, actionCell(session)]);
          }
          if (state.error) {
            status.classList.add('bad');
            status.textContent = text.failed(state.error);
          } else {
            status.classList.remove('bad');
            status.textContent = text.checked(new Date().toLocaleTimeString());
          }
        };

        const load = async () => {
          status.classList.remove('bad');
          status.textContent = text.checking;
          try {
            draw(await ctx.invoke('status'));
          } catch (e) {
            status.classList.add('bad');
            status.textContent = text.failed(e instanceof Error ? e.message : String(e));
          }
        };

        const mutate = async (method, app) => {
          if (!app) return;
          try {
            await ctx.invoke(method, [app]);
            await load();
          } catch (e) {
            status.classList.add('bad');
            status.textContent = text.failed(e instanceof Error ? e.message : String(e));
          }
        };

        void load();
      },
    },
    'reader-diagnostics': {
      mount(ctx) {
        const ui = ctx.ui;
        const zh = String(ctx.language ?? 'zh').startsWith('zh');
        const text = {
          refresh: zh ? '刷新' : 'Refresh',
          restart: zh ? '重启读取器' : 'Restart reader',
          restarting: zh ? '正在重启读取器…' : 'Restarting reader…',
          restarted: zh ? '读取器已重启' : 'Reader restarted',
          checking: zh ? '正在读取…' : 'Reading…',
          checked: time => zh ? `读取于 ${time}` : `Read at ${time}`,
          failed: msg => zh ? `读取失败：${msg}` : `Read failed: ${msg}`,
          reader: zh ? '读取器' : 'Reader',
          running: zh ? '运行中' : 'Running',
          stopped: zh ? '未运行' : 'Stopped',
          sessions: zh ? '媒体会话' : 'Media sessions',
          windows: zh ? '窗口候选' : 'Window candidates',
          sessionsDesc: zh ? '系统当前暴露的媒体会话；macOS 下为系统「正在播放」' : 'Media sessions the system exposes; on macOS this is the system Now Playing session',
          reading: zh ? '读取状态' : 'Reading',
          track: zh ? '当前曲目' : 'Track',
          player: zh ? '播放器' : 'Player',
          source: zh ? '来源' : 'Source',
          observed: zh ? '最近观测' : 'Observed',
          updated: zh ? '诊断更新时间' : 'Diagnostics updated',
          priority: zh ? '优先级' : 'Priority',
          priorityDesc: zh ? '靠前的播放器优先；当前播放器仍在播放时会有短暂粘性' : 'Earlier players win; the current player keeps short stickiness while still playing',
          selection: zh ? '本次选择' : 'Selection',
          selected: zh ? '选中' : 'Selected',
          reason: zh ? '原因' : 'Reason',
          sticky: zh ? '粘性' : 'Sticky',
          pending: zh ? '待切换' : 'Pending switch',
          none: zh ? '无' : 'None',
          timeline: zh ? '有时间轴' : 'Timeline',
          noTimeline: zh ? '无进度' : 'No timeline',
          emptySessions: zh ? '没有可用的媒体会话' : 'No media session',
          emptyWindows: zh ? '没有窗口标题候选' : 'No window-title candidate',
          currentEmpty: zh ? '尚未读取到当前曲目' : 'No current track yet',
          invalid: ids => zh
            ? `检测到无法识别的播放器标识：${ids}。通常是读取脚本与播放器清单不同步，可重启读取器或重新安装插件。`
            : `Unrecognized player ids: ${ids}. The reader script may be out of sync; restart the reader or reinstall the plugin.`,
        };
        const reasonLabel = reason => {
          const labels = {
            sticky: zh ? '保持当前播放器（粘性）' : 'Keep current player (sticky)',
            'priority-playing': zh ? '按优先级选择正在播放的会话' : 'Priority picked a playing session',
            'priority-paused': zh ? '按优先级选择暂停会话' : 'Priority picked a paused session',
            'window-sticky': zh ? '保持当前窗口标题来源' : 'Keep current window-title source',
            'window-priority': zh ? '按优先级选择窗口标题' : 'Priority picked a window title',
            mediaramote: zh ? '系统「正在播放」' : 'System Now Playing',
          };
          return labels[reason] || reason || text.none;
        };

        const bar = ui.rowbar();
        const status = ui.msgline('');
        const warning = ui.msgline('');
        const summary = ui.h('div');
        const currentHost = ui.h('div');
        const priorityRow = ui.rowbar();
        const selectionHost = ui.h('div');
        const sessions = ui.table({
          head: zh ? ['播放器', '应用', '状态', '曲目', '歌手', '时间轴'] : ['Player', 'App', 'State', 'Track', 'Artist', 'Timeline'],
          maxHeight: '24vh',
        });
        const windows = ui.table({
          head: zh ? ['播放器', '进程', '窗口标题'] : ['Player', 'Process', 'Window title'],
          maxHeight: '18vh',
        });
        const sessionSection = ui.section(text.sessions, text.sessionsDesc);
        const windowSection = ui.section(text.windows);
        sessionSection.append(priorityRow, sessions.el);
        windowSection.append(windows.el);
        const refresh = ui.button(text.refresh, { size: 'sm', onClick: () => void load() });
        const restart = ui.button(text.restart, { size: 'sm', onClick: () => void restartReader() });
        bar.append(ui.h('span', 'grow'), refresh, restart);
        ctx.root.append(bar, summary, currentHost, sessionSection, windowSection, selectionHost, warning, status);

        const playerName = (priority, id) => {
          const player = (priority || []).find(item => item.id === id);
          return player ? (zh ? player.label : player.labelEn) : (id || '-');
        };
        const stateLabel = value => {
          const name = String(value || '').toLowerCase();
          if (name === 'playing') return zh ? '播放中' : 'Playing';
          if (name === 'paused') return zh ? '已暂停' : 'Paused';
          if (name === 'stopped') return zh ? '已停止' : 'Stopped';
          return value || '-';
        };
        const draw = data => {
          const reader = data?.reader && data.reader.status !== 'unavailable' ? data.reader : null;
          const priority = Array.isArray(data?.priority) ? data.priority : [];
          const sessionRows = Array.isArray(reader?.sessions) ? reader.sessions : [];
          const windowRows = Array.isArray(reader?.windows) ? reader.windows : [];
          const mac = data?.platform === 'darwin';
          summary.replaceChildren(ui.statgrid([
            { k: text.reader, v: reader ? (reader.running ? text.running : text.stopped) : text.stopped, accent: true },
            { k: text.sessions, v: sessionRows.length, unit: zh ? '个' : '' },
            ...(mac ? [] : [{ k: text.windows, v: windowRows.length, unit: zh ? '个' : '' }]),
          ]));
          const current = data?.current;
          currentHost.replaceChildren(current ? ui.kv([
            { k: text.reading, v: data.reading || '-' },
            { k: text.track, v: `${current.title}${current.artist ? ' - ' + current.artist : ''}` },
            { k: text.player, v: current.playerLabel || playerName(priority, current.player) },
            { k: text.source, v: current.method === 'mediaremote' ? (zh ? '系统「正在播放」' : 'System Now Playing') : (current.method || '-') },
            { k: text.observed, v: data.observedAt ? new Date(data.observedAt).toLocaleTimeString() : '-' },
            { k: text.updated, v: reader?.updatedAt ? new Date(reader.updatedAt).toLocaleTimeString() : '-' },
          ]) : ui.placeholder(text.currentEmpty));

          priorityRow.replaceChildren();
          priorityRow.style.display = mac ? 'none' : '';
          for (const [index, item] of priority.entries()) {
            const pill = ui.pill(`${index + 1} ${zh ? item.label : item.labelEn}`, 'plain');
            priorityRow.append(pill);
            if (!item.timeline) priorityRow.append(ui.pill(text.noTimeline, 'plain'));
          }
          if (!priority.length) priorityRow.append(ui.pill(text.none, 'plain'));

          sessions.clear(sessionRows.length ? '' : text.emptySessions);
          for (const session of sessionRows) {
            sessions.addRow([
              playerName(priority, session.player), session.app || '-', stateLabel(session.status),
              session.title || '-', session.artist || '-', session.timeline ? text.timeline : text.noTimeline,
            ]);
          }
          windows.clear(windowRows.length ? '' : text.emptyWindows);
          windowSection.style.display = mac ? 'none' : '';
          for (const window of windowRows) {
            windows.addRow([playerName(priority, window.player), window.app || '-', window.title || '-']);
          }
          const selection = reader?.selection;
          const selector = reader?.selector || {};
          const selectionRows = [
            { k: text.selected, v: selection ? `${playerName(priority, selection.player)} · ${selection.app}` : text.none },
            { k: text.reason, v: reasonLabel(selection?.reason) },
          ];
          if (!mac) selectionRows.push(
            { k: text.sticky, v: selector.sticky ? `${playerName(priority, selector.sticky.player)} · ${selector.sticky.app}（${selector.sticky.method}）` : text.none },
            { k: text.pending, v: selector.pending ? `${playerName(priority, selector.pending.player)} · ${selector.pending.app}（${selector.pending.count}）` : text.none },
          );
          selectionHost.replaceChildren(ui.kv(selectionRows));
          const invalid = Array.isArray(reader?.invalidPlayers) ? reader.invalidPlayers : [];
          if (invalid.length) {
            warning.classList.add('bad');
            warning.textContent = text.invalid(invalid.join('、'));
          } else {
            warning.classList.remove('bad');
            warning.textContent = '';
          }
          if (data?.error) {
            status.classList.add('bad');
            status.textContent = text.failed(data.error);
          } else {
            status.classList.remove('bad');
            status.textContent = text.checked(new Date().toLocaleTimeString());
          }
        };

        const load = async () => {
          status.classList.remove('bad');
          status.textContent = text.checking;
          try {
            draw(await ctx.invoke('snapshot'));
          } catch (e) {
            status.classList.add('bad');
            status.textContent = text.failed(e instanceof Error ? e.message : String(e));
          }
        };
        const restartReader = async () => {
          status.classList.remove('bad');
          status.textContent = text.restarting;
          restart.disabled = true;
          try {
            const result = await ctx.invoke('restart');
            status.textContent = result?.status === 'ok' ? text.restarted : text.failed(result?.reason || '');
            await load();
          } catch (e) {
            status.classList.add('bad');
            status.textContent = text.failed(e instanceof Error ? e.message : String(e));
          } finally {
            restart.disabled = false;
          }
        };

        void load();
        ctx.interval(() => void load(), 2000);
      },
    },
    'live-status': {
      mount(ctx) {
        const ui = ctx.ui;
        const zh = String(ctx.language ?? 'zh').startsWith('zh');
        const table = ui.h('div');
        const note = ui.msgline('');
        ctx.root.append(table, note);

        const draw = (s) => {
          table.replaceChildren(ui.kv([
            { k: zh ? '读取状态' : 'Reader', v: s.reading },
            { k: zh ? '当前曲目' : 'Track', v: s.track },
            { k: zh ? '播放状态' : 'Playback', v: s.playback },
            { k: zh ? '来源' : 'Source', v: s.method || '-' },
            { k: zh ? '陪听' : 'Commentary', v: s.commentary },
            { k: zh ? '分段陪听' : 'Segments', v: s.segments || '已关闭' },
            { k: zh ? '下一段' : 'Next segment', v: s.nextSegment || '—' },
            { k: zh ? '安静时段' : 'Quiet hours', v: s.quiet || '正常' },
            { k: zh ? '动作提示' : 'Action hints', v: s.actions || '已关闭' },
            { k: zh ? '评论区' : 'Comments', v: s.comment },
            { k: zh ? '歌手资料' : 'Artist', v: s.artist },
            { k: zh ? '歌曲背景' : 'Song', v: s.song || '未启用' },
            { k: zh ? '歌词' : 'Lyrics', v: s.lyrics || '未启用' },
            { k: zh ? '偏好记忆' : 'Preferences', v: s.preferences || '未启用' },
            { k: zh ? '互动频率' : 'Cadence', v: s.interaction || '未启用' },
            { k: zh ? '听歌记录' : 'Listening', v: s.listening || '未启用' },
            { k: zh ? '听歌口味' : 'Taste', v: s.taste || '未启用' },
            { k: zh ? '单曲笔记' : 'Notes', v: s.notes || '未启用' },
            { k: zh ? '听感/曲风' : 'Tags', v: s.tags || '未启用' },
            { k: zh ? '本次已请求评论' : 'Requests', v: String(s.requests) },
          ]));
          note.textContent = s.observedAt
            ? (zh ? `最近观测 ${new Date(s.observedAt).toLocaleTimeString()}` : `Observed ${new Date(s.observedAt).toLocaleTimeString()}`)
            : (zh ? '尚未观测到播放状态' : 'No observation yet');
          note.classList.remove('bad');
        };

        const tick = async () => {
          try {
            draw(await ctx.invoke('snapshot'));
          } catch (e) {
            note.classList.add('bad');
            note.textContent = e instanceof Error ? e.message : String(e);
          }
        };

        void tick();
        ctx.interval(() => void tick(), 2000);
      },
    },
    'listening-ranking': {
      mount(ctx) {
        const ui = ctx.ui;
        const zh = String(ctx.language ?? 'zh').startsWith('zh');
        let view = 'tracks';
        let last = null;
        let draw = () => {};
        const statsHost = ui.h('div');
        const note = ui.msgline('');
        const tabs = ui.segmented([
          { value: 'tracks', label: zh ? '歌曲榜' : 'Songs' },
          { value: 'artists', label: zh ? '歌手榜' : 'Artists' },
        ], {
          value: 'tracks', size: 'sm',
          onSelect: value => { view = value; if (last) draw(last); },
        });
        const bar = ui.rowbar();
        bar.append(tabs.el, ui.chip(zh ? '按播放次数' : 'By plays', 'plain'));

        const songPodium = ui.statgrid();
        const artistPodium = ui.statgrid();
        const songs = ui.table({
          head: zh ? ['#', '歌曲', '歌手', '播放', '最近'] : ['#', 'Song', 'Artist', 'Plays', 'Last'],
          maxHeight: '38vh',
        });
        const artists = ui.table({
          head: zh ? ['#', '歌手', '播放', '最近'] : ['#', 'Artist', 'Plays', 'Last'],
          maxHeight: '30vh',
        });
        const songSection = ui.section(zh ? '常听歌曲' : 'Top songs', zh ? '前三名单独展示，其余按名次排列' : 'Top 3 highlighted, the rest ranked');
        songSection.append(songPodium, songs.el);
        const artistSection = ui.section(zh ? '常听歌手' : 'Top artists', zh ? '前三名单独展示，其余按名次排列' : 'Top 3 highlighted, the rest ranked');
        artistSection.append(artistPodium, artists.el);
        ctx.root.append(statsHost, bar, songSection, artistSection, note);

        const date = (v) => {
          const d = new Date(v);
          return Number.isNaN(d.getTime()) ? '-' : d.toLocaleDateString();
        };
        const podium = (host, items, title, desc) => {
          host.replaceChildren();
          for (const item of items.slice(0, 3)) {
            const card = ui.sheet({ title: `#${item.rank} ${title(item)}`, desc: desc(item) });
            card.body.append(ui.stat({
              k: zh ? '播放' : 'Plays', v: item.count, unit: zh ? '次' : 'plays', accent: item.rank === 1,
            }));
            host.append(card.el);
          }
        };
        const fill = (table, items, row, empty) => {
          table.clear(items.length === 0 ? empty : items.length <= 3
            ? (zh ? '没有更多名次' : 'No more ranks')
            : (zh ? '前三名已在上方展示' : 'Top 3 shown above'));
          const max = items[0]?.count || 1;
          for (const item of items.slice(3)) {
            const rank = ui.chip(String(item.rank), 'plain');
            const plays = ui.progress({
              value: item.count, max, tone: 'plain',
              format: value => `${value} ${zh ? '次' : 'plays'}`,
            });
            table.addRow([rank, ...row(item, plays.el)]);
          }
        };
        draw = (s) => {
          last = s;
          const limits = s.limits || { tracks: 0, artists: 0, rankTracks: 0, rankArtists: 0 };
          statsHost.replaceChildren(ui.statgrid([
            { k: zh ? '总播放' : 'Total plays', v: s.totalPlays ?? 0, unit: zh ? '次' : 'plays', accent: true },
            { k: zh ? '收录歌曲' : 'Stored songs', v: s.storedTracks ?? 0, unit: zh ? '首' : 'tracks' },
            { k: zh ? '收录歌手' : 'Stored artists', v: s.storedArtists ?? 0, unit: zh ? '位' : 'artists' },
            { k: zh ? '显示范围' : 'Display range', v: limits.rankTracks, unit: zh ? `首 / ${limits.rankArtists} 位` : `songs / ${limits.rankArtists} artists` },
          ]));
          songSection.hidden = view !== 'tracks';
          artistSection.hidden = view !== 'artists';
          const tracks = s.tracks || [];
          const artistList = s.artists || [];
          podium(songPodium, tracks, t => t.title, t => `${t.artist || '-'} · ${date(t.lastAt)}`);
          podium(artistPodium, artistList, a => a.name, a => date(a.lastAt));
          fill(songs, tracks, (t, plays) => [t.title, t.artist || '-', plays, date(t.lastAt)], zh ? '还没有听歌记录' : 'No listening history yet');
          fill(artists, artistList, (a, plays) => [a.name, plays, date(a.lastAt)], zh ? '还没有歌手记录' : 'No artist history yet');
          if (s.status === 'unavailable') {
            note.classList.add('bad');
            note.textContent = zh ? '听歌记忆未启用' : 'Listening memory unavailable';
            return;
          }
          note.classList.remove('bad');
          note.textContent = zh
            ? `共 ${s.totalPlays ?? 0} 次播放 · 显示前 ${limits.rankTracks} 首 / 前 ${limits.rankArtists} 位 · 更新于 ${new Date().toLocaleTimeString()}`
            : `${s.totalPlays ?? 0} plays · top ${limits.rankTracks} songs / ${limits.rankArtists} artists · updated ${new Date().toLocaleTimeString()}`;
        };
        const tick = async () => {
          try {
            draw(await ctx.invoke('snapshot'));
          } catch (e) {
            note.classList.add('bad');
            note.textContent = e instanceof Error ? e.message : String(e);
          }
        };
        void tick();
        ctx.interval(() => void tick(), 5000);
      },
    },
    'profile-analysis': {
      mount(ctx) {
        const ui = ctx.ui;
        const zh = String(ctx.language ?? 'zh').startsWith('zh');
        let windowValue = '90';
        let refresh = async () => {};
        let lastSnapshot = null;
        let monthValue = (() => {
          const now = new Date();
          return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        })();
        let monthData = null;
        let dayData = null;
        let selectedDate = '';
        let loadMonth = async () => {};
        const note = ui.msgline('');
        const windows = ui.segmented([
          { value: '7', label: zh ? '7 天' : '7d' },
          { value: '30', label: zh ? '30 天' : '30d' },
          { value: '90', label: zh ? '90 天' : '90d' },
          { value: 'all', label: zh ? '全部' : 'All' },
        ], {
          value: '90', size: 'sm',
          onSelect: value => { windowValue = value; void refresh(); },
        });
        const bar = ui.rowbar();
        const exportJson = ui.button(zh ? '导出 JSON' : 'Export JSON', { size: 'sm', onClick: () => exportData('json') });
        const exportCsv = ui.button(zh ? '导出 CSV' : 'Export CSV', { size: 'sm', onClick: () => exportData('csv') });
        bar.append(windows.el, ui.chip(zh ? '从听歌记录汇总' : 'From listening log', 'plain'), ui.h('span', 'grow'), exportJson, exportCsv);

        const statsHost = ui.h('div');
        const hourChart = ui.h('div');
        const dayChart = ui.h('div');
        const monthBar = ui.rowbar();
        const dayDetail = ui.h('div');
        const artistTable = ui.table({ head: zh ? ['#', '歌手', '播放'] : ['#', 'Artist', 'Plays'], maxHeight: '26vh' });
        const genreTable = ui.table({ head: zh ? ['#', '曲风', '播放', '占比'] : ['#', 'Genre', 'Plays', 'Share'], maxHeight: '26vh' });
        const repeatTable = ui.table({ head: zh ? ['#', '歌曲', '歌手', '播放'] : ['#', 'Song', 'Artist', 'Plays'], maxHeight: '26vh' });
        const playerTable = ui.table({ head: zh ? ['播放器', '播放', '占比', '活跃天数', '最近', '常听歌手'] : ['Player', 'Plays', 'Share', 'Days', 'Last', 'Top artists'], maxHeight: '24vh' });
        const playerPie = ui.h('div');
        const genrePie = ui.h('div');
        const playerLegend = ui.h('div');
        const playerHost = ui.h('div');
        const tasteHost = ui.h('div');

        const hourSheet = ui.foldSheet('profile-hours', { title: zh ? '时段分布' : 'Listening hours', desc: zh ? '按 24 小时汇总播放次数，不做人格判断' : 'Plays by hour of day', defaultOpen: true });
        hourSheet.body.append(hourChart);
        const daySheet = ui.foldSheet('profile-days', { title: zh ? '每日播放' : 'Daily plays', desc: zh ? '按日历显示每天的播放次数，颜色越深播放越多，悬停可看日期与次数；点击某天查看当天曲目' : 'Calendar of daily play counts; darker means more plays, hover for date and count, click a day for its tracks', defaultOpen: true });
        daySheet.body.append(monthBar, dayChart, dayDetail);
        const artistSheet = ui.foldSheet('profile-artists', { title: zh ? '常听歌手' : 'Top artists', desc: zh ? '所选窗口内的播放次数' : 'Within the selected window', defaultOpen: true });
        artistSheet.body.append(artistTable.el);
        const genreSheet = ui.foldSheet('profile-genres', { title: zh ? '常听曲风' : 'Top genres', desc: zh ? '饼图取前五，列表从歌曲百科曲风与手动标签汇总；多标签曲风会重复计入' : 'Pie shows the top five; list from song wiki genres and manual tags; multi-genre tracks count in each genre', defaultOpen: true });
        genrePie.style.width = '150px';
        genrePie.style.height = '150px';
        genrePie.style.borderRadius = '50%';
        genrePie.style.flex = '0 0 auto';
        genrePie.style.transition = 'transform .55s ease, opacity .55s ease';
        const genreChart = ui.h('div');
        genreChart.style.display = 'flex';
        genreChart.style.flexWrap = 'wrap';
        genreChart.style.alignItems = 'center';
        genreChart.style.gap = '18px';
        const genreTableWrap = ui.h('div');
        genreTableWrap.style.flex = '1';
        genreTableWrap.style.minWidth = '220px';
        genreTableWrap.append(genreTable.el);
        genreChart.append(genrePie, genreTableWrap);
        genreSheet.body.append(genreChart);
        const repeatSheet = ui.foldSheet('profile-repeat', { title: zh ? '循环曲' : 'Repeat tracks', desc: zh ? '窗口内播放两次以上' : 'Played at least twice', defaultOpen: true });
        repeatSheet.body.append(repeatTable.el);
        const playerSheet = ui.foldSheet('profile-players', { title: zh ? '播放器占比' : 'Player share', desc: zh ? '按播放次数占比' : 'Share by plays', defaultOpen: true });
        playerHost.style.display = 'flex';
        playerHost.style.flexWrap = 'wrap';
        playerHost.style.alignItems = 'center';
        playerHost.style.gap = '18px';
        playerPie.style.width = '150px';
        playerPie.style.height = '150px';
        playerPie.style.borderRadius = '50%';
        playerPie.style.flex = '0 0 auto';
        playerPie.style.transition = 'transform .55s ease, opacity .55s ease';
        playerLegend.style.display = 'flex';
        playerLegend.style.flexDirection = 'column';
        playerLegend.style.gap = '7px';
        playerLegend.style.minWidth = '180px';
        playerLegend.style.flex = '1';
        playerHost.append(playerPie, playerLegend);
        playerSheet.body.append(playerHost);
        const breakdownSheet = ui.foldSheet('profile-player-breakdown', { title: zh ? '播放器拆分' : 'Per-player breakdown', desc: zh ? '按客户端汇总播放次数、活跃天数与常听歌手；旧记录没有客户端归属的播放不参与；未保存的客户端也会列入' : 'Plays, active days and top artists per client; plays without client attribution are excluded; unsaved clients are included', defaultOpen: true });
        breakdownSheet.body.append(playerTable.el);
        const tasteSheet = ui.foldSheet('profile-taste', { title: zh ? '口味画像' : 'Taste profile', desc: zh ? '只根据本机听歌记录和明确偏好，不做人格定论' : 'From local listening data and explicit preferences only', defaultOpen: true });
        tasteSheet.body.append(tasteHost);

        ctx.root.append(statsHost, bar, hourSheet.el, daySheet.el, artistSheet.el, genreSheet.el, repeatSheet.el, playerSheet.el, breakdownSheet.el, tasteSheet.el, note);

        const label = app => (app || '-').replace(/\.exe$/i, '');
        const date = value => {
          const d = new Date(`${value}T00:00:00`);
          return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString();
        };
        const bars = (table, items, row, empty) => {
          table.clear(items.length ? '' : empty);
          const max = Math.max(1, ...items.map(item => item.count));
          for (const item of items) {
            const progress = ui.progress({ value: item.count, max, tone: 'plain', format: value => String(value) });
            table.addRow(row(item, progress.el));
          }
        };
        const PALETTE = ['#5b8cff', '#ff8a5b', '#4cc38a', '#b07cff', '#f5c542', '#ff6b9a'];
        const drawHourChart = (host, items) => {
          host.replaceChildren();
          const wrap = ui.h('div');
          wrap.style.display = 'flex';
          wrap.style.alignItems = 'flex-end';
          wrap.style.gap = '3px';
          wrap.style.height = '160px';
          wrap.style.padding = '8px 2px 0';
          const max = Math.max(1, ...items.map(item => item.count));
          for (const item of items) {
            const col = ui.h('div');
            col.style.flex = '1';
            col.style.minWidth = '4px';
            col.style.height = '100%';
            col.style.display = 'flex';
            col.style.flexDirection = 'column';
            col.style.justifyContent = 'flex-end';
            col.style.alignItems = 'center';
            col.title = `${String(item.hour).padStart(2, '0')}:00 · ${item.count}`;
            const area = ui.h('div');
            area.style.width = '100%';
            area.style.flex = '1';
            area.style.display = 'flex';
            area.style.alignItems = 'flex-end';
            area.style.borderBottom = '1px solid rgba(128,128,128,.28)';
            const fill = ui.h('div');
            fill.style.width = '100%';
            fill.style.height = '0';
            fill.style.background = 'var(--accent, #5b8cff)';
            fill.style.borderRadius = '3px 3px 0 0';
            fill.style.transition = 'height .7s cubic-bezier(.2,.8,.2,1)';
            area.append(fill);
            const lab = ui.h('div');
            lab.textContent = item.hour % 3 === 0 ? String(item.hour) : '';
            lab.style.height = '14px';
            lab.style.lineHeight = '14px';
            lab.style.fontSize = '9px';
            lab.style.opacity = '.55';
            lab.style.whiteSpace = 'nowrap';
            col.append(area, lab);
            wrap.append(col);
            requestAnimationFrame(() => {
              fill.style.height = `${Math.round((item.count / max) * 100)}%`;
            });
          }
          host.append(wrap);
        };
        const dayKey = value => {
          const d = new Date(value);
          return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        };
        const drawCalendar = (host, daily, days, zh) => {
          host.replaceChildren();
          const plays = new Map((daily || []).map(item => [item.date, item.plays || 0]));
          if (!plays.size) {
            host.append(ui.h('div', 'tdesc', zh ? '还没有逐日记录' : 'No daily data yet'));
            return;
          }
          const today = new Date();
          today.setHours(0, 0, 0, 0);
          const start = new Date(today);
          start.setDate(start.getDate() - Math.max(1, days) + 1);
          const gridStart = new Date(start);
          gridStart.setDate(gridStart.getDate() - gridStart.getDay());
          const gridEnd = new Date(today);
          gridEnd.setDate(gridEnd.getDate() + (6 - gridEnd.getDay()));
          const weeks = Math.max(1, Math.round((gridEnd - gridStart) / 604_800_000) + 1);
          const max = Math.max(1, ...plays.values());
          const level = count => {
            if (!count) return 0;
            if (count <= max * 0.25) return 1;
            if (count <= max * 0.5) return 2;
            if (count <= max * 0.75) return 3;
            return 4;
          };
          const opacity = [0.18, 0.38, 0.62, 0.82, 1];
          const box = ui.h('div');
          box.style.display = 'flex';
          box.style.flexDirection = 'column';
          box.style.gap = '4px';
          box.style.overflowX = 'auto';
          box.style.padding = '2px 0 4px';
          const monthRow = ui.h('div');
          monthRow.style.display = 'grid';
          monthRow.style.gridTemplateColumns = `repeat(${weeks}, 12px)`;
          monthRow.style.gap = '3px';
          monthRow.style.height = '16px';
          monthRow.style.marginLeft = '18px';
          let lastMonth = -1;
          for (let week = 0; week < weeks; ++week) {
            const cell = ui.h('div');
            const first = new Date(gridStart);
            first.setDate(first.getDate() + week * 7);
            if (first < start) first.setTime(start.getTime());
            const month = first.getMonth();
            if (month !== lastMonth) {
              lastMonth = month;
              cell.textContent = `${month + 1} ${zh ? '月' : 'mo'}`;
              cell.style.fontSize = '9px';
              cell.style.opacity = '.6';
              cell.style.whiteSpace = 'nowrap';
            }
            monthRow.append(cell);
          }
          const body = ui.h('div');
          body.style.display = 'flex';
          body.style.gap = '4px';
          const weekdays = ui.h('div');
          weekdays.style.display = 'grid';
          weekdays.style.gridTemplateRows = 'repeat(7, 12px)';
          weekdays.style.gap = '3px';
          weekdays.style.width = '14px';
          for (let row = 0; row < 7; ++row) {
            const label = ui.h('div');
            label.textContent = row === 1 ? (zh ? '一' : 'M') : row === 3 ? (zh ? '三' : 'W') : row === 5 ? (zh ? '五' : 'F') : '';
            label.style.fontSize = '9px';
            label.style.lineHeight = '12px';
            label.style.opacity = '.5';
            label.style.textAlign = 'right';
            weekdays.append(label);
          }
          const grid = ui.h('div');
          grid.style.display = 'grid';
          grid.style.gridAutoFlow = 'column';
          grid.style.gridTemplateRows = 'repeat(7, 12px)';
          grid.style.gridTemplateColumns = `repeat(${weeks}, 12px)`;
          grid.style.gap = '3px';
          const cells = weeks * 7;
          for (let index = 0; index < cells; ++index) {
            const cell = ui.h('div');
            cell.style.width = '12px';
            cell.style.height = '12px';
            cell.style.borderRadius = '2px';
            cell.style.background = 'rgba(128,128,128,.14)';
            const date = new Date(gridStart);
            date.setDate(date.getDate() + index);
            if (date < start || date > today) {
              cell.style.visibility = 'hidden';
            } else {
              const key = dayKey(date);
              const count = plays.get(key) || 0;
              if (count) {
                cell.style.background = 'var(--accent, #5b8cff)';
                cell.style.opacity = String(opacity[level(count)]);
                cell.title = `${key} · ${count} ${zh ? '次' : 'plays'}`;
              } else {
                cell.title = `${key} · ${zh ? '没有播放' : 'no plays'}`;
              }
            }
            grid.append(cell);
          }
          body.append(weekdays, grid);
          const legend = ui.h('div');
          legend.style.display = 'flex';
          legend.style.alignItems = 'center';
          legend.style.gap = '4px';
          legend.style.justifyContent = 'flex-end';
          legend.style.fontSize = '9px';
          legend.style.opacity = '.6';
          legend.append(ui.h('span', '', zh ? '少' : 'Less'));
          for (let i = 0; i < 5; ++i) {
            const dot = ui.h('div');
            dot.style.width = '10px';
            dot.style.height = '10px';
            dot.style.borderRadius = '2px';
            dot.style.background = i === 0 ? 'rgba(128,128,128,.14)' : 'var(--accent, #5b8cff)';
            dot.style.opacity = i === 0 ? '1' : String(opacity[i]);
            legend.append(dot);
          }
          legend.append(ui.h('span', '', zh ? '多' : 'More'));
          box.append(monthRow, body, legend);
          host.append(box);
        };
        const drawMonthCalendar = (host, month, days, selected, onPick) => {
          host.replaceChildren();
          const [year, monthNumber] = String(month || '').split('-').map(Number);
          if (!year || !monthNumber) return;
          const plays = new Map((days || []).map(item => [item.date, item.plays || 0]));
          const first = new Date(year, monthNumber - 1, 1);
          const total = new Date(year, monthNumber, 0).getDate();
          const max = Math.max(1, ...plays.values());
          const level = count => {
            if (!count) return 0;
            if (count <= max * 0.25) return 1;
            if (count <= max * 0.5) return 2;
            if (count <= max * 0.75) return 3;
            return 4;
          };
          const percent = [0, 22, 38, 58, 82];
          const wrap = ui.h('div');
          wrap.style.maxWidth = '430px';
          const head = ui.h('div');
          head.style.display = 'grid';
          head.style.gridTemplateColumns = 'repeat(7, minmax(30px, 1fr))';
          head.style.gap = '4px';
          head.style.marginBottom = '4px';
          for (const name of zh ? ['日', '一', '二', '三', '四', '五', '六'] : ['S', 'M', 'T', 'W', 'T', 'F', 'S']) {
            const cell = ui.h('div', '', name);
            cell.style.fontSize = '9px';
            cell.style.opacity = '.5';
            cell.style.textAlign = 'center';
            head.append(cell);
          }
          const grid = ui.h('div');
          grid.style.display = 'grid';
          grid.style.gridTemplateColumns = 'repeat(7, minmax(30px, 1fr))';
          grid.style.gap = '4px';
          for (let i = 0; i < first.getDay(); ++i) grid.append(ui.h('div'));
          const now = new Date();
          const todayKey = dayKey(now);
          for (let day = 1; day <= total; ++day) {
            const date = `${month}-${String(day).padStart(2, '0')}`;
            const count = plays.get(date) || 0;
            const cell = ui.h('div');
            cell.style.minHeight = '42px';
            cell.style.borderRadius = '5px';
            cell.style.padding = '4px';
            cell.style.background = 'rgba(128,128,128,.10)';
            if (count) cell.style.background = `color-mix(in srgb, var(--accent, #5b8cff) ${percent[level(count)]}%, transparent)`;
            if (date === todayKey) cell.style.border = '1px solid rgba(128,128,128,.45)';
            if (date === selected) {
              cell.style.outline = '1px solid var(--accent, #5b8cff)';
              cell.style.outlineOffset = '1px';
            }
            cell.style.cursor = 'pointer';
            cell.title = `${date} · ${count} ${zh ? '次' : 'plays'}`;
            const number = ui.h('div', '', String(day));
            number.style.fontSize = '10px';
            number.style.opacity = '.72';
            const value = ui.h('div', '', count ? String(count) : '');
            value.style.fontSize = '9px';
            value.style.opacity = '.55';
            value.style.textAlign = 'right';
            cell.append(number, value);
            cell.addEventListener('click', () => onPick(date));
            grid.append(cell);
          }
          wrap.append(head, grid);
          host.append(wrap);
        };
        const drawDayDetail = (host, day, zh) => {
          host.replaceChildren();
          if (!day || day.status === 'empty' || !day.date) {
            host.append(ui.h('div', 'tdesc', zh ? '点击日历中的日期查看当天曲目' : 'Click a date in the calendar to see its tracks'));
            return;
          }
          host.append(ui.h('div', 'tdesc', `${day.date} · ${day.plays ?? 0} ${zh ? '次播放' : 'plays'}`));
          const table = ui.table({ head: zh ? ['歌曲', '歌手', '专辑', '播放'] : ['Track', 'Artist', 'Album', 'Plays'], maxHeight: '22vh' });
          const tracks = [...(day.tracks || [])].sort((a, b) => b.count - a.count || a.title.localeCompare(b.title));
          table.clear(tracks.length ? '' : (zh ? '这一天没有曲目明细' : 'No track detail for this day'));
          for (const track of tracks) table.addRow([track.title || '-', track.artist || '-', track.album || '-', track.count]);
          host.append(table.el);
          const players = (day.players || []).filter(item => item.app && item.app !== 'unknown')
            .map(item => `${label(item.app)} ${item.count}`).join(' · ');
          if (players) host.append(ui.h('div', 'tdesc', `${zh ? '客户端' : 'Clients'}：${players}`));
        };
        const drawPie = players => {
          playerLegend.replaceChildren();
          if (!players.length) {
            playerPie.style.background = '#8883';
            playerPie.style.opacity = '.35';
            playerPie.style.transform = 'scale(1)';
            playerLegend.append(ui.h('div', 'tdesc', zh ? '还没有播放器记录' : 'No player data yet'));
            return;
          }
          let start = 0;
          const stops = [];
          players.forEach((item, index) => {
            const from = start;
            const to = start + (item.share || 0) * 100;
            stops.push(`${PALETTE[index % PALETTE.length]} ${from}% ${to}%`);
            start = to;
          });
          if (start < 100) stops.push(`#8883 ${start}% 100%`);
          playerPie.style.background = `conic-gradient(${stops.join(', ')})`;
          playerPie.style.opacity = '0';
          playerPie.style.transform = 'scale(.85)';
          requestAnimationFrame(() => {
            playerPie.style.opacity = '1';
            playerPie.style.transform = 'scale(1)';
          });
          players.forEach((item, index) => {
            const row = ui.h('div');
            row.style.display = 'flex';
            row.style.alignItems = 'center';
            row.style.gap = '8px';
            const dot = ui.h('span');
            dot.style.width = '10px';
            dot.style.height = '10px';
            dot.style.borderRadius = '50%';
            dot.style.background = PALETTE[index % PALETTE.length];
            const name = ui.h('span');
            name.textContent = label(item.app);
            name.style.flex = '1';
            const value = ui.h('span');
            value.textContent = `${item.count} · ${Math.round((item.share || 0) * 100)}%`;
            value.style.opacity = '.65';
            row.append(dot, name, value);
            playerLegend.append(row);
          });
        };
        const drawGenrePie = genres => {
          const top = genres.slice(0, 5);
          if (!top.length) {
            genrePie.style.background = '#8883';
            genrePie.style.opacity = '.35';
            genrePie.style.transform = 'scale(1)';
            return;
          }
          const total = top.reduce((sum, item) => sum + (item.share || 0), 0) || 1;
          let start = 0;
          const stops = [];
          top.forEach((item, index) => {
            const from = start;
            const to = start + ((item.share || 0) / total) * 100;
            stops.push(`${PALETTE[index % PALETTE.length]} ${from}% ${to}%`);
            start = to;
          });
          if (start < 100) stops.push(`#8883 ${start}% 100%`);
          genrePie.style.background = `conic-gradient(${stops.join(', ')})`;
          genrePie.style.opacity = '0';
          genrePie.style.transform = 'scale(.85)';
          requestAnimationFrame(() => {
            genrePie.style.opacity = '1';
            genrePie.style.transform = 'scale(1)';
          });
        };
        const draw = s => {
          lastSnapshot = s;
          const cumulative = s.scope === 'cumulative';
          const mixed = s.scope === 'mixed';
          const topArtist = s.topArtists?.[0];
          const topGenre = s.topGenres?.[0];
          const topPlayer = s.players?.[0];
          statsHost.replaceChildren(ui.statgrid([
            { k: zh ? (cumulative ? '累计播放' : '总播放') : (cumulative ? 'All-time plays' : 'Total plays'), v: s.totalPlays ?? 0, unit: zh ? '次' : 'plays', accent: true },
            { k: zh ? '记录天数' : 'Recorded days', v: cumulative ? '—' : s.recordedDays ?? 0, unit: cumulative ? undefined : (zh ? '天' : 'days') },
            { k: zh ? '常听歌手' : 'Top artist', v: topArtist?.name || '—' },
            { k: zh ? '常听曲风' : 'Top genre', v: topGenre?.name || '—' },
            { k: zh ? '常用播放器' : 'Top player', v: topPlayer ? label(topPlayer.app) : '—' },
          ]));
          if (cumulative) {
            statsHost.append(ui.h('div', 'tdesc', zh
              ? '逐日记录从本次更新后开始：总播放、常听歌手、循环曲与曲风来自之前的累计排名；时段、每日与播放器图表会随新播放逐步补齐。'
              : 'Per-day logging starts with this update: totals, top artists, repeat tracks and genres come from earlier cumulative ranking; hour, daily and player charts fill in as new plays are logged.'));
          } else if (mixed) {
            statsHost.append(ui.h('div', 'tdesc', zh
              ? `其中 ${s.earlierPlays ?? 0} 次播放来自更新前的累计记录，没有逐日日期；总播放、常听歌手、循环曲与曲风已合并，时段、每日与播放器图表只统计更新后的记录；曲风占比只统计有曲风标签的播放。`
              : `${s.earlierPlays ?? 0} plays come from pre-update cumulative records without per-day dates; totals, top artists, repeat tracks and genres are merged, while hour, daily and player charts only count records after the update; genre shares only count plays with genre tags.`));
          }
          const hours = s.hours || [];
          drawHourChart(hourChart, hours);
          const peak = hours.reduce((best, item) => item.count > best.count ? item : best, { hour: -1, count: 0 });
          hourSheet.note.textContent = peak.count
            ? `${zh ? '峰值' : 'Peak'} ${String(peak.hour).padStart(2, '0')}:00 · ${peak.count} ${zh ? '次' : 'plays'}`
            : (zh ? '还没有时段记录' : 'No hour data yet');
          const breakdown = s.playerBreakdown || [];
          playerTable.clear(breakdown.length ? '' : (zh ? '还没有客户端归属记录' : 'No player attribution yet'));
          for (const item of breakdown) {
            playerTable.addRow([
              label(item.app),
              item.plays,
              `${Math.round((item.share || 0) * 100)}%`,
              item.days,
              item.lastAt || '-',
              (item.topArtists || []).map(artist => `${artist.name}（${artist.count}）`).join('、') || '-',
            ]);
          }
          breakdownSheet.note.textContent = breakdown.length
            ? `${breakdown.length} ${zh ? '个客户端' : 'clients'}`
            : (zh ? '还没有客户端归属记录' : 'No player attribution yet');
          const artists = s.topArtists || [];
          bars(artistTable, artists, (item, plays) => [ui.chip(String(artists.indexOf(item) + 1), 'plain'), item.name, plays],
            zh ? '还没有常听歌手' : 'No top artists yet');
          artistSheet.note.textContent = artists.length ? `${artists.length} ${zh ? '位歌手' : 'artists'}` : (zh ? '还没有常听歌手' : 'No top artists yet');
          const genres = s.topGenres || [];
          drawGenrePie(genres);
          genreTable.clear(genres.length ? '' : (zh ? '还没有曲风数据' : 'No genre data yet'));
          const genreMax = Math.max(1, ...genres.map(item => item.count));
          genres.forEach((item, index) => {
            const chip = ui.chip(String(index + 1), 'plain');
            if (index < 5) {
              chip.style.background = PALETTE[index % PALETTE.length];
              chip.style.color = '#fff';
            }
            const progress = ui.progress({ value: item.count, max: genreMax, tone: 'plain', format: value => String(value) });
            genreTable.addRow([chip, item.name, progress.el, `${Math.round((item.share || 0) * 100)}%`]);
          });
          genreSheet.note.textContent = genres.length
            ? `${zh ? '饼图前' : 'Pie top'} ${Math.min(5, genres.length)} · ${genres.length} ${zh ? '种曲风' : 'genres'}`
            : (zh ? '还没有曲风数据' : 'No genre data yet');
          const repeats = s.repeatTracks || [];
          bars(repeatTable, repeats, (item, plays) => [ui.chip(String(repeats.indexOf(item) + 1), 'plain'), item.title, item.artist || '-', plays],
            zh ? '还没有循环曲' : 'No repeat tracks yet');
          repeatSheet.note.textContent = repeats.length ? `${repeats.length} ${zh ? '首循环曲' : 'repeat tracks'}` : (zh ? '还没有循环曲' : 'No repeat tracks yet');
          const players = s.players || [];
          drawPie(players);
          playerSheet.note.textContent = players.length ? `${players.length} ${zh ? '个播放器' : 'players'}` : (zh ? '还没有播放器记录' : 'No player data yet');
          tasteHost.replaceChildren();
          const tags = s.tasteTags || [];
          if (tags.length) {
            const pills = ui.h('div');
            for (const tag of tags) pills.append(ui.pill(tag, 'plain'));
            tasteHost.append(pills);
          }
          if (s.summary) tasteHost.append(ui.h('div', 'tdesc', s.summary));
          const prefs = s.preferences || {};
          tasteHost.append(ui.h('div', 'tdesc', zh
            ? `明确偏好 ${prefs.count ?? 0} 条 · 互动频率 ${prefs.interactionLabel || '正常'} · 单曲笔记 ${s.totals?.notes ?? '—'} · 听感与曲风标签 ${s.totals?.tags ?? '—'}`
            : `Explicit preferences ${prefs.count ?? 0} · cadence ${prefs.interactionLabel || 'normal'} · notes ${s.totals?.notes ?? '—'} · tags ${s.totals?.tags ?? '—'}`));
          const empty = s.status === 'empty' || s.status === 'unavailable';
          note.classList.toggle('bad', s.status === 'unavailable');
          note.textContent = s.status === 'unavailable'
            ? (zh ? '听歌记录未启用' : 'Listening log unavailable')
            : empty
              ? (zh ? '还没有足够的听歌记录，先听几首再看画像' : 'Not enough listening data yet')
              : cumulative
                ? (zh
                  ? `累计 ${s.totalPlays ?? 0} 次播放 · 逐日记录从本次更新后开始 · 更新于 ${new Date(s.updatedAt).toLocaleTimeString()}`
                  : `${s.totalPlays ?? 0} all-time plays · per-day logging starts now · updated ${new Date(s.updatedAt).toLocaleTimeString()}`)
                : (zh
                  ? `窗口 ${s.all ? '全部' : `${s.windowDays} 天`} · 共 ${s.totalPlays ?? 0} 次播放 · 更新于 ${new Date(s.updatedAt).toLocaleTimeString()}`
                  : `${s.all ? 'All time' : `${s.windowDays} days`} · ${s.totalPlays ?? 0} plays · updated ${new Date(s.updatedAt).toLocaleTimeString()}`);
        };
        const download = (name, content, type) => {
          const blob = new Blob([content], { type });
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          link.download = name;
          document.body.append(link);
          link.click();
          link.remove();
          setTimeout(() => URL.revokeObjectURL(url), 2000);
        };
        const exportData = kind => {
          const snapshot = lastSnapshot || {};
          const month = monthData || { month: monthValue, days: [] };
          if (kind === 'json') {
            download(`listening-profile-${monthValue}.json`,
              JSON.stringify({ profile: snapshot, month }, null, 2), 'application/json');
            return;
          }
          const rows = [['date', 'plays', 'track', 'artist', 'album', 'count', 'players']];
          const days = month.days || [];
          if (!days.length) rows.push([monthValue, '', '', '', '', '', '']);
          for (const day of days) {
            if (!day.tracks?.length) {
              rows.push([day.date, day.plays, '', '', '', '', '']);
              continue;
            }
            for (const track of day.tracks) {
              rows.push([day.date, day.plays, track.title || '', track.artist || '', track.album || '', track.count,
                (track.players || []).map(player => `${player.app}:${player.count}`).join('|')]);
            }
          }
          const csv = rows.map(row => row.map(value => `"${String(value ?? '').replace(/"/g, '""')}"`).join(','))
            .join('\r\n');
          download(`listening-${monthValue}.csv`, '\uFEFF' + csv, 'text/csv;charset=utf-8');
        };
        const shiftMonth = delta => {
          const [year, month] = monthValue.split('-').map(Number);
          const next = new Date(year, month - 1 + delta, 1);
          monthValue = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`;
          void loadMonth();
        };
        const drawMonthBar = () => {
          monthBar.replaceChildren();
          const [year, month] = monthValue.split('-').map(Number);
          const prev = ui.button('‹', { size: 'sm', onClick: () => shiftMonth(-1) });
          const next = ui.button('›', { size: 'sm', onClick: () => shiftMonth(1) });
          const title = ui.h('span', '', `${year} ${zh ? '年' : '/'} ${month} ${zh ? '月' : ''}`);
          title.style.fontWeight = '600';
          const thisMonth = ui.button(zh ? '本月' : 'This month', { size: 'sm', onClick: () => {
            const now = new Date();
            monthValue = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
            void loadMonth();
          } });
          monthBar.append(prev, title, next, ui.h('span', 'grow'), thisMonth);
        };
        const openDay = async date => {
          selectedDate = date;
          drawMonthCalendar(dayChart, monthValue, monthData?.days || [], selectedDate, openDay);
          try {
            dayData = await ctx.invoke('day', [date]);
          } catch {
            dayData = null;
          }
          drawDayDetail(dayDetail, dayData, zh);
        };
        loadMonth = async () => {
          drawMonthBar();
          let failure = '';
          try {
            monthData = await ctx.invoke('calendar', [monthValue]);
          } catch (e) {
            monthData = null;
            failure = e instanceof Error ? e.message : String(e);
          }
          selectedDate = '';
          dayData = null;
          const days = monthData?.days || [];
          drawMonthCalendar(dayChart, monthValue, days, '', openDay);
          drawDayDetail(dayDetail, null, zh);
          // 读取失败不能显示成「没有记录」，否则日历出错会被当成没听歌。
          daySheet.note.classList.toggle('bad', !!failure);
          daySheet.note.textContent = failure
            || (days.length
              ? `${days.length} ${zh ? '天有记录' : 'recorded days'} · ${monthData.totalPlays ?? 0} ${zh ? '次' : 'plays'}`
              : (zh ? '这个月还没有逐日记录' : 'No daily records this month'));
        };
        refresh = async () => {
          try {
            draw(await ctx.invoke('snapshot', [windowValue]));
          } catch (e) {
            note.classList.add('bad');
            note.textContent = e instanceof Error ? e.message : String(e);
          }
        };
        void refresh();
        void loadMonth();
        ctx.interval(() => void refresh(), 15000);
      },
    },
    'data-overview': {
      mount(ctx) {
        const ui = ctx.ui;
        const zh = String(ctx.language ?? 'zh').startsWith('zh');
        const info = ui.h('div', 'tdesc', zh ? '正在统计本机数据文件…' : 'Reading local data files…');
        const memoryLine = ui.h('div', 'tdesc', zh ? '正在读取记忆位置…' : 'Reading memory location…');
        const migrationLine = ui.h('div', 'tdesc', '');
        const migrationButton = ui.button(zh ? '把本机记忆迁到当前位置' : 'Move local memory here', {
          size: 'sm', onClick: () => void migrate(),
        });
        migrationButton.style.display = 'none';
        const migrationBar = ui.rowbar();
        migrationBar.append(ui.h('span', 'grow'), migrationButton);
        const importInput = ui.input({ type: 'text', placeholder: zh ? '要导入的记忆文件夹' : 'Folder to import' });
        importInput.style.flex = '1';
        const importPick = ui.button(zh ? '选择文件夹' : 'Choose folder', { size: 'sm', onClick: () => void pickImport() });
        const importPreviewButton = ui.button(zh ? '预览' : 'Preview', { size: 'sm', onClick: () => void previewImport() });
        const importBar = ui.rowbar();
        importBar.append(importInput, importPick, importPreviewButton);
        const importNote = ui.msgline('');
        const importTable = ui.table({
          head: zh ? ['文件', '来源', '当前', '合并后'] : ['File', 'Source', 'Current', 'Merged'],
          maxHeight: '22vh',
        });
        const importMerge = ui.button(zh ? '合并导入' : 'Merge import', { size: 'sm', onClick: () => void runImport('merge') });
        const importReplace = ui.button(zh ? '替换导入' : 'Replace import', { variant: 'danger', size: 'sm', onClick: () => void runImport('replace') });
        importMerge.disabled = true;
        importReplace.disabled = true;
        const importActions = ui.rowbar();
        importActions.append(ui.h('span', 'grow'), importMerge, importReplace);
        const summary = ui.h('div');
        const table = ui.table({
          head: zh ? ['文件', '内容', '大小', '位置'] : ['File', 'Content', 'Size', 'Location'],
          maxHeight: '46vh',
        });
        const bar = ui.rowbar();
        const note = ui.msgline('');
        const refresh = ui.button(zh ? '刷新' : 'Refresh', { size: 'sm', onClick: () => void load() });
        bar.append(ui.h('span', 'grow'), refresh);
        ctx.root.append(info, memoryLine, migrationLine, migrationBar, ui.h('div', 'tdesc', zh
          ? '导入记忆：把另一个文件夹里的听歌记录、笔记、标签、偏好、口味档案与想听清单并进当前记忆目录。合并会保留两边，替换会用来源覆盖（先自动备份当前文件）。'
          : 'Import: merge listening log, notes, tags, preferences, taste file and wish list from another folder. Merge keeps both sides; replace overwrites after backing up the current files.'),
        importBar, importNote, importTable.el, importActions, summary, table.el, bar, ui.h('div', 'tdesc', zh
          ? '只读展示，不提供清除。只有「听歌记录」会被「数据清理」按保留天数删除；口味档案、想听清单、偏好、口味快照、单曲笔记与听感标签只存很小的文本，不参与清理。'
          : 'Read-only; nothing here clears data. Only the listening log is pruned by Data cleanup; the taste file, wish list, preferences, taste snapshot, notes and tags are tiny text files and are never cleaned.'), note);

        const size = bytes => {
          if (bytes === null || bytes === undefined) return '—';
          if (bytes < 1024) return `${bytes} B`;
          if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
          return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
        };
        let replaceArmed = false;
        const pickImport = async () => {
          try {
            const picked = await ctx.pickPath({
              kind: 'directory',
              title: zh ? '选择要导入的记忆文件夹' : 'Choose memory folder to import',
              currentPath: importInput.value.trim() || undefined,
            });
            if (!picked) return;
            importInput.value = picked;
            await previewImport();
          } catch (e) {
            importNote.classList.add('bad');
            importNote.textContent = e instanceof Error ? e.message : String(e);
          }
        };
        const previewImport = async () => {
          importMerge.disabled = true;
          importReplace.disabled = true;
          replaceArmed = false;
          importReplace.textContent = zh ? '替换导入' : 'Replace import';
          importTable.clear('');
          try {
            const p = await ctx.invoke('importPreview', [importInput.value.trim()]);
            importNote.classList.toggle('bad', p.status !== 'ok');
            importNote.textContent = p.note || '';
            if (p.status !== 'ok') return;
            for (const file of p.files)
              importTable.addRow([file.label, file.source, file.current, file.mergeable ? file.merged : '—']);
            importMerge.disabled = false;
            importReplace.disabled = false;
          } catch (e) {
            importNote.classList.add('bad');
            importNote.textContent = e instanceof Error ? e.message : String(e);
          }
        };
        const runImport = async mode => {
          const source = importInput.value.trim();
          if (!source) {
            importNote.classList.add('bad');
            importNote.textContent = zh ? '请先选择要导入的文件夹' : 'Choose a folder first';
            return;
          }
          if (mode === 'replace' && !replaceArmed) {
            replaceArmed = true;
            importReplace.textContent = zh ? '再点一次确认替换' : 'Click again to confirm';
            importNote.classList.remove('bad');
            importNote.textContent = zh
              ? '替换会用来源覆盖当前同名文件，当前文件会先备份到记忆目录的 import-backup 下。再点一次「替换导入」才会执行。'
              : 'Replace overwrites current files; they are backed up under import-backup first. Click the button again to proceed.';
            return;
          }
          importMerge.disabled = true;
          importReplace.disabled = true;
          try {
            const result = await ctx.invoke('importMemory', [source, mode]);
            importNote.classList.toggle('bad', result.status !== 'ok');
            importNote.textContent = [result.note, result.backup ? `${zh ? '备份' : 'Backup'}：${result.backup}` : ''].filter(Boolean).join(' · ');
            replaceArmed = false;
            importReplace.textContent = zh ? '替换导入' : 'Replace import';
            if (result.status === 'ok') await load();
          } catch (e) {
            importNote.classList.add('bad');
            importNote.textContent = e instanceof Error ? e.message : String(e);
          }
        };
        const migrate = async () => {
          migrationButton.disabled = true;
          try {
            const result = await ctx.invoke('migrate', []);
            migrationLine.classList.toggle('bad', result.status !== 'ok' || !result.marked);
            migrationLine.textContent = result.note || (zh ? '没有可迁移的内容' : 'Nothing to migrate');
            await load();
            if (result.marked) {
              note.classList.remove('bad');
              note.textContent = zh
                ? '迁移完成：本机旧目录不再参与读取，另一台机器不受影响。'
                : 'Moved. This machine now reads only the new folder; other machines are unaffected.';
            }
          } catch (e) {
            migrationLine.classList.add('bad');
            migrationLine.textContent = e instanceof Error ? e.message : String(e);
          } finally {
            migrationButton.disabled = false;
          }
        };
        const load = async () => {
          refresh.disabled = true;
          try {
            const s = await ctx.invoke('snapshot', []);
            if (s.status === 'unavailable') {
              info.textContent = zh ? '数据文件不可用' : 'Data files unavailable';
              table.clear(zh ? '没有启用的数据文件' : 'No data files');
              summary.replaceChildren();
              migrationLine.textContent = '';
              migrationButton.style.display = 'none';
              return;
            }
            info.textContent = zh
              ? `本插件在本机共 ${s.files.length} 个数据文件 · ${size(s.totalBytes)} · 更新于 ${new Date().toLocaleTimeString()}`
              : `${s.files.length} local data files · ${size(s.totalBytes)} · updated ${new Date().toLocaleTimeString()}`;
            const memory = s.memory || {};
            memoryLine.classList.toggle('bad', !!memory.problem);
            const kind = memory.custom
              ? (zh ? '自定义目录，可跨机器共用' : 'custom folder, shared across machines')
              : (zh ? '本机默认' : 'local default');
            memoryLine.textContent = `${zh ? '记忆位置' : 'Memory location'}：${memory.dir || '—'}（${kind}）`
              + (memory.problem ? ` · ${memory.problem}` : '')
              + (memory.fallback ? ` · ${zh ? '刚才有一次没写进自定义目录，已回落到本机' : 'one write fell back to local'}` : '');
            const migration = s.migration || {};
            migrationLine.classList.remove('bad');
            migrationLine.textContent = migration.status === 'local' ? '' : (migration.note || '');
            migrationButton.style.display = migration.status === 'ready' && migration.needed && migration.canMark ? '' : 'none';
            summary.replaceChildren(ui.statgrid([
              { k: zh ? '合计占用' : 'Total size', v: size(s.totalBytes), accent: true },
              { k: zh ? '数据文件' : 'Data files', v: s.files.length, unit: zh ? '个' : 'files' },
              { k: zh ? '参与清理' : 'Pruned', v: 1, unit: zh ? '个（听歌记录）' : '(listening log)' },
            ]));
            table.clear(s.files.length ? '' : (zh ? '没有启用的数据文件' : 'No data files'));
            for (const file of s.files) {
              const label = ui.h('span', '', file.label);
              if (file.cleanup) {
                label.append(' ', ui.chip(zh ? '可清理' : 'Prunable', 'plain'));
              }
              table.addRow([label, file.stat || '—', size(file.bytes), file.location || '—']);
            }
            note.classList.remove('bad');
            note.textContent = zh
              ? '听歌记录删除后无法恢复；其余文件体积很小，保留即可。'
              : 'Deleted listening records cannot be restored; the other files are tiny and can stay.';
          } catch (e) {
            note.classList.add('bad');
            note.textContent = e instanceof Error ? e.message : String(e);
          } finally {
            refresh.disabled = false;
          }
        };
        void load();
      },
    },
    'data-cleanup': {
      mount(ctx) {
        const ui = ctx.ui;
        const zh = String(ctx.language ?? 'zh').startsWith('zh');
        let keep = '90';
        let schedulePreview = () => {};
        const info = ui.h('div', 'tdesc', zh ? '正在读取听歌记录…' : 'Reading listening log…');
        const preview = ui.msgline('');
        const note = ui.msgline('');
        const custom = ui.input({ type: 'number', value: '180' });
        custom.min = '1';
        custom.max = '36500';
        custom.step = '1';
        custom.style.display = 'none';
        custom.style.width = '96px';
        const options = ui.segmented([
          { value: '7', label: zh ? '7 天' : '7d' },
          { value: '30', label: zh ? '30 天' : '30d' },
          { value: '90', label: zh ? '90 天' : '90d' },
          { value: '365', label: zh ? '365 天' : '365d' },
          { value: 'custom', label: zh ? '自定义' : 'Custom' },
        ], {
          value: '90', size: 'sm',
          onSelect: value => {
            keep = value;
            custom.style.display = value === 'custom' ? '' : 'none';
            schedulePreview();
          },
        });
        const run = ui.button(zh ? '清理' : 'Clean up', { variant: 'danger', onClick: () => void prune() });
        const bar = ui.rowbar();
        bar.append(options.el, custom, ui.h('span', 'grow'), run);
        ctx.root.append(info, bar, ui.h('div', 'tdesc', zh
          ? '清理后无法恢复：只保留所选天数内的听歌记录（含今天），更早的逐日历史与对应累计排名会删除，听歌口味随后按剩余记录重新生成。只清理 listening.json；其他数据文件（偏好、口味快照、笔记、听感标签）体积很小，不参与清理。'
          : 'Irreversible: only records within the selected days (today included) are kept; older days and their ranking entries are deleted, then the taste snapshot is rebuilt from what remains. Only listening.json is pruned; the other data files (preferences, taste snapshot, notes, tags) are tiny and never cleaned.'), preview, note);

        const keepDays = () => {
          if (keep !== 'custom') return Number(keep);
          const value = Math.floor(Number(custom.value));
          return Number.isFinite(value) && value >= 1 ? Math.min(36500, value) : null;
        };
        const fail = message => {
          note.classList.add('bad');
          note.textContent = message;
        };
        let previewTimer = 0;
        const loadPreview = async () => {
          const days = keepDays();
          if (!days) {
            preview.classList.add('bad');
            preview.textContent = zh ? '自定义保留天数需为 1–36500' : 'Custom retention must be 1–36500 days';
            return;
          }
          try {
            const p = await ctx.invoke('preview', [days]);
            if (ctx.signal.aborted) return;
            if (p.status === 'unavailable') {
              preview.classList.add('bad');
              preview.textContent = zh ? '听歌记录未启用' : 'Listening log unavailable';
              return;
            }
            preview.classList.remove('bad');
            preview.textContent = p.removedDays
              ? (zh
                ? `将清理 ${p.removedDays} 天（${p.removedPlays} 次播放），保留 ${p.keptDays} 天（${p.keptPlays} 次播放）`
                : `Will remove ${p.removedDays} days (${p.removedPlays} plays); keeping ${p.keptDays} days (${p.keptPlays} plays)`)
              : (zh
                ? `没有会被清理的记录（现有 ${p.keptDays} 天 / ${p.keptPlays} 次播放）`
                : `Nothing would be removed (${p.keptDays} days / ${p.keptPlays} plays now)`);
          } catch (e) {
            preview.classList.add('bad');
            preview.textContent = e instanceof Error ? e.message : String(e);
          }
        };
        schedulePreview = () => {
          clearTimeout(previewTimer);
          previewTimer = setTimeout(() => void loadPreview(), 200);
        };
        custom.addEventListener('input', () => schedulePreview());
        ctx.signal.addEventListener('abort', () => clearTimeout(previewTimer));
        const load = async () => {
          try {
            const s = await ctx.invoke('snapshot', []);
            if (s.status === 'unavailable') {
              info.textContent = zh ? '听歌记录未启用' : 'Listening log unavailable';
              run.disabled = true;
              return;
            }
            run.disabled = s.status === 'empty';
            info.textContent = s.status === 'empty'
              ? (zh ? '还没有听歌记录' : 'No listening records yet')
              : s.days === 0 && s.plays > 0
                ? (zh
                  ? `只有累计 ${s.plays} 次播放（${s.tracks} 首歌 / ${s.artists} 位歌手）；逐日记录从更新后开始，清理只作用于逐日历史`
                  : `Only ${s.plays} all-time plays (${s.tracks} songs / ${s.artists} artists); per-day logging starts with this update, so cleanup only affects per-day history`)
                : (zh
                  ? `当前 ${s.days} 天记录 · ${s.plays} 次播放 · ${s.tracks} 首歌 / ${s.artists} 位歌手${s.oldest ? ` · 最早 ${s.oldest}` : ''}`
                  : `${s.days} days · ${s.plays} plays · ${s.tracks} songs / ${s.artists} artists${s.oldest ? ` · oldest ${s.oldest}` : ''}`);
            void loadPreview();
          } catch (e) {
            fail(e instanceof Error ? e.message : String(e));
          }
        };
        const prune = async () => {
          const days = keepDays();
          if (!days) {
            fail(zh ? '自定义保留天数需为 1–36500' : 'Custom retention must be 1–36500 days');
            return;
          }
          const ok = await ui.confirm({
            title: zh ? '清理听歌记录' : 'Clean listening log',
            body: zh
              ? `只保留最近 ${days} 天的听歌记录，更早的逐日历史与对应排名会删除，且无法恢复。`
              : `Keep only the last ${days} days of listening records. Older days and their ranking entries will be deleted permanently.`,
            danger: true,
          });
          if (!ok || ctx.signal.aborted) return;
          try {
            const result = await ctx.invoke('prune', [days]);
            note.classList.remove('bad');
            note.textContent = result.removedDays
              ? (zh
                ? `已清理 ${result.removedDays} 天记录（${result.removedPlays} 次播放），保留最近 ${result.keepDays} 天 · 现有 ${result.keptDays} 天 / ${result.keptPlays} 次播放`
                : `Removed ${result.removedDays} days (${result.removedPlays} plays); kept the last ${result.keepDays} days · ${result.keptDays} days / ${result.keptPlays} plays remain`)
              : (zh
                ? `没有早于保留期的记录，未删除数据（现有 ${result.keptDays} 天 / ${result.keptPlays} 次播放）`
                : `Nothing older than the retention window; no data removed (${result.keptDays} days / ${result.keptPlays} plays remain)`);
            await load();
          } catch (e) {
            fail(e instanceof Error ? e.message : String(e));
          }
        };
        void load();
      },
    },
    'event-sizes': {
      mount(ctx) {
        const ui = ctx.ui;
        const zh = String(ctx.language ?? 'zh').startsWith('zh');
        const stats = ui.h('div');
        const note = ui.msgline('');
        const table = ui.table({
          head: zh ? ['部分', '字符'] : ['Section', 'Chars'],
          maxHeight: '34vh',
        });
        const bar = ui.rowbar();
        const refresh = ui.button(zh ? '刷新' : 'Refresh', { size: 'sm', onClick: () => void load() });
        bar.append(ui.h('span', 'grow'), refresh);
        ctx.root.append(ui.h('div', 'tdesc', zh
          ? '这里显示上一次主动评论事件的实际字符数（含提示串）。超出预算时会先少给几条评论、再截长文本，裁剪项列在备注里；被裁掉的数据可以用对应工具重新读取。'
          : 'Actual size of the last comment event, cue included. Over budget, excerpts are reduced and long texts truncated; trimmed items are listed below and can be re-read with tools.'),
          stats, table.el, note, bar);

        const labels = {
          track: zh ? '曲目与观测' : 'Track',
          comments: zh ? '评论与歌曲百科' : 'Comments & song wiki',
          artist: zh ? '歌手资料' : 'Artist profile',
          lyrics: zh ? '歌词' : 'Lyrics',
          profile: zh ? '用户画像与偏好' : 'Profile & preferences',
          memory: zh ? '听歌记忆与笔记' : 'Memory & notes',
          focus: zh ? '侧重、段落与复用' : 'Focus, section & reuse',
          other: zh ? '其他' : 'Other',
        };

        const load = async () => {
          refresh.disabled = true;
          note.classList.remove('bad');
          try {
            const s = await ctx.invoke('snapshot');
            if (ctx.signal.aborted) return;
            if (s.status !== 'ok') {
              stats.replaceChildren();
              table.clear(zh ? '本次运行还没有主动评论事件' : 'No comment event yet in this run');
              note.textContent = `${zh ? '当前预算' : 'Budget'}：${s.budget ?? '—'} ${zh ? '字符' : 'chars'}`;
              return;
            }
            stats.replaceChildren(ui.statgrid([
              { k: zh ? '事件合计' : 'Event total', v: Number(s.total || 0) + Number(s.cueChars || 0), unit: zh ? '字符' : 'chars', accent: true },
              { k: zh ? '外部载荷' : 'Payload', v: s.total || 0, unit: zh ? '字符' : 'chars' },
              { k: zh ? '提示串' : 'Cue', v: s.cueChars || 0, unit: zh ? '字符' : 'chars' },
              { k: zh ? '预算' : 'Budget', v: s.budget || 0, unit: zh ? '字符' : 'chars' },
            ]));
            table.clear('');
            for (const item of s.sections || []) table.addRow([labels[item.key] || item.key, item.chars]);
            const parts = [
              `${zh ? '阶段' : 'Phase'}：${s.phase === 'segment' ? (zh ? '分段' : 'segment') : (zh ? '开场' : 'opening')}`,
              `${zh ? '时间' : 'At'}：${s.at || '—'}`,
            ];
            if (s.trimmed?.length) parts.push(`${zh ? '已裁剪' : 'Trimmed'}：${s.trimmed.join('、')}`);
            note.textContent = parts.join(' · ');
          } catch (e) {
            note.classList.add('bad');
            note.textContent = (zh ? '读取失败：' : 'Read failed: ') + (e instanceof Error ? e.message : String(e));
          } finally {
            refresh.disabled = false;
          }
        };
        void load();
      },
    },
  },
};
