# Day 02「批量加水印」自证报告

- 生成时间：2026/12/9 06:17:41
- 环境：macOS · Node v26.13.1 · Chrome/158.0.8127.108 · 有头浏览器（不是无头）
- 被测文件：tools/2026-12-09-watermark/index.html（28.5 KB）
- 输入：demo-assets/samples 的 12 张真实照片，共 5.89 MB
- 本报告由 test/selftest.mjs 生成，下面每条命令的输出都是真跑的，没有手写数字

## 0. 怎么复现
```bash
# 需要本机开着 --remote-debugging-port=9222 的有头 Chrome（不碰抖音那个标签页）
$ node tools/2026-12-09-watermark/test/selftest.mjs

# 录屏预演：按 bin/build.mjs 的方式注入 __zqLoadSamples + 跑 demo.steps，帧写临时目录
$ node tools/2026-12-09-watermark/test/demo-dryrun.mjs
```

## 1. 让浏览器把下载落到指定目录
```
lib/cdp.mjs → newPage('about:blank')          # 内部 PUT /json/new，只开新标签页
page.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: '/var/folders/_x/g92wyg4x5rv7fd72tw838srr0000gn/T/zq-wm-selftest/downloads' })
```

## 2. 用 file:// 打开工具页（等价双击），塞进 12 张照片
页面标题 `批量加水印 · 不上传服务器` · 协议 `file://`（本地双击场景）
- ✅ 页面没有加载任何 http(s) 外链（字体/图标/CDN 全无） — 外链数 0

```
塞图：DOM.setFileInputFiles 把 12 个真实文件路径塞进 #file（同一个 change 事件）
12 张预览出图耗时：421 ms
列表行数：12
统计卡：12 张已加水印 · 原图共 5.89 MB
```
- ✅ 12 张照片全部进列表并出好预览 — 421 ms

## 3. 第一次导出：右下角 / 主色 #35e0a1 / 不透明 / 保持原尺寸
```
{"文字":"每日一器","字号":"7% · 约 140px","透明度":"100%","最大边长":"4096px","平铺":false}
```
预览面板（#big）的图：820×547，和导出用的是同一套比例规则
点「全部导出（.zip）」→ 806 ms 后拿到 `watermark-12.zip`（7.90 MB）
- ✅ 点导出后真的落下一个 zip 文件 — watermark-12.zip · 7.90 MB
浏览器下载事件：downloadWillBegin(watermark-12.zip) → downloadProgress(completed, 7.90 MB)

### zip 完整性：unzip -t
```
$ unzip -t /var/folders/_x/g92wyg4x5rv7fd72tw838srr0000gn/T/zq-wm-selftest/export-a-original-size.zip
Archive:  /var/folders/_x/g92wyg4x5rv7fd72tw838srr0000gn/T/zq-wm-selftest/export-a-original-size.zip
    testing: s1_wm.jpg                OK
    testing: s10_wm.jpg               OK
    testing: s11_wm.jpg               OK
    testing: s12_wm.jpg               OK
    testing: s2_wm.jpg                OK
    testing: s3_wm.jpg                OK
    testing: s4_wm.jpg                OK
    testing: s5_wm.jpg                OK
    testing: s6_wm.jpg                OK
    testing: s7_wm.jpg                OK
    testing: s8_wm.jpg                OK
    testing: s9_wm.jpg                OK
No errors detected in compressed data of /var/folders/_x/g92wyg4x5rv7fd72tw838srr0000gn/T/zq-wm-selftest/export-a-original-size.zip.
```
```
$ unzip -o /var/folders/_x/g92wyg4x5rv7fd72tw838srr0000gn/T/zq-wm-selftest/export-a-original-size.zip -d /var/folders/_x/g92wyg4x5rv7fd72tw838srr0000gn/T/zq-wm-selftest/unzip-a
（12 个文件已解出）
```
- ✅ zip 里正好 12 个文件，且都为 *_wm.jpg — 12 个

