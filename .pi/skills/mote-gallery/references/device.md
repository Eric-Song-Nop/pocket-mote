# Sugarat 实机验证

[双手办示例](../../../../examples/pocketjs/sea-duo/README.md)有四份可直接加载的二进制。构建环境在 [PocketJS 说明](../../../../examples/pocketjs/README.md)。在已配置好 PocketJS、ESP-IDF 和 esp Rust 工具链的仓库根目录运行以下命令。

```sh
MOTE_SUGARAT_PROFILE=1 bun run pocket build --config examples/pocketjs/sugarat-duo.config.ts --out .pocket-build/duo-profile
MOTE_SUGARAT_PROFILE=0 bun run pocket build --config examples/pocketjs/sugarat-duo.config.ts --out .pocket-build/duo-release
```

- 新场景用自己的目录和场景名，参考 `sugarat-duo.config.ts` 的资源加载器，把选定版本的 `scene.mote` 打包。核对 `.pak` 校验值，并检查每份场景字节在最终应用镜像中完整出现一次。使用 360 像素圆屏中心 256×256 原尺寸画布，不加底座或文字。
- 上机前核对用户指定的芯片、USB 序列号、分区表、应用大小和备份。确认允许刷写后按实际分区地址操作。`idf-build/duo.bin` 是应用镜像，输出根目录的 `duo.bin` 是合并镜像，两者不能互换。保留 NVS 和引导程序。设备缺席时说明未测，不能沿用旧板数据。
- 串口按 115200 读取。`MOTE_OPEN` 用顶点、cell、关键帧和变换槽数标识场景。连续两个场景这四项均相同时，安排不同的中间场景，避免窗口混合。`MOTE_STAT` 预热 1 秒后每场景采集两个约 4 秒的窗口，计算 `sum(frames) * 1e6 / sum(elapsed_us)`。绘制和上传微秒数按帧数加权。静态视角不变会跳过重绘。JS tick、面板刷新率和纹理实际更新率是三个指标。
- `MOTE_POSE` 给出相位和视角，`MOTE_BEGIN / MOTE_ROW / MOTE_END` 输出 BGR565 纹理。未输出位置填背景色。按逐行 16 位像素验证 32 位 FNV 校验，起始 2166136261，每个像素异或后乘 16777619，模 2³²。每次启动至多六张。静态取第一帧，动画在窗口结束后取样。回传可能短暂停顿。截图无法判断面板撕裂。
- 测量完成后换回相同资源的无测量正式版，核对写入校验、重启、触控和 IMU 初始化，以及至少一次完整轮播期间是否有错误。只有实际操作过的交互才能声称实测。
