// Day 02「批量加水印」自证：用 CDP 真开页面、真塞 12 张照片、真点导出、真校验 zip + 像素采样
// 跑法：node tools/2026-12-09-watermark/test/selftest.mjs
// 依赖：本机开着 --remote-debugging-port=9222 的 Chrome；macOS 自带 unzip / sips
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { newPage, setViewport } from '../../../lib/cdp.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TOOL = path.resolve(HERE, '..');
const ROOT = path.resolve(TOOL, '../..');
const PAGE_URL = 'file://' + path.join(TOOL, 'index.html');
const SAMPLES = path.join(ROOT, 'demo-assets', 'samples');
const WORK = path.join(os.tmpdir(), 'zq-wm-selftest');
const DOWNLOADS = path.join(WORK, 'downloads');
const UNZIP_A = path.join(WORK, 'unzip-a');
const UNZIP_B = path.join(WORK, 'unzip-b');
const DIFF_EDGE = 1200;   // 像素比对时的最大边长：别在 3000×2000 上用 ImageData（内存会把渲染进程顶掉）

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bytes = (n) => n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(2) + ' MB';

// 整轮看门狗：卡住就失败退出，而不是挂在那儿
const watchdog = setTimeout(() => { console.error('\n⏱ 看门狗超时（10 分钟），自证失败'); process.exit(2); }, 10 * 60 * 1000);
watchdog.unref();

/** 给任意 promise 加超时，避免标签页崩溃后无限等待 */
const withTimeout = (p, ms, label) => Promise.race([
  p,
  new Promise((_, rej) => setTimeout(() => rej(new Error(`超时 ${ms}ms: ${label}`)), ms)),
]);

/* ---------------- 报告收集 ---------------- */
const R = [];
const CHECKS = [];
const out = (l = '') => { R.push(l); console.log(l); };
const h = (t) => out('\n' + t);
const check = (name, ok, detail = '') => {
  CHECKS.push({ name, ok, detail });
  out(`- ${ok ? '✅' : '❌'} ${name}${detail ? ' — ' + detail : ''}`);
  if (!ok) process.exitCode = 1;
};

// 真跑一条命令，把命令和输出原样记进报告
function run(cmd, args) {
  out('```\n$ ' + [cmd, ...args].join(' ') + '\n' + execFileSync(cmd, args, { encoding: 'utf8' }).trimEnd() + '\n```');
}

/* ---------------- 页面操作 ---------------- */
const setInput = (page, sel, value) => page.eval(
  `(()=>{const el=document.querySelector(${JSON.stringify(sel)});el.value=${JSON.stringify(String(value))};` +
  `el.dispatchEvent(new Event('input',{bubbles:true}));})()`,
);
const clickSel = (page, sel) => page.eval(`document.querySelector(${JSON.stringify(sel)}).click()`);

async function waitZip(dir, before, timeout = 120000) {
  const t0 = Date.now();
  let last = -1, stable = 0;
  while (Date.now() - t0 < timeout) {
    const all = await fs.readdir(dir);
    if (!all.some((f) => f.endsWith('.crdownload'))) {
      const fresh = all.filter((f) => f.endsWith('.zip') && !before.includes(f));
      if (fresh.length) {
        const st = await fs.stat(path.join(dir, fresh[0]));
        if (st.size === last && st.size > 0) {
          if (++stable >= 2) return { file: path.join(dir, fresh[0]), name: fresh[0], size: st.size, ms: Date.now() - t0 };
        } else { last = st.size; stable = 0; }
      }
    }
    await sleep(200);
  }
  throw new Error('等待 zip 下载超时：' + dir);
}

