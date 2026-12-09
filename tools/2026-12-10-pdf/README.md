# 图片合成 PDF

多张本地图片合成一份 PDF，不上传服务器。

## 使用

双击 `index.html`，或在线打开：
<https://dtn118.github.io/daily-tool/t/2026-12-10-pdf/index.html>

1. 拖入或选择多张图片（JPG / PNG / WebP）
2. 拖拽缩略图调整顺序，点 × 删除
3. 选 A4 或「跟随图片」，调页边距
4. 点「导出 PDF」下载

单个 HTML 文件，零依赖，断网也能用。JPG 直接嵌入；PNG / WebP 会先转成 JPEG。

## 与设计稿的有意差异

对照 `design/day03-pdf.html`：本实现保持 Day 01/02 卡片视觉与**一页一张图**（产品约束 / 已验证的 PDF 引擎）。未做「每页 2/4 张」拼版与 tool-shell 全屏骨架，避免重写 PDF；列表补了 `P#` 页码徽标，「按原图尺寸」文案改为「跟随图片」。

## 自测

见同目录 `SELFTEST.md`。Chrome 需开启 `--remote-debugging-port=9222`：

```bash
node test/selftest.mjs
```