## 4. 尺寸：sips 逐张量（对齐原图）
```
$ sips -g pixelWidth -g pixelHeight /var/folders/_x/g92wyg4x5rv7fd72tw838srr0000gn/T/zq-wm-selftest/unzip-a/s10_wm.jpg
/private/var/folders/_x/g92wyg4x5rv7fd72tw838srr0000gn/T/zq-wm-selftest/unzip-a/s10_wm.jpg
  pixelWidth: 3000
  pixelHeight: 2000
```

| 成片 | 成片尺寸 | 对应原图 | 原图尺寸 |
|---|---|---|---|
| s10_wm.jpg | 3000×2000 | s10.jpg | 3000×2000 |
| s11_wm.jpg | 3000×2000 | s11.jpg | 3000×2000 |
| s12_wm.jpg | 3000×2000 | s12.jpg | 3000×2000 |
| s1_wm.jpg | 3000×2000 | s1.jpg | 3000×2000 |
| s2_wm.jpg | 3000×2000 | s2.jpg | 3000×2000 |
| s3_wm.jpg | 2600×1700 | s3.jpg | 2600×1700 |
| s4_wm.jpg | 3000×2000 | s4.jpg | 3000×2000 |
| s5_wm.jpg | 2600×1700 | s5.jpg | 2600×1700 |
| s6_wm.jpg | 3000×2000 | s6.jpg | 3000×2000 |
| s7_wm.jpg | 3000×2000 | s7.jpg | 3000×2000 |
| s8_wm.jpg | 3000×2000 | s8.jpg | 3000×2000 |
| s9_wm.jpg | 2600×1700 | s9.jpg | 2600×1700 |
- ✅ 「最大边长 4096」时不缩放：12 张尺寸与原图完全一致

## 5. 第二次导出：平铺 + 红色 + 60% + 最大边长 1280
```
{"文字":"每日一器","字号":"5% · 约 43px","透明度":"60%","最大边长":"1280px","平铺":true}
```
第二次导出：805 ms → `watermark-12.zip`（2.96 MB）
浏览器下载事件：downloadWillBegin(watermark-12.zip) → downloadProgress(completed, 2.96 MB)
- ✅ 第二次导出同样真的落盘 — watermark-12.zip · 2.96 MB

### zip 完整性：unzip -t
```
$ unzip -t /var/folders/_x/g92wyg4x5rv7fd72tw838srr0000gn/T/zq-wm-selftest/export-b-tile-1280.zip
Archive:  /var/folders/_x/g92wyg4x5rv7fd72tw838srr0000gn/T/zq-wm-selftest/export-b-tile-1280.zip
    testing: s1_wm.jpg                OK
    testing: s10_wm.jpg               OK
    testing: s11_wm.jpg               OK
    testing: s12_wm.jpg               OK
    testing: s2_wm.jpg                OK
    testing: s3_wm.jpg                OK
    testing: s4_wm.jpg                OK
    testing: s5_wm.jpg                OK
    testing: s6_wm.jpg                OK
    testing: s7_wm.jpg                OK
    testing: s8_wm.jpg                OK
    testing: s9_wm.jpg                OK
No errors detected in compressed data of /var/folders/_x/g92wyg4x5rv7fd72tw838srr0000gn/T/zq-wm-selftest/export-b-tile-1280.zip.
```
- ✅ 第二个 zip 里也是 12 个文件 — 12 个

## 6. 尺寸：sips 逐张量（导出 B / 限制 1280）
```
$ sips -g pixelWidth -g pixelHeight /var/folders/_x/g92wyg4x5rv7fd72tw838srr0000gn/T/zq-wm-selftest/unzip-b/s10_wm.jpg
/private/var/folders/_x/g92wyg4x5rv7fd72tw838srr0000gn/T/zq-wm-selftest/unzip-b/s10_wm.jpg
  pixelWidth: 1280
  pixelHeight: 853
```

