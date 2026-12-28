# 第三方代码与许可

本项目的部分实现参考或改编自以下 MIT 许可项目；本机听音功能另使用以下第三方依赖与模型权重（仅在用户启用并下载对应模型时使用，模型文件不随本项目分发）。

## macOS MediaRemote 适配器

- `assets/mediaremote-adapter.tar.gz`（内含 `mediaremote-adapter.pl` 与 `MediaRemoteAdapter.framework`，BSD 3-Clause License）：来自 [ungive/mediaremote-adapter](https://github.com/ungive/mediaremote-adapter)，通过预编译的 [media-remote](https://crates.io/crates/media-remote) 0.4.1 资源包取得；原始许可全文见 `assets/mediaremote-adapter.LICENSE`，Copyright (c) 2025 Jonas van den Berg and contributors。该适配器仅在 macOS 本机解压到临时目录用于读取系统「正在播放」。

## 运行依赖与模型

- **@huggingface/transformers**（npm）：Transformers.js，Apache-2.0；用于在 Node 中运行 CLAP 模型。
- **onnxruntime-node**（npm）：ONNX Runtime，MIT；随 Transformers.js 使用，其平台原生库随 npm 安装分发。
- **sherpa-onnx-node / sherpa-onnx**（npm）：Apache-2.0；用于运行 CED-small 音频标签模型。
- **k2-fsa/sherpa-onnx-ced-small-audio-tagging-2024-04-19**：CED（Consistent Ensemble Distillation）音频标签模型，Apache-2.0；由用户手动从镜像下载。
- **Xenova/clap-htsat-unfused**（基于 laion/clap-htsat-unfused）：LAION-CLAP 零样本音频分类模型及其 ONNX 转换，Apache-2.0；由用户手动从镜像下载。
- 本项目的 CED 中文标签映射与 CLAP 英文 prompt 列表为自行编写，不复制上述仓库代码。

## Sakayume02/cortico-world-music

- 仓库：https://github.com/Sakayume02/cortico-world-music
- 用途：LRCLIB 同步歌词查询与歌名/歌手匹配思路；换歌报幕、同曲分段和动作提示词的交互思路。
- 许可：MIT

Copyright (c) 2026 cortico-world-music contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## coopani-world-music（交互思路参考，未复制代码）

- 包：https://www.npmjs.com/package/coopani-world-music
- 作者：Mr.Q
- 许可：MIT（仅见发布包 `package.json` 的 `license` 字段；该 tarball 未附带 LICENSE 文件）
- 用途：动作词表探测、按播放比例分段、单曲笔记、听感标签、多日历史/口味、常听曲风、切歌收尾、播放器状态提示、播放控制与搜歌的交互思路参考。
- 说明：本项目的 `scripts/control.ps1` 针对 Windows SMTC 平台接口重写；未直接复制该包的源代码。若未来复用其代码，需要先取得其完整 MIT 版权声明与许可文本。

## fateSSD/coopani-world-music（WASAPI 回环采集参考）

- 仓库：https://github.com/fateSSD/coopani-world-music
- 作者：fateSSD
- 许可：MIT（以仓库 `package.json` 的 `license` 字段为准）
- 用途：`scripts/audio-probe.ps1` 的 WASAPI 回环采集、环形缓冲与 PCM16 WAV 写出方式参考并改编自该仓库的 `assets/audio/probe.ps1`；本项目只保留采集与按需切片，未包含其曲风/节拍分析。

Copyright (c) 2026 fateSSD

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
