# 四项独立计时

在仓库根目录运行。依赖 Node.js 24、Pi（实测 1.12.0）、Bun、Python 3、curl、C11 编译器和已安装的项目依赖。`.dev.vars` 内放 `MESHY_API_KEY` 与 `DEEPSEEK_API_KEY`。工作输出建议在忽略目录 `.pocket-build` 下。

`--refs` 指向专用素材目录。复现六视图实验时放入同一只水母的六张图。目录中的非隐藏 PNG、JPEG、WebP 文件都会作为附件交给 DeepSeek，文件名自定。用默认试运行核对文件清单。DeepSeek 自选提交给 Meshy 的图片，工具按原样转交。

```sh
node tools/gallery/experiment.mjs --work .pocket-build/trial --refs /path/to/refs
```

默认仅核对输入与运行环境。确认本次收费授权后才追加 `--confirm-spend`。两套作品各有一次收费生成、一次独立重拓扑，另有 DeepSeek 推理费。中断后可用相同命令追加 `--resume`，不重跑已完成的项目。若出现 `.pending` 且没有任务回执，先核对 Meshy 端是否已受理，防止重复扣费。实验期间保持代码和素材不变。

1. 螃蟹用纯文字生成，水母用附图。两项建模任务传入 [meshy.md](meshy.md)，开放生成、重拓扑、预览和选稿。Pi 的 `meshy_create` 接收 `prompt` 或 `views`，例如 `{"views":["a.jpg","b.png"]}`。
2. 两个动画会话传入 [rig.md](rig.md) 和对应模型、朝向、预览、几何数据。禁用付费建模。通过内置隔离环境执行模型编写的骨骼脚本。
3. 四项串行，计时从准备各任务输入开始，到 Pi 退出结束。保留失败、重试、启动开销。每项的 `complete.json` 标明选定的 `run-N/vM`，其中有 `scene.mote`、`report.json`、`preview.png` 和动画任务的 `rig.js`。参考图制作和真机测试单独计时。
4. 用 `node tools/gallery/metrics.mjs --work .pocket-build/trial` 汇总，追加 `--csv` 可导出。参照[官方价格](https://api-docs.deepseek.com/quick_start/pricing/)核对实际计费时段与脚本费率。全程同档费率才加 `--rate off-peak` 或 `--rate peak`。缓存读取已计入总 tokens，推理 tokens 属于输出。以任务事件测工具墙钟时间，服务端计时是子集，不能重复累加。不同主体各测一次只可描述本轮实测。
