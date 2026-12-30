---
name: mote-gallery
description: 用 Meshy 生成或重拓扑模型，将 GLB 烘焙成 Pocket Mote 场景、做骨骼动画、用 preview_gallery 预览或在 Sugarat 圆屏验证。
---

# Mote 手办

已有 GLB 或 .mote 可直接本地预览。以下命令在仓库根目录运行，需要 Bun、项目依赖和 C 编译器。

```sh
tools/preview_gallery work/model.glb --out work/static
tools/preview_gallery work/static/scene.mote --out work/replay
```

查看 `preview.png`、`report.json` 和 `scene.mote`。静态八格每格绕 Y 轴转 45°，第一格是开机方向。GLB 可用 `--yaw`、`--pitch` 调角度，`--lift` 调亮度，默认自动取景。装有 ffmpeg 时加 `--gif` 可导出循环。

## 需要生成模型时

参考 [Meshy 建模与面数](references/meshy.md)。CLI 用 Python 3、curl 和环境变量或仓库 `.dev.vars` 中的 `MESHY_API_KEY`。文字和图片任选一种。以下用 `--dry-run` 检查请求，已获付费授权时换成 `--yes`。同目录同参数可续跑。

```sh
python3 tools/gallery/meshy.py create --out work --prompt "一只朱红色招潮蟹，两只蟹钳一大一小" --dry-run
python3 tools/gallery/meshy.py create --out work --views a.jpg b.png --dry-run
python3 tools/gallery/meshy.py remesh --out work --dry-run
```

图片按传入顺序使用。另有贴图参考时可加 `--texture-views paint.png`。重拓扑需要已完成的生成回执，成功后得到 `work/model.glb`。若只下载原模型，给生成命令加 `--download`，预览 `work/original.glb`。

## 动画与实测

- 播放 GLB 自带动画用 `MOTE_GLB=work/model.glb MOTE_GLB_ANIM=native tools/preview_gallery examples/glb.ts --out work/native`。
- 给静态模型写动作时读 [骨骼脚本接口](references/rig.md)。用 `tools/preview_gallery work/model.glb --rig work/rig.js --out work/animated`，沿用静态预览选定的 `--yaw`。
- [四项 DeepSeek 实验](references/experiment.md)说明如何计时、统计 token 与积分。[真机验证](references/device.md)说明 Sugarat 打包和帧率测量。