| 成片 | 尺寸 | 长边 |
|---|---|---|
| s10_wm.jpg | 1280×853 | 1280 |
| s11_wm.jpg | 1280×853 | 1280 |
| s12_wm.jpg | 1280×853 | 1280 |
| s1_wm.jpg | 1280×853 | 1280 |
| s2_wm.jpg | 1280×853 | 1280 |
| s3_wm.jpg | 1280×837 | 1280 |
| s4_wm.jpg | 1280×853 | 1280 |
| s5_wm.jpg | 1280×837 | 1280 |
| s6_wm.jpg | 1280×853 | 1280 |
| s7_wm.jpg | 1280×853 | 1280 |
| s8_wm.jpg | 1280×853 | 1280 |
| s9_wm.jpg | 1280×837 | 1280 |
- ✅ 「最大边长 1280」生效：12 张长边都缩到 1280 — 长边 1280

## 7. 像素采样：水印真的画上去了吗
两块都测，判据是同一把尺子：任一通道差 > 40 记为「变了」，再看变了的位置（象限 / 包围盒）和颜色。
1. **预览面板**：面板里那张图（有字）vs 同一张图清空文字后重画 —— 差的就只可能是水印。这是观众在视频里唯一看得到的画面。
2. **导出文件**：原图 vs zip 里解出来的成片，画到同一块不超过 1200px 的画布上逐点比。

### 7.1 预览面板（视频里看到的那一块）：字在 / 字清空，两次面板截图逐点比
```
面板尺寸 820×547 · 有字/无字两次 toDataURL 逐点比：变化 3018 个像素（占比 0.67%）
水印包围盒 (641,485)-(793,524)，高 40px（7% 字号 ≈ 38px）
到右/下边缘的距离：26px / 22px（设计值 pad = 25px）
对照组（改之前的默认 5.5% / 68%）：同样比法 1385 个像素、字高 29px；换算到 1080 宽的成片里只有约 11px 高，还压在同色的经幡上，所以原片里看不见。现在的默认 8% / 80% 在成片里约 16px 高。
```
- ✅ 预览面板里真的画出了水印（不是干净原图） — 变化 3018 个像素
- ✅ 面板里的水印位置正确：落在右下角且离边距 ≈ 4.5% 短边 — 边距 26/22px
- ✅ 面板里的水印大小 = 设定的字号（预览是缩小画布，比例没跑偏） — 高 40px vs 字号 38px
- ✅ 面板和水印位置与导出文件一致（归一化坐标差 < 2%） — 面板 96.7%/95.8% vs 成片 96.8%/95.5%

### 7.2 导出 A（右下角 / 不透明）：差异长在哪
| 成片 | 比对尺寸 | 变化像素 | 占比 | 差异包围盒位置 (x1..x2 / y1..y2) | 左上象限 | 命中水印色 |
|---|---|---|---|---|---|---|
| s10_wm.jpg | 1200×800 | 4969 | 0.52% | 78%..97% / 89%..95% | 0 | 83.2% |
| s11_wm.jpg | 1200×800 | 4868 | 0.51% | 79%..97% / 89%..95% | 0 | 87.5% |
| s12_wm.jpg | 1200×800 | 4847 | 0.50% | 78%..97% / 89%..95% | 0 | 87.2% |
| s1_wm.jpg | 1200×800 | 5331 | 0.56% | 78%..97% / 89%..96% | 0 | 77.8% |
| s2_wm.jpg | 1200×800 | 4852 | 0.51% | 78%..97% / 89%..95% | 0 | 86.0% |
| s3_wm.jpg | 1200×785 | 4806 | 0.51% | 79%..97% / 89%..95% | 0 | 84.2% |
| s4_wm.jpg | 1200×800 | 5938 | 0.62% | 78%..97% / 89%..96% | 0 | 77.0% |
| s5_wm.jpg | 1200×785 | 4863 | 0.52% | 79%..97% / 89%..96% | 0 | 82.4% |
| s6_wm.jpg | 1200×800 | 4843 | 0.50% | 79%..97% / 89%..95% | 0 | 87.1% |
| s7_wm.jpg | 1200×800 | 5622 | 0.59% | 78%..97% / 89%..96% | 0 | 80.2% |
| s8_wm.jpg | 1200×800 | 5102 | 0.53% | 78%..97% / 89%..95% | 0 | 82.2% |
| s9_wm.jpg | 1200×785 | 6410 | 0.68% | 79%..97% / 89%..96% | 0 | 71.1% |

