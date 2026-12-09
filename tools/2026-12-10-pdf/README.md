# 图片合成 PDF

多张本地图片合成一份 PDF，不上传服务器。

## 使用

双击 `index.html`，或在线打开：
<https://dtn118.github.io/daily-tool/t/2026-12-10-pdf/index.html>

1. 拖入或选择多张图片（JPG / PNG / WebP）
2. 拖拽缩略图调整顺序，点 × 删除
3. 选 A4 或「按原图尺寸」，调页边距
4. 点「导出 PDF」下载

单个 HTML 文件，零依赖，断网也能用。JPG 直接嵌入；PNG / WebP 会先转成 JPEG。

## 自测

见同目录 `SELFTEST.md`。Chrome 需开启 `--remote-debugging-port=9222`：

```bash
node test/selftest.mjs
```
