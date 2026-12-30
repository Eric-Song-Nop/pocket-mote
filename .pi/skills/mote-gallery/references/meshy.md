# Meshy 建模与 Mote 面数

- 文字建模时，清楚的轮廓、大色块和分开的肢体更适合 256 像素圆屏与后续绑骨。省去底座和背景。
- [图片建模](https://docs.meshy.ai/en/api/v2/multi-image-to-3d)用 `views` 传 1–4 张同一主体的图片文件名，Meshy 把第一张当正面。需要另指定贴图参考时才传 `textureViews`，同样接受 1–4 张。
- [独立重拓扑](https://docs.meshy.ai/en/api/v2/remesh)默认保留 10,000 个三角面，给轮廓、纹理边缘和关节留余量。Mote 烘焙时采样纹理到顶点色，按几何与颜色误差简化到约 5,000 面，再将共边三角形配对。以 `motion` 为准，上限为 2,816 顶点、3,072 cells，每个 cell 容纳一或两面。
- 静态预览第一格是开机朝向。检查主体朝向和裁边，按需调整 yaw、pitch 或亮度 lift，默认自动取景。