（「差异包围盒位置」是变化像素的包围盒在整张图里的百分比位置；左上象限是左上 1/4 区域的变化像素数）
- ✅ 12/12 张成片都在原图上发生了像素变化（水印真的画上去了） — 变化像素合计 62451 个
- ✅ 差异全部落在右下角（位置九宫格生效，没有糊满全图） — x1>45%W、y1>45%H、x2>90%W、88%<y2<100%H
- ✅ 左上 1/4 区域 0 个像素变化（其余区域原样保留） — 左上象限合计 0 个
- ✅ 变化像素大量命中水印色 #35e0a1（颜色参数生效） — 命中率 71.1%–87.5%

### 7.3 导出 B（平铺 / 红色 / 60%）：四个象限都要有水印
| 成片 | 尺寸 | 变化像素 | 占比 | 左上 | 右上 | 左下 | 右下 |
|---|---|---|---|---|---|---|---|
| s10_wm.jpg | 1280×853 | 54907 | 5.03% | 11593 | 14303 | 14177 | 14834 |
| s11_wm.jpg | 1280×853 | 53090 | 4.86% | 13338 | 14581 | 11437 | 13734 |
| s12_wm.jpg | 1280×853 | 50982 | 4.67% | 10881 | 11730 | 14164 | 14207 |
| s1_wm.jpg | 1280×853 | 61205 | 5.61% | 14826 | 16719 | 14818 | 14842 |
| s2_wm.jpg | 1280×853 | 57602 | 5.28% | 13918 | 14595 | 14534 | 14555 |
| s3_wm.jpg | 1280×837 | 40626 | 3.79% | 7497 | 7614 | 12670 | 12845 |
| s4_wm.jpg | 1280×853 | 57222 | 5.24% | 14025 | 14165 | 14176 | 14856 |
| s5_wm.jpg | 1280×837 | 51971 | 4.85% | 11624 | 12879 | 13728 | 13740 |
| s6_wm.jpg | 1280×853 | 55892 | 5.12% | 12824 | 13847 | 14935 | 14286 |
| s7_wm.jpg | 1280×853 | 65697 | 6.02% | 16778 | 17458 | 16086 | 15375 |
| s8_wm.jpg | 1280×853 | 63359 | 5.80% | 15233 | 17089 | 15586 | 15451 |
| s9_wm.jpg | 1280×837 | 61024 | 5.70% | 13465 | 16743 | 13672 | 17144 |
- ✅ 平铺模式：12 张的四个象限都有水印像素（裁哪都还在） — 覆盖率 3.79%–6.02%
- ✅ 平铺覆盖率在合理区间（不是没画，也不是糊成一片）

## 8. 附加检查：PNG 的透明区域不会被填白
工具里写了「PNG 保留透明」，顺手验一下：造一张 400×300、中间一块红、其余透明的 PNG 塞进去，导出后看 alpha。
```
$ unzip -o /var/folders/_x/g92wyg4x5rv7fd72tw838srr0000gn/T/zq-wm-selftest/downloads/watermark-1.zip -d /var/folders/_x/g92wyg4x5rv7fd72tw838srr0000gn/T/zq-wm-selftest/unzip-png
条目：logo_wm.png · 文件头：PNG · 9731 B
左上角像素 rgba(0, 0, 0, 0) · 中间红块 rgba(255, 0, 0, 255)
```
- ✅ PNG 输入导出后仍是 PNG，尺寸不变 — logo_wm.png 400×300
- ✅ 透明区域 alpha 仍为 0（没被填白） — rgba(0, 0, 0, 0)