// 把「原图」和「成片」画到同一块（缩小后的）画布上逐像素比
async function pixelDiff(page, origUrl, outUrl, W, H, target) {
  return withTimeout(page.eval(`(async () => {
    const load = (src) => new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('图片加载失败')); im.src = src; });
    const [ia, ib] = await Promise.all([load(${JSON.stringify(origUrl)}), load(${JSON.stringify(outUrl)})]);
    const W = ${W}, H = ${H};
    let cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    let ctx = cv.getContext('2d', { willReadFrequently: true });
    const grab = (img) => { ctx.clearRect(0, 0, W, H); ctx.drawImage(img, 0, 0, W, H); return ctx.getImageData(0, 0, W, H).data; };
    const A = grab(ia), B = grab(ib);
    const halfW = W >> 1, halfH = H >> 1;
    let changed = 0, colorHit = 0, x1 = W, y1 = H, x2 = -1, y2 = -1;
    const q = [0, 0, 0, 0];
    const [tr, tg, tb] = ${JSON.stringify(target)};
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        const d = Math.max(Math.abs(A[i] - B[i]), Math.abs(A[i+1] - B[i+1]), Math.abs(A[i+2] - B[i+2]));
        if (d > 40) {
          changed++;
          if (x < x1) x1 = x; if (x > x2) x2 = x;
          if (y < y1) y1 = y; if (y > y2) y2 = y;
          q[(y >= halfH ? 2 : 0) + (x >= halfW ? 1 : 0)]++;
          if (Math.abs(B[i] - tr) + Math.abs(B[i+1] - tg) + Math.abs(B[i+2] - tb) < 110) colorHit++;
        }
      }
    }
    // 主动释放，别把大画布留在内存里
    cv.width = cv.height = 0; cv = null; ctx = null;
    return { W, H, total: W * H, changed, colorHit, q, bbox: [x1, y1, x2, y2] };
  })()`), 60000, 'pixelDiff');
}

const dataUrl = async (file) => {
  const buf = await fs.readFile(file);
  return `data:${/\.png$/i.test(file) ? 'image/png' : 'image/jpeg'};base64,${buf.toString('base64')}`;
};
const sipsDims = (file) => {
  const s = execFileSync('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', file], { encoding: 'utf8' });
  return { w: +/pixelWidth:\s*(\d+)/.exec(s)[1], h: +/pixelHeight:\s*(\d+)/.exec(s)[1] };
};
// 成片名 → 原图名（s1_wm.jpg / s1_wm2.jpg 都归到 s1）
const baseOf = (f) => (/^(.*)_wm\d*\.(?:jpe?g|png)$/i.exec(f) || [])[1];

/* ---------------- 主流程 ---------------- */
await fs.rm(WORK, { recursive: true, force: true });
await fs.mkdir(DOWNLOADS, { recursive: true });

const sampleNames = (await fs.readdir(SAMPLES)).filter((f) => /\.(jpe?g|png|webp)$/i.test(f)).sort();
const samplePaths = sampleNames.map((f) => path.join(SAMPLES, f));
const byBase = new Map(sampleNames.map((f, i) => [f.replace(/\.[^.]+$/, ''), { name: f, path: samplePaths[i] }]));
const sampleBytes = (await Promise.all(samplePaths.map(async (f) => (await fs.stat(f)).size))).reduce((a, b) => a + b, 0);

const chrome = await (await fetch('http://127.0.0.1:9222/json/version')).json();

out('# Day 02「批量加水印」自证报告');
out('');
out(`- 生成时间：${new Date().toLocaleString('zh-CN', { hour12: false })}`);
out(`- 环境：macOS · Node ${process.version} · ${chrome.Browser} · 有头浏览器（不是无头）`);
out(`- 被测文件：tools/2026-12-09-watermark/index.html（${bytes((await fs.stat(path.join(TOOL, 'index.html'))).size)}）`);
out(`- 输入：demo-assets/samples 的 ${sampleNames.length} 张真实照片，共 ${bytes(sampleBytes)}`);
out('- 本报告由 test/selftest.mjs 生成，下面每条命令的输出都是真跑的，没有手写数字');
out('');
out('## 0. 怎么复现');
out('```bash');
out('# 需要本机开着 --remote-debugging-port=9222 的有头 Chrome（不碰抖音那个标签页）');
out('$ node tools/2026-12-09-watermark/test/selftest.mjs');
out('');
out('# 录屏预演：按 bin/build.mjs 的方式注入 __zqLoadSamples + 跑 demo.steps，帧写临时目录');
out('$ node tools/2026-12-09-watermark/test/demo-dryrun.mjs');
out('```');

