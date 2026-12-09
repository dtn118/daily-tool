# 单文件小工具

一组可以直接用的小工具，每个都是**一个独立的 HTML 文件**。

点开就能用，`⌘S` 存到本地，双击打开也行。不需要安装、不需要 Node、不需要注册，断网也能跑。

## 工具列表

| 工具 | 说明 | 在线用 |
|------|------|--------|
| **多张图片合成 PDF** | 一堆照片合成一份 PDF，A4/原图尺寸、页边距可调，纯前端生成 | [打开](https://dtn118.github.io/daily-tool/t/2026-12-10-pdf/index.html) |
| **本地图片压缩器** | 12 张照片批量压缩，画质/边长可调，一键打包下载 | [打开](https://dtn118.github.io/daily-tool/t/2026-12-08-imgpress/index.html) |
| **批量加水印** | 文字水印，字号/颜色/透明度/九宫格/平铺，批量导出 zip | [打开](https://dtn118.github.io/daily-tool/t/2026-12-09-watermark/index.html) |

## 为什么是一个 HTML 文件

- **不用装东西**：浏览器就是运行时
- **文件不出本机**：图片处理全部在 `canvas` 里完成，没有任何上传
- **改起来简单**：右键查看源码就能改，改完还是双击就能用

## 本地使用

```bash
git clone https://github.com/dtn118/daily-tool.git
open daily-tool/docs/index.html
```

或者直接在网页上点开某个工具，`⌘S` 保存。

## License

MIT —— 随便改、随便商用、不用署名。