## 9. 录屏预演：meta.json 的 demo.steps 真跑一遍
```
$ node tools/2026-12-09-watermark/test/demo-dryrun.mjs
预演 2026-12-09-watermark：1280x800，6 步

收到 71 帧，时长 13.47s
   0    0.33s  （空等，给首帧留白）
   1    1.53s  12 张照片，一次全拖进来
   2    4.18s  文字想写什么写什么，预览跟着变
   3    6.29s  字号调到 10%，位置随手换
   4    8.12s  怕被裁掉？开平铺，裁哪都还在
   5   10.25s  一键打包下载，12 张全在 zip 里

帧落在：/var/folders/_x/g92wyg4x5rv7fd72tw838srr0000gn/T/zq-wm-demo-dryrun
✅ 演示脚本跑通，可以直接 node bin/build.mjs 2026-12-09-watermark
```
- ✅ meta.json 的演示脚本能被 record.mjs 原样跑通（有帧数、有每步字幕时间点） — 71 帧

## 10. 汇总
- 输入：12 张 / 5.89 MB
- 导出 A（原尺寸 + 右下角 + 不透明）：12 张，zip 7.90 MB，解压后 7.90 MB，点按钮到落盘 806 ms
- 导出 B（平铺 + 1280 长边 + 红色 60%）：12 张，zip 2.96 MB，805 ms
- zip 是 store 模式（JPEG 本身压不动，二次压缩只费 CPU），所以「解压后体积 ≈ zip 体积」是对的
- 断言：21 / 21 通过

**结论：全部通过。** 12 张真实照片（5.89 MB）拖进浏览器，点一次导出拿到 7.90 MB 的 zip，`unzip -t` 无错、12 个条目全部 OK；尺寸与原图一致 / 限制 1280 时缩到 1280；像素采样证明水印画在右下角预设位置（包围盒 78%..97% × 89%..96%），左上 1/4 区域 0 个像素被改动；预览面板单测：同一张图有字/无字相差 3018 个像素、位置与成片一致（96.7%/95.8% vs 96.8%/95.5%）；平铺模式下每张图的四个象限都有水印覆盖。

## 11. 踩过的坑
1. **自证只测了「导出后的文件」，没测「预览面板」——可观众在视频里只看得到面板。** Day 02 第一版就是栽在这儿：导出文件 17 条断言全绿，但默认字号 5.5% / 透明度 68% 画在 820px 的预览里只有 29px 高，缩进 1080 宽的成片只剩 ~11px，又正好压在同色的经幡上，等于没有。现在面板单独有一条像素断言，默认值也调到 8% / 80%（成片里 ~16px）。
2. **CDP 指定的下载目录里，同名文件会被直接覆盖，不会变成 `xxx (1).zip`。** 第一次跑自证时「等新文件出现」等到超时，看起来像导出失败，其实文件早就在，只是把上次的覆盖了。现在导出 A 之后先把 zip 改名，再导 B。
3. **别在全尺寸 3000×2000 上做像素比对。** 两张 ImageData（各 24MB）+ 两张解码图，一次就把渲染进程顶掉了——同一次运行里 Chrome 的标签页全部消失（连登录用的抖音页也没了，已重开）。现在先缩到 ≤1200px 再比，跑十几次都稳。
4. **`demo.steps` 里用 `type` 打字前要先清空输入框**，否则会拼成「每日一器© 每日一器」。第 3 步的 eval 先 `t.value=''` 再打字。
5. **字号是「占短边百分比」，改最大边长时 px 估算会跟着变**：一开始只在字号滑块里算，报告里出现 `7.000000000000001% · 96px` 这种脏值；已改成 `toFixed(1)` 并在 `board()` 里重算。
6. **平铺 + 白字压在亮照片上会「看不见」**（s7 几乎全白，白水印 45% 的差异小于阈值）：所以平铺那轮自证改用红色 60%，测的是「覆盖范围」而不是好不好看；工具默认仍是主色 #35e0a1。