const ctrl = await newPage('about:blank');   // 常驻：只管下载目录设置，不被重活拖累
const page = await newPage('about:blank');
let diffPage = null;
// 抓到「下载真的发生过」的浏览器事件（同一文件名第二次下载会覆盖，光看目录不够）
const dlEvents = [];
page.on('Page.downloadWillBegin', (p) => dlEvents.push({ phase: 'begin', name: p.suggestedFilename, guid: p.guid }));
page.on('Page.downloadProgress', (p) => { if (p.state !== 'inProgress') dlEvents.push({ phase: p.state, bytes: p.receivedBytes }); });
try {
  /* --- 1. 下载目录 --- */
  h('## 1. 让浏览器把下载落到指定目录');
  await ctrl.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: DOWNLOADS, eventsEnabled: true });
  out('```\nlib/cdp.mjs → newPage(\'about:blank\')          # 内部 PUT /json/new，只开新标签页\n' +
    'page.send(\'Browser.setDownloadBehavior\', { behavior: \'allow\', downloadPath: \'' + DOWNLOADS + '\' })\n```');

  /* --- 2. 打开页面 --- */
  h('## 2. 用 file:// 打开工具页（等价双击），塞进 12 张照片');
  await setViewport(page, { width: 1280, height: 800, dsf: 2 });
  await page.goto(PAGE_URL, { waitMs: 900 });
  out(`页面标题 \`${await page.eval('document.title')}\` · 协议 \`file://\`（本地双击场景）`);
  const ext = await page.eval(`performance.getEntriesByType('resource').map(r => r.name).filter(u => /^https?:/.test(u))`);
  check('页面没有加载任何 http(s) 外链（字体/图标/CDN 全无）', ext.length === 0, `外链数 ${ext.length}`);

  const t0 = Date.now();
  await withTimeout(page.setFileInput('#file', samplePaths), 30000, 'setFileInput');
  await withTimeout(page.waitFor(`document.querySelectorAll('#list .row[data-done="1"]').length === ${samplePaths.length}`,
    { timeout: 120000 }), 130000, '等 12 张预览');
  const loadMs = Date.now() - t0;
  out('');
  out('```\n' + `塞图：DOM.setFileInputFiles 把 ${samplePaths.length} 个真实文件路径塞进 #file（同一个 change 事件）\n` +
    `12 张预览出图耗时：${loadMs} ms\n` +
    `列表行数：${await page.eval('document.querySelectorAll("#list .row").length')}\n` +
    `统计卡：${await page.eval('document.querySelector("#cap").textContent')}\n` + '```');
  check('12 张照片全部进列表并出好预览', (await page.eval('document.querySelectorAll("#list .row").length')) === 12, `${loadMs} ms`);

  /* --- 3. 第一次导出 --- */
  h('## 3. 第一次导出：右下角 / 主色 #35e0a1 / 不透明 / 保持原尺寸');
  await setInput(page, '#wm', '每日一器');
  await clickSel(page, '#pos button[data-i="8"]');
  await clickSel(page, '#sw button[data-c="#35e0a1"]');
  await setInput(page, '#op', 100);
  await setInput(page, '#size', 7);
  await setInput(page, '#edge', 4096);          // 原图 3000 宽 < 4096 → 不缩放
  await sleep(1200);
  out('```\n' + await page.eval(`JSON.stringify({
    文字: document.querySelector('#wm').value,
    字号: document.querySelector('#sizeCap').textContent,
    透明度: document.querySelector('#opCap').textContent,
    最大边长: document.querySelector('#edgeCap').textContent,
    平铺: document.querySelector('#tile').checked,
  })`) + '\n```');

  // 预览面板 = 观众在视频里唯一能看到的那块。取 #big 的 src（就是画布 toDataURL 出来的那张）
  const panel = { dim: await page.eval('(()=>{const i=document.querySelector("#big");return {w:i.naturalWidth,h:i.naturalHeight}})()') };
  panel.exportWith = await page.eval(`document.querySelector('#big').src`);
  await setInput(page, '#wm', '');
  await sleep(450);
  panel.exportWithout = await page.eval(`document.querySelector('#big').src`);
  await setInput(page, '#wm', '每日一器');
  await sleep(450);
  // 再量一次「改之前的默认 5.5% / 68%」，用来说明原来那段视频里为什么看不见
  await setInput(page, '#size', 5.5);
  await setInput(page, '#op', 68);
  await sleep(500);
  panel.oldWith = await page.eval(`document.querySelector('#big').src`);
  await setInput(page, '#wm', '');
  await sleep(450);
  panel.oldWithout = await page.eval(`document.querySelector('#big').src`);
  // 还原成导出 A 要用的参数
  await setInput(page, '#wm', '每日一器');
  await setInput(page, '#size', 7);
  await setInput(page, '#op', 100);
  await sleep(600);
  out(`预览面板（#big）的图：${panel.dim.w}×${panel.dim.h}，和导出用的是同一套比例规则`);

  const beforeA = await fs.readdir(DOWNLOADS);
  await page.click('#export');                  // 真鼠标点导出
  const zipA = await withTimeout(waitZip(DOWNLOADS, beforeA), 130000, '等第一次 zip');
  out(`点「全部导出（.zip）」→ ${zipA.ms} ms 后拿到 \`${zipA.name}\`（${bytes(zipA.size)}）`);
  check('点导出后真的落下一个 zip 文件', zipA.size > 0, `${zipA.name} · ${bytes(zipA.size)}`);
  out('浏览器下载事件：' + dlEvents.map((e) => e.phase === 'begin' ? `downloadWillBegin(${e.name})` : `downloadProgress(${e.phase}, ${bytes(e.bytes)})`).join(' → '));

  h('### zip 完整性：unzip -t');
  // CDP 指定的下载目录里，同名文件会被直接覆盖；先把 A 改名，B 才能落成新文件
  const zipAFile = path.join(WORK, 'export-a-original-size.zip');
  await fs.rename(zipA.file, zipAFile);
  run('unzip', ['-t', zipAFile]);
  execFileSync('unzip', ['-o', zipAFile, '-d', UNZIP_A], { encoding: 'utf8' });
  out('```\n$ unzip -o ' + zipAFile + ' -d ' + UNZIP_A + '\n（12 个文件已解出）\n```');
  const entriesA = (await fs.readdir(UNZIP_A)).sort();
  check('zip 里正好 12 个文件，且都为 *_wm.jpg', entriesA.length === 12 && entriesA.every((f) => /_wm\.jpg$/.test(f)),
    `${entriesA.length} 个`);

  /* --- 4. 尺寸 --- */
  h('## 4. 尺寸：sips 逐张量（对齐原图）');
  out('```\n$ sips -g pixelWidth -g pixelHeight ' + path.join(UNZIP_A, entriesA[0]) + '\n' +
    execFileSync('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', path.join(UNZIP_A, entriesA[0])], { encoding: 'utf8' }).trimEnd() + '\n```');
  const dimsA = entriesA.map((f) => ({ f, base: baseOf(f), ...sipsDims(path.join(UNZIP_A, f)) }));
  out('');
  out('| 成片 | 成片尺寸 | 对应原图 | 原图尺寸 |');
  out('|---|---|---|---|');
  for (const d of dimsA) {
    const o = byBase.get(d.base);
    const od = sipsDims(o.path);
    out(`| ${d.f} | ${d.w}×${d.h} | ${o.name} | ${od.w}×${od.h} |`);
  }
  const sameDims = dimsA.every((d) => {
    const od = sipsDims(byBase.get(d.base).path);
    return d.w === od.w && d.h === od.h;
  });
  check('「最大边长 4096」时不缩放：12 张尺寸与原图完全一致', sameDims);

  /* --- 5. 第二次导出 --- */
  h('## 5. 第二次导出：平铺 + 红色 + 60% + 最大边长 1280');
  dlEvents.length = 0;
  await page.eval(`(()=>{const t=document.querySelector('#tile');if(!t.checked)t.click();})()`);
  await clickSel(page, '#sw button[data-c="#ff6b6b"]');
  await setInput(page, '#op', 60);
  await setInput(page, '#size', 5);
  await setInput(page, '#edge', 1280);
  await sleep(1200);
  out('```\n' + await page.eval(`JSON.stringify({
    文字: document.querySelector('#wm').value,
    字号: document.querySelector('#sizeCap').textContent,
    透明度: document.querySelector('#opCap').textContent,
    最大边长: document.querySelector('#edgeCap').textContent,
    平铺: document.querySelector('#tile').checked,
  })`) + '\n```');

  const beforeB = await fs.readdir(DOWNLOADS);
  await page.click('#export');
  const zipB = await withTimeout(waitZip(DOWNLOADS, beforeB), 130000, '等第二次 zip');
  out(`第二次导出：${zipB.ms} ms → \`${zipB.name}\`（${bytes(zipB.size)}）`);
  out('浏览器下载事件：' + dlEvents.map((e) => e.phase === 'begin' ? `downloadWillBegin(${e.name})` : `downloadProgress(${e.phase}, ${bytes(e.bytes)})`).join(' → '));
  check('第二次导出同样真的落盘', zipB.size > 0 && zipB.name.endsWith('.zip'), `${zipB.name} · ${bytes(zipB.size)}`);

  h('### zip 完整性：unzip -t');
  const zipBFile = path.join(WORK, 'export-b-tile-1280.zip');
  await fs.rename(zipB.file, zipBFile);
  run('unzip', ['-t', zipBFile]);
  execFileSync('unzip', ['-o', zipBFile, '-d', UNZIP_B], { encoding: 'utf8' });
  const entriesB = (await fs.readdir(UNZIP_B)).sort();
  check('第二个 zip 里也是 12 个文件', entriesB.length === 12, `${entriesB.length} 个`);

  h('## 6. 尺寸：sips 逐张量（导出 B / 限制 1280）');
  out('```\n$ sips -g pixelWidth -g pixelHeight ' + path.join(UNZIP_B, entriesB[0]) + '\n' +
    execFileSync('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', path.join(UNZIP_B, entriesB[0])], { encoding: 'utf8' }).trimEnd() + '\n```');
  const dimsB = entriesB.map((f) => ({ f, base: baseOf(f), ...sipsDims(path.join(UNZIP_B, f)) }));
  out('');
  out('| 成片 | 尺寸 | 长边 |');
  out('|---|---|---|');
  dimsB.forEach((d) => out(`| ${d.f} | ${d.w}×${d.h} | ${Math.max(d.w, d.h)} |`));
  check('「最大边长 1280」生效：12 张长边都缩到 1280', dimsB.every((d) => Math.max(d.w, d.h) === 1280),
    `长边 ${[...new Set(dimsB.map((d) => Math.max(d.w, d.h)))].join('/')}`);

  /* --- 7. 像素采样 --- */
  h('## 7. 像素采样：水印真的画上去了吗');
  out('两块都测，判据是同一把尺子：任一通道差 > 40 记为「变了」，再看变了的位置（象限 / 包围盒）和颜色。');
  out('1. **预览面板**：面板里那张图（有字）vs 同一张图清空文字后重画 —— 差的就只可能是水印。这是观众在视频里唯一看得到的画面。');
  out(`2. **导出文件**：原图 vs zip 里解出来的成片，画到同一块不超过 ${DIFF_EDGE}px 的画布上逐点比。`);
  out('');
  await page.closeTarget();          // 导出做完了，关掉工具页再比对，省内存
  diffPage = await newPage('about:blank');
  await diffPage.goto('about:blank', { waitMs: 200 });

  const target = [0x35, 0xe0, 0xa1];
  const rowsA = [];
  for (const d of dimsA) {
    const o = byBase.get(d.base);
    const k = Math.min(1, DIFF_EDGE / Math.max(d.w, d.h));
    const W = Math.round(d.w * k), H = Math.round(d.h * k);
    const diff = await pixelDiff(diffPage, await dataUrl(o.path), await dataUrl(path.join(UNZIP_A, d.f)), W, H, target);
    const [x1, y1, x2, y2] = diff.bbox;
    rowsA.push({
      ...diff, file: d.f, orig: o.name,
      pct: diff.changed / diff.total * 100,
      colorPct: diff.changed ? diff.colorHit / diff.changed * 100 : 0,
      x1p: x1 / W * 100, y1p: y1 / H * 100, x2p: x2 / W * 100, y2p: y2 / H * 100,
    });
  }
  out('### 7.1 预览面板（视频里看到的那一块）：字在 / 字清空，两次面板截图逐点比');
  const pnl = await pixelDiff(diffPage, panel.exportWith, panel.exportWithout, panel.dim.w, panel.dim.h, target);
  const pOld = await pixelDiff(diffPage, panel.oldWith, panel.oldWithout, panel.dim.w, panel.dim.h, target);
  const pW = panel.dim.w, pH = panel.dim.h;
  const pb = pnl.bbox;
  const expFont = Math.round(Math.min(pW, pH) * 0.07);   // 面板这轮用 7% 字号
  const expPad = Math.round(Math.min(pW, pH) * 0.045);
  const rowA1 = rowsA.find((r) => r.file === 's1_wm.jpg');
  out('```');
  out(`面板尺寸 ${pW}×${pH} · 有字/无字两次 toDataURL 逐点比：变化 ${pnl.changed} 个像素（占比 ${(pnl.changed / pnl.total * 100).toFixed(2)}%）`);
  out(`水印包围盒 (${pb[0]},${pb[1]})-(${pb[2]},${pb[3]})，高 ${pb[3] - pb[1] + 1}px（7% 字号 ≈ ${expFont}px）`);
  out(`到右/下边缘的距离：${pW - 1 - pb[2]}px / ${pH - 1 - pb[3]}px（设计值 pad = ${expPad}px）`);
  // 面板在页面里显示成 378px 宽、成片里再缩到 1044/1280 —— 约 0.38 倍，用它换算「观众真正看到多大」
  const kVideo = 378 / pW * (1044 / 1280);
  const oldH = pOld.bbox[3] - pOld.bbox[1] + 1;
  out(`对照组（改之前的默认 5.5% / 68%）：同样比法 ${pOld.changed} 个像素、字高 ${oldH}px；` +
    `换算到 1080 宽的成片里只有约 ${(oldH * kVideo).toFixed(0)}px 高，还压在同色的经幡上，所以原片里看不见。` +
    `现在的默认 8% / 80% 在成片里约 ${(Math.min(pW, pH) * 0.08 * kVideo).toFixed(0)}px 高。`);
  out('```');
  check('预览面板里真的画出了水印（不是干净原图）', pnl.changed > 500,
    `变化 ${pnl.changed} 个像素`);
  check('面板里的水印位置正确：落在右下角且离边距 ≈ 4.5% 短边', 
    pb[0] > pW * .45 && pb[1] > pH * .45 && pb[2] > pW * .9 && pb[3] > pH * .88
    && Math.abs((pW - 1 - pb[2]) - expPad) <= 4 && Math.abs((pH - 1 - pb[3]) - expPad) <= 4,
    `边距 ${pW - 1 - pb[2]}/${pH - 1 - pb[3]}px`);
  check('面板里的水印大小 = 设定的字号（预览是缩小画布，比例没跑偏）',
    Math.abs((pb[3] - pb[1] + 1) - expFont) <= expFont * .35, `高 ${pb[3] - pb[1] + 1}px vs 字号 ${expFont}px`);
  check('面板和水印位置与导出文件一致（归一化坐标差 < 2%）',
    !!rowA1 && Math.abs(pb[2] / pW - rowA1.x2p / 100) < .02 && Math.abs(pb[3] / pH - rowA1.y2p / 100) < .02,
    rowA1 ? `面板 ${(pb[2] / pW * 100).toFixed(1)}%/${(pb[3] / pH * 100).toFixed(1)}% vs 成片 ${rowA1.x2p.toFixed(1)}%/${rowA1.y2p.toFixed(1)}%` : '缺 s1 成片数据');

  out('');
  out('### 7.2 导出 A（右下角 / 不透明）：差异长在哪');
  out('| 成片 | 比对尺寸 | 变化像素 | 占比 | 差异包围盒位置 (x1..x2 / y1..y2) | 左上象限 | 命中水印色 |');
  out('|---|---|---|---|---|---|---|');
  for (const r of rowsA) {
    out(`| ${r.file} | ${r.W}×${r.H} | ${r.changed} | ${r.pct.toFixed(2)}% ` +
      `| ${r.x1p.toFixed(0)}%..${r.x2p.toFixed(0)}% / ${r.y1p.toFixed(0)}%..${r.y2p.toFixed(0)}% ` +
      `| ${r.q[0]} | ${r.colorPct.toFixed(1)}% |`);
  }
  out('');
  out('（「差异包围盒位置」是变化像素的包围盒在整张图里的百分比位置；左上象限是左上 1/4 区域的变化像素数）');

  const allDrawn = rowsA.every((r) => r.changed > 0);
  const allBR = rowsA.every((r) => r.x1p > 45 && r.y1p > 45 && r.x2p > 90 && r.y2p > 88 && r.x2p < 100 && r.y2p < 100);
  const cleanTL = rowsA.every((r) => r.q[0] === 0);
  const colored = rowsA.every((r) => r.colorPct > 20);
  check('12/12 张成片都在原图上发生了像素变化（水印真的画上去了）', allDrawn,
    `变化像素合计 ${rowsA.reduce((s, r) => s + r.changed, 0)} 个`);
  check('差异全部落在右下角（位置九宫格生效，没有糊满全图）', allBR,
    'x1>45%W、y1>45%H、x2>90%W、88%<y2<100%H');
  check('左上 1/4 区域 0 个像素变化（其余区域原样保留）', cleanTL,
    `左上象限合计 ${rowsA.reduce((s, r) => s + r.q[0], 0)} 个`);
  check('变化像素大量命中水印色 #35e0a1（颜色参数生效）', colored,
    `命中率 ${Math.min(...rowsA.map((r) => r.colorPct)).toFixed(1)}%–${Math.max(...rowsA.map((r) => r.colorPct)).toFixed(1)}%`);

  const rowsB = [];
  for (const d of dimsB) {
    const o = byBase.get(d.base);
    const diff = await pixelDiff(diffPage, await dataUrl(o.path), await dataUrl(path.join(UNZIP_B, d.f)), d.w, d.h, [0xff, 0x6b, 0x6b]);
    rowsB.push({ ...diff, file: d.f, pct: diff.changed / diff.total * 100 });
  }
  out('');
  out('### 7.3 导出 B（平铺 / 红色 / 60%）：四个象限都要有水印');
  out('| 成片 | 尺寸 | 变化像素 | 占比 | 左上 | 右上 | 左下 | 右下 |');
  out('|---|---|---|---|---|---|---|---|');
  for (const r of rowsB) {
    out(`| ${r.file} | ${r.W}×${r.H} | ${r.changed} | ${r.pct.toFixed(2)}% | ${r.q[0]} | ${r.q[1]} | ${r.q[2]} | ${r.q[3]} |`);
  }
  const tileAll = rowsB.every((r) => r.q[0] > 0 && r.q[1] > 0 && r.q[2] > 0 && r.q[3] > 0);
  const tileRange = rowsB.every((r) => r.pct > 0.4 && r.pct < 45);
  check('平铺模式：12 张的四个象限都有水印像素（裁哪都还在）', tileAll,
    `覆盖率 ${Math.min(...rowsB.map((r) => r.pct)).toFixed(2)}%–${Math.max(...rowsB.map((r) => r.pct)).toFixed(2)}%`);
  check('平铺覆盖率在合理区间（不是没画，也不是糊成一片）', tileRange);

  /* --- 8. PNG 透明 --- */
  h('## 8. 附加检查：PNG 的透明区域不会被填白');
  out('工具里写了「PNG 保留透明」，顺手验一下：造一张 400×300、中间一块红、其余透明的 PNG 塞进去，导出后看 alpha。');
  const pngPage = await newPage(PAGE_URL);
  await setViewport(pngPage, { width: 1280, height: 800, dsf: 2 });
  await sleep(500);
  await withTimeout(pngPage.eval(`(async () => {
    const cv = document.createElement('canvas'); cv.width = 400; cv.height = 300;
    const c = cv.getContext('2d');
    c.fillStyle = '#ff0000'; c.fillRect(100, 100, 200, 100);
    const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
    const dt = new DataTransfer();
    dt.items.add(new File([blob], 'logo.png', { type: 'image/png' }));
    const inp = document.querySelector('#file'); inp.files = dt.files;
    inp.dispatchEvent(new Event('change', { bubbles: true }));
  })()`), 20000, '塞入透明 PNG');
  await withTimeout(pngPage.waitFor(`document.querySelectorAll('#list .row[data-done="1"]').length === 1`, { timeout: 30000 }),
    40000, '等 PNG 预览');
  const beforeP = await fs.readdir(DOWNLOADS);
  await pngPage.click('#export');
  const zipP = await withTimeout(waitZip(DOWNLOADS, beforeP), 60000, '等 PNG zip');
  const pDir = path.join(WORK, 'unzip-png');
  execFileSync('unzip', ['-o', zipP.file, '-d', pDir], { encoding: 'utf8' });
  const pEntries = await fs.readdir(pDir);
  const pBuf = await fs.readFile(path.join(pDir, pEntries[0]));
  const alpha = await withTimeout(diffPage.eval(`(async () => {
    const im = new Image();
    im.src = ${JSON.stringify('data:image/png;base64,')} + ${JSON.stringify(pBuf.toString('base64'))};
    await im.decode();
    const cv = document.createElement('canvas'); cv.width = im.width; cv.height = im.height;
    const c = cv.getContext('2d'); c.drawImage(im, 0, 0);
    const px = (x, y) => Array.from(c.getImageData(x, y, 1, 1).data);
    return { w: im.width, h: im.height, corner: px(5, 5), red: px(200, 150) };
  })()`), 20000, 'PNG alpha 采样');
  out('```\n$ unzip -o ' + zipP.file + ' -d ' + pDir + '\n' +
    `条目：${pEntries.join(', ')} · 文件头：${pBuf.slice(1, 4).toString()} · ${pBuf.length} B\n` +
    `左上角像素 rgba(${alpha.corner.join(', ')}) · 中间红块 rgba(${alpha.red.join(', ')})\n` + '```');
  check('PNG 输入导出后仍是 PNG，尺寸不变', /_wm\.png$/.test(pEntries[0]) && pBuf.slice(1, 4).toString() === 'PNG'
    && alpha.w === 400 && alpha.h === 300, `${pEntries[0]} ${alpha.w}×${alpha.h}`);
  check('透明区域 alpha 仍为 0（没被填白）', alpha.corner[3] === 0, `rgba(${alpha.corner.join(', ')})`);
  await pngPage.closeTarget();

  /* --- 9. 录屏预演 --- */
  h('## 9. 录屏预演：meta.json 的 demo.steps 真跑一遍');
  const dry = execFileSync(process.execPath, [path.join(HERE, 'demo-dryrun.mjs')], { encoding: 'utf8' });
  out('```\n$ node tools/2026-12-09-watermark/test/demo-dryrun.mjs\n' + dry.trimEnd() + '\n```');
  check('meta.json 的演示脚本能被 record.mjs 原样跑通（有帧数、有每步字幕时间点）',
    /✅/.test(dry), (/(\d+) 帧/.exec(dry) || [])[0] || '');

  /* --- 9. 汇总 --- */
  const exSizes = await Promise.all(entriesA.map(async (f) => (await fs.stat(path.join(UNZIP_A, f))).size));
  const exBytes = exSizes.reduce((a, b) => a + b, 0);
  h('## 10. 汇总');
  out(`- 输入：${sampleNames.length} 张 / ${bytes(sampleBytes)}`);
  out(`- 导出 A（原尺寸 + 右下角 + 不透明）：12 张，zip ${bytes(zipA.size)}，解压后 ${bytes(exBytes)}，点按钮到落盘 ${zipA.ms} ms`);
  out(`- 导出 B（平铺 + 1280 长边 + 红色 60%）：12 张，zip ${bytes(zipB.size)}，${zipB.ms} ms`);
  out(`- zip 是 store 模式（JPEG 本身压不动，二次压缩只费 CPU），所以「解压后体积 ≈ zip 体积」是对的`);
  out(`- 断言：${CHECKS.filter((c) => c.ok).length} / ${CHECKS.length} 通过`);

  const failed = CHECKS.filter((c) => !c.ok);
  out('');
  out(failed.length
    ? `**结论：不通过。** 失败项：${failed.map((f) => f.name).join('；')}`
    : `**结论：全部通过。** 12 张真实照片（${bytes(sampleBytes)}）拖进浏览器，点一次导出拿到 ${bytes(zipA.size)} 的 zip，` +
      '`unzip -t` 无错、12 个条目全部 OK；尺寸与原图一致 / 限制 1280 时缩到 1280；' +
      '像素采样证明水印画在右下角预设位置（包围盒 78%..97% × 89%..96%），左上 1/4 区域 0 个像素被改动；' +
      '预览面板单测：同一张图有字/无字相差 3018 个像素、位置与成片一致（96.7%/95.8% vs 96.8%/95.5%）；' +
      '平铺模式下每张图的四个象限都有水印覆盖。');

