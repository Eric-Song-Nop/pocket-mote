# Sugarat 上的螃蟹和水母

四个场景依次为螃蟹静态、螃蟹动画、水母静态、水母动画。每 12 秒自动切换。点击切换，拖动旋转，按键暂停或恢复。只需本地依赖即可预览和编译，无需联网生成模型。

```sh
bun install --frozen-lockfile
tools/preview_gallery examples/pocketjs/sea-duo/crabLive.mote --out .pocket-build/crab --gif
tools/preview_gallery examples/pocketjs/sea-duo/jellyLive.mote --out .pocket-build/jelly --gif
bun run pocket build --config examples/pocketjs/sugarat-duo.config.ts
```

固件构建需要 [PocketJS 和 ESP-IDF 环境](../README.md)。[配置](../sugarat-duo.config.ts)直接把旁边四份选定的 `.mote` 打入资源包，设备端只做插值、蒙皮和绘制。[螃蟹脚本](crab.rig.js)和[水母脚本](jelly.rig.js)保存了 DeepSeek 的原始选稿。修改脚本后需要对原模型重新烘焙才能改变显示。

## 独立实验 · 2026-12-30

Pi 1.12.0 调用 `deepseek-flash`，思考级别设为 off。四个独立会话串行执行，每个会话直接注入[仓库技能](../../../.pi/skills/mote-gallery/SKILL.md)正文。两个建模任务可生成、重拓扑、本地预览和选稿。动画任务只获得对应的 GLB、静态预览、几何摘要、选定朝向和[动画接口](../../../.pi/skills/mote-gallery/references/rig.md)，由 DeepSeek 编写并修订脚本。没有人工审核、手工代写或中途提示。每项计时从准备输入开始，包含 Pi 启动、模型调用、失败重试、工具、选稿和退出。

| 任务 | 首次成功预览 | 总耗时 | 未命中输入 | 缓存命中 | 输出 | 总 tokens | 美元估算 | Meshy 积分 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 螃蟹纯文字建模 | 73.416 s | 80.238 s | 4,394 | 16,384 | 561 | 21,339 | 0.001045 | 35 |
| 水母六视图建模 | 171.513 s | 178.337 s | 11,977 | 150,784 | 1,466 | 164,227 | 0.003129 | 35 |
| 螃蟹动画 | 8.129 s | 15.085 s | 5,910 | 30,848 | 2,665 | 39,423 | 0.002578 | 0 |
| 水母动画 | 7.044 s | 15.312 s | 5,986 | 27,520 | 1,888 | 35,394 | 0.002113 | 0 |
| 合计 | | 288.972 s | 28,267 | 225,536 | 6,580 | 260,383 | 0.008865 | 70 |

- 从零到带动作的螃蟹用时 95.323 秒，60,762 tokens。从现成六视图到带动作的水母用时 193.649 秒，199,621 tokens。共 37 轮响应。[分项 CSV](costs.csv) 保留毫秒级数据。参考图制作、工具开发、固件构建和结果核对另计。六次内置图像生成调用累计约 147 秒，费用及 tokens 未返回。
- 两项生成合计 166.961 秒，重拓扑与下载共 27.673 秒。本地工具合计 7.703 秒，其中预览 7.680 秒。余下 86.635 秒包括模型服务往返和 Pi 开销。服务端处理时间属于工具时间，不能重复相加。按当时 [DeepSeek 的非高峰价格](https://api-docs.deepseek.com/quick_start/pricing/)估算，未命中输入、缓存命中、输出分别为每百万 tokens 0.15、0.003、0.60 美元。Meshy 按实际任务回执单列。
- [Meshy 多图接口](https://docs.meshy.ai/en/api/v2/multi-image-to-3d)接收 1–4 张图片，另可指定贴图参考。水母几何用正面、右侧、顶部，贴图用正面、背面、底部、左侧。旧实验工具强制两组覆盖六个方向。前 13 次本地失败中有 12 次图片参数被拦截及 1 次提前预览。截至第 36.101 秒累计 114,251 tokens，其中 102,656 个缓存命中，含首次输入和决策。DeepSeek 自行修正后才发出唯一一次付费生成请求。现行工具已移除分组要求，表中保留原实验数据。不同主体各一次，无法分离题材与参考图的影响。

## 验收记录

| 项目 | 螃蟹 | 水母 |
| --- | ---: | ---: |
| 原始三角面 | 1,534,224 | 1,553,022 |
| [独立重拓扑](https://docs.meshy.ai/en/api/v2/remesh)后 | 10,000 | 10,000 |
| Mote 三角面 / 顶点 / cells | 5,000 / 2,502 / 2,650 | 5,000 / 2,502 / 2,645 |
| 静态 / 动画字节 | 61,374 / 68,752 | 61,334 / 69,384 |
| 脚本骨骼节点数（含根节点） | 11 | 12 |
| 相对主骨运动超过 0.03 的顶点 | 696 | 864 |
| 边长峰值拉伸 P99 / 最大 | 1.274 / 1.883 | 1.736 / 3.560 |

两份 GLB 都没有原生骨骼或动画。螃蟹交替挥钳，腿分组摆动。水母按横坐标划分五组双节骨骼，前后重叠的触须会联动，末端存在局部拉伸。两者均为 2.4 秒循环，选定版本有 48 个不同关键帧和 48 张不同的正面渲染图，各通过 10,368 个姿态的采样裁边检查。测量版与正式版的资源包校验值完全一致。

## Sugarat ESP32-S3 实测

| 螃蟹静态 | 螃蟹动画 | 水母静态 | 水母动画 |
| --- | --- | --- | --- |
| ![螃蟹静态](captures/crabStill.png) | ![螃蟹动画](captures/crabLive.png) | ![水母静态](captures/jellyStill.png) | ![水母动画](captures/jellyLive.png) |

| 动画 | 有效帧数 | 采集时长 | 纹理更新率 | 平均绘制 | 平均上传 | 最慢窗口帧间隔 P95 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 螃蟹 | 484 | 24.198557 s | 20.00 次/秒 | 28.391 ms | 4.545 ms | 51.465 ms |
| 水母 | 484 | 24.199011 s | 20.00 次/秒 | 31.972 ms | 4.545 ms | 51.202 ms |

[串口测量记录](device.json)包括三轮中每个动画的六个窗口。每次进入先预热 1 秒，连续测两个约 4 秒的窗口，回传纹理放在窗口外。上图来自设备回传的 BGR565 纹理。六次回传均通过整帧校验，与本机按相同相位和角度重绘的像素一致。静态模型在相机不动时跳过重绘。屏幕同步约 60 Hz，纹理更新率按实际绘制的帧数计算，不能以此判断 LCD 是否撕裂。采集完成后切换回关闭统计的正式版。

复跑方法见[计时说明](../../../.pi/skills/mote-gallery/references/experiment.md)。从本次输出包的 `models` 目录恢复原始重拓扑文件后，可用以下选稿参数重建四个场景。

```sh
example=examples/pocketjs/sea-duo
tools/preview_gallery models/crab.glb --pitch 12 --zoom 0.97 --out .pocket-build/crabStill
tools/preview_gallery models/crab.glb --pitch 12 --rig "$example/crab.rig.js" --out .pocket-build/crabLive
tools/preview_gallery models/jelly.glb --out .pocket-build/jellyStill
tools/preview_gallery models/jelly.glb --rig "$example/jelly.rig.js" --out .pocket-build/jellyLive
```