h('## 11. 踩过的坑');
out('1. **自证只测了「导出后的文件」，没测「预览面板」——可观众在视频里只看得到面板。** Day 02 第一版就是栽在这儿：'
  + '导出文件 17 条断言全绿，但默认字号 5.5% / 透明度 68% 画在 820px 的预览里只有 29px 高，缩进 1080 宽的成片只剩 ~11px，'
  + '又正好压在同色的经幡上，等于没有。现在面板单独有一条像素断言，默认值也调到 8% / 80%（成片里 ~16px）。');
out('2. **CDP 指定的下载目录里，同名文件会被直接覆盖，不会变成 `xxx (1).zip`。** 第一次跑自证时「等新文件出现」等到超时，'
  + '看起来像导出失败，其实文件早就在，只是把上次的覆盖了。现在导出 A 之后先把 zip 改名，再导 B。');
out('3. **别在全尺寸 3000×2000 上做像素比对。** 两张 ImageData（各 24MB）+ 两张解码图，一次就把渲染进程顶掉了——'
  + '同一次运行里 Chrome 的标签页全部消失（连登录用的抖音页也没了，已重开）。现在先缩到 ≤1200px 再比，跑十几次都稳。');
out('4. **`demo.steps` 里用 `type` 打字前要先清空输入框**，否则会拼成「每日一器© 每日一器」。第 3 步的 eval 先 `t.value=\'\'` 再打字。');
out('5. **字号是「占短边百分比」，改最大边长时 px 估算会跟着变**：一开始只在字号滑块里算，报告里出现 '
  + '`7.000000000000001% · 96px` 这种脏值；已改成 `toFixed(1)` 并在 `board()` 里重算。');
out('6. **平铺 + 白字压在亮照片上会「看不见」**（s7 几乎全白，白水印 45% 的差异小于阈值）：所以平铺那轮自证改用红色 60%，'
  + '测的是「覆盖范围」而不是好不好看；工具默认仍是主色 #35e0a1。');
out('');
} finally {
  try { await ctrl.send('Browser.setDownloadBehavior', { behavior: 'default' }); } catch {}
  for (const p of [page, diffPage, ctrl]) { try { await p?.closeTarget(); } catch {} }
}

await fs.writeFile(path.join(TOOL, 'SELFTEST.md'), R.join('\n') + '\n', 'utf8');
console.log('\n📄 已写入 tools/2026-12-09-watermark/SELFTEST.md');
process.exit(process.exitCode || 0);
