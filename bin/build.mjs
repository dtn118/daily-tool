// 总装：读 meta.json → 注入样例数据 → 录屏 → 渲染字幕层 → 合成 9:16 成片
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { record } from '../lib/record.mjs';
import { renderPNG, BRAND } from '../lib/render.mjs';
import { encodeFrames, compose, probe, shrinkPNG } from '../lib/video.mjs';
import { synthAll } from '../lib/tts.mjs';
import { makeBed, buildTrack, mux } from '../lib/audio.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const W = 1080, H = 1920;
const DEMO_START = 1.5;
const OUTRO_BASE = 3.4;
let OUTRO = OUTRO_BASE;
const ACCENT = '#35e0a1';

const args = process.argv.slice(2);
const toolId = args[0];
if (!toolId) {
  console.error('用法: node bin/build.mjs <tool-id> [--skip-record]');
  process.exit(1);
}
const skipRecord = args.includes('--skip-record');

const toolDir = path.join(ROOT, 'tools', toolId);
const meta = JSON.parse(await fs.readFile(path.join(toolDir, 'meta.json'), 'utf8'));
const accent = meta.accent || ACCENT;
const buildDir = path.join(ROOT, 'build', meta.id);
const framesDir = path.join(buildDir, 'frames');
await fs.mkdir(buildDir, { recursive: true });

const log = (...a) => console.log('·', ...a);

/* ---------------- 1. 录屏 ---------------- */
let rec;
let tts = null;
let ttsOutro = null;
if (skipRecord) {
  rec = JSON.parse(await fs.readFile(path.join(buildDir, 'record.json'), 'utf8'));
  log('复用已有录屏', rec.duration.toFixed(2) + 's');
} else {
  const sampleDir = path.join(ROOT, 'demo-assets', 'samples');
  const sampleFiles = (await fs.readdir(sampleDir)).filter((f) => /\.(jpe?g|png|webp)$/i.test(f)).sort();
  const sampleData = [];
  for (const f of sampleFiles) {
    const buf = await fs.readFile(path.join(sampleDir, f));
    const mime = /\.png$/i.test(f) ? 'image/png' : 'image/jpeg';
    sampleData.push({ name: f, data: `data:${mime};base64,${buf.toString('base64')}` });
  }
  const inject = `(() => {
    const S = ${JSON.stringify(sampleData)};
    window.__zqLoadSamples = async () => {
      const dt = new DataTransfer();
      for (const s of S) {
        const blob = await (await fetch(s.data)).blob();
        dt.items.add(new File([blob], 'IMG_' + s.name.replace(/\\D/g,'').padStart(4,'0') + '.jpg', {type:'image/jpeg'}));
      }
      const inp = document.querySelector('#file');
      inp.files = dt.files;
      inp.dispatchEvent(new Event('change', {bubbles:true}));
    };
  })();`;

  // 先配音：拿到每句解说的真实时长，再反过来定录屏每一步停多久
  const voiceTexts = meta.demo.steps.map((st) => st.voice || '');
  const hasVoice = voiceTexts.some((t) => t.trim());
  if (hasVoice) {
    log(`配音 ${voiceTexts.filter((t) => t.trim()).length} 句`);
    tts = await synthAll(voiceTexts);
    meta.demo.steps.forEach((st, i) => {
      if (!tts[i]) return;
      const d = tts[i].dur;
      // 第 0 句从片头 0.35s 开始说，其余跟着录屏步骤走
      st.pause = i === 0
        ? Math.max(1200, Math.round((d - (DEMO_START - 0.35) + 0.45) * 1000))
        : Math.max(st.pause || 600, Math.round((d + 0.4) * 1000));
    });
    log('每步停顿（由解说时长决定）:', meta.demo.steps.map((st, i) => tts[i] ? `${(st.pause / 1000).toFixed(1)}s` : '-').join(' / '));

    // 片尾也要有声音，否则最后几秒是死寂
    if (meta.cta && meta.cta.voice) {
      [ttsOutro] = await synthAll([meta.cta.voice]);
      OUTRO = Math.max(OUTRO_BASE, +(ttsOutro.dur + 0.8).toFixed(2));
      log(`片尾解说 ${ttsOutro.dur.toFixed(2)}s → 片尾时长 ${OUTRO}s`);
    }
  }

  log(`录屏 ${meta.demo.width}x${meta.demo.height}，${meta.demo.steps.length} 步`);
  rec = await record('file://' + path.join(toolDir, 'index.html'), {
    width: meta.demo.width,
    height: meta.demo.height,
    steps: meta.demo.steps,
    outDir: framesDir,
    setup: inject,
  });
  await fs.writeFile(path.join(buildDir, 'record.json'), JSON.stringify(rec, null, 2));
  log(`收到 ${rec.frames} 帧，时长 ${rec.duration.toFixed(2)}s`);
}

/* ---------------- 2. 帧序列 → 中间视频 ---------------- */
const rawMp4 = path.join(buildDir, 'raw.mp4');
if (!skipRecord) {
  log('编码录屏片段');
  await encodeFrames({ framesDir, listPath: rec.listPath, out: rawMp4, fps: 30 });
}

/* ---------------- 3. 静态底版 ---------------- */
const demoW = 1000;
const demoH = Math.round((meta.demo.height / meta.demo.width) * demoW);
const demoY = 520;
const props = meta.props || ['本地处理 · 不上传', '拖进去就行 · 无需注册', '一个 HTML 文件 · 双击可用'];

const bgHTML = `
<div class="stage">
  <div class="top">
    <span class="mk">${String(meta.day).padStart(2, '0')}</span>
    <span class="nm">每日一器</span>
    <span class="sep"></span>
    <span class="day">DAY ${String(meta.day).padStart(2, '0')}</span>
    <span class="tool">${meta.name} · 单个 HTML 文件</span>
  </div>
  <div class="hair"></div>

  <h1 class="hook">${meta.hook.lines.map((l, i) => `<span class="${i === meta.hook.lines.length - 1 ? 'hi' : ''}">${l}</span>`).join('')}</h1>
  <div class="sub">${meta.hook.sub}</div>

  <div class="frame" style="left:${(W - demoW) / 2 - 1}px;top:${demoY - 45}px;width:${demoW + 2}px;height:${demoH + 46}px">
    <div class="chrome">
      <span class="dots"><i></i><i></i><i></i></span>
      <span class="url">file:///每日一器/${meta.id}/index.html</span>
    </div>
    <div class="screen">
      <div class="sk" style="transform:scale(${demoW / 1280})">
        <div class="sk-top"><span class="sk-mk"></span><span class="sk-h"></span><span class="sk-sh"></span><span class="sk-pill"></span></div>
        <div class="sk-body">
          <div class="sk-side">
            <span class="sk-l"></span><span class="sk-c"></span>
            <span class="sk-l"></span><span class="sk-c"></span>
            <span class="sk-l"></span><span class="sk-c"></span>
            <span class="sk-block"></span>
            <span class="sk-btn"></span><span class="sk-btn ghost"></span>
          </div>
          <div class="sk-main">
            <div class="sk-drop"><span class="sk-ic"></span><span class="sk-h2"></span><span class="sk-sh2"></span></div>
          </div>
        </div>
      </div>
    </div>
  </div>

  <div class="props">${props.map((p) => `<span>${p}</span>`).join('')}</div>

  <div class="next">
    <div class="l1">源码 <b>+</b> 模板 · 评论区置顶自取</div>
    <div class="l2">${meta.next || ''}</div>
  </div>

  <div class="hair low"></div>
  <div class="foot"><span>源码免费 · 主页自取</span><span class="r">一个 HTML 文件 · 0 依赖</span></div>
</div>
<style>
  .stage{position:relative;width:${W}px;height:${H}px;overflow:hidden;background:#070809;
    font-family:"PingFang SC","Hiragino Sans GB",system-ui,sans-serif;-webkit-font-smoothing:antialiased}

  /* 顶栏：品牌标记 + 产品名，右对齐一行说明 */
  .top{position:absolute;left:72px;right:72px;top:92px;height:34px;display:flex;align-items:center;gap:14px}
  .mk{width:34px;height:34px;border-radius:8px;background:${accent};color:#04150f;
    font:700 15px/34px ui-monospace,Menlo,monospace;text-align:center;letter-spacing:0}
  .nm{font-size:25px;font-weight:600;color:#e9eef3;letter-spacing:1px}
  .sep{width:1px;height:16px;background:#242a31}
  .day{font:500 21px/1 ui-monospace,Menlo,monospace;color:#79818a;letter-spacing:1.5px}
  .tool{margin-left:auto;font-size:22px;color:#6d757e;letter-spacing:.3px}
  .hair{position:absolute;left:72px;right:72px;top:156px;height:1px;background:#1a1e23}
  .hair.low{top:1500px;background:#15181c}

  /* 钩子：两行、行高紧、字重 600；最后一行用主色 */
  .hook{position:absolute;left:72px;top:190px;font-size:92px;font-weight:600;line-height:1.06;
    letter-spacing:-2px;display:flex;flex-direction:column;color:#f4f6f8}
  .hook span{display:block}
  .hook .hi{color:${accent}}
  .sub{position:absolute;left:74px;top:408px;font-size:26px;color:#7f878f;letter-spacing:.4px}

  /* 录屏窗口：44px 假浏览器标题栏 + 1px 描边，不发光 */
  .frame{position:absolute;border:1px solid #262b31;border-radius:10px;overflow:hidden;
    background:#0b0d0f;box-shadow:0 60px 120px -50px #000,0 2px 10px -4px #000}
  .chrome{height:44px;display:flex;align-items:center;gap:14px;padding:0 17px;
    background:#0c0f12;border-bottom:1px solid #1a1e23}
  .dots{display:flex;gap:6px}
  .dots i{width:8px;height:8px;border-radius:50%;background:#242a31}
  .url{font:400 13px/1 ui-monospace,Menlo,monospace;color:#4c545c;letter-spacing:.2px}
  .screen{position:relative;height:100%;background:#0a0c0f;overflow:hidden}
  .sk{width:1280px;height:800px;transform-origin:0 0}
  .sk-top{height:56px;display:flex;align-items:center;gap:14px;padding:0 26px;border-bottom:1px solid #181d22}
  .sk-mk{width:34px;height:34px;border-radius:9px;background:#234034}
  .sk-h{width:150px;height:13px;border-radius:3px;background:#242a31}
  .sk-sh{width:250px;height:10px;border-radius:3px;background:#191f25}
  .sk-pill{width:120px;height:22px;border-radius:11px;background:#191f25;margin-left:auto}
  .sk-body{display:flex;height:744px}
  .sk-side{width:300px;border-right:1px solid #181d22;padding:18px;display:flex;flex-direction:column;gap:12px}
  .sk-l{width:70px;height:9px;border-radius:3px;background:#1d232a}
  .sk-c{width:100%;height:26px;border-radius:5px;background:#171d23}
  .sk-block{height:88px;border-radius:7px;background:#141a1f;margin-top:10px}
  .sk-btn{height:34px;border-radius:7px;background:#1d3a2e}
  .sk-btn.ghost{background:#151b20}
  .sk-main{flex:1;padding:20px;display:flex}
  .sk-drop{flex:1;border:1px solid #191f25;border-radius:9px;background:#0d1013;display:flex;
    flex-direction:column;align-items:center;justify-content:center;gap:9px}
  .sk-ic{width:44px;height:44px;border-radius:10px;background:#1a2026}
  .sk-h2{width:210px;height:11px;border-radius:3px;background:#252c33}
  .sk-sh2{width:150px;height:9px;border-radius:3px;background:#1c2329}

  /* 三条卖点压成一条三栏规格带，不用胶囊 */
  .props{position:absolute;left:40px;width:1000px;top:1272px;display:flex;
    border-top:1px solid #1a1e23;border-bottom:1px solid #1a1e23}
  .props span{flex:1;text-align:center;font-size:21px;color:#8b929a;padding:19px 0;letter-spacing:.2px}
  .props span+span{border-left:1px solid #1a1e23}

  .next{position:absolute;left:72px;top:1376px}
  .next .l1{font-size:29px;color:#e3e8ed;font-weight:600;letter-spacing:.3px}
  .next .l1 b{color:${accent};font-weight:600}
  .next .l2{margin-top:18px;font-size:21px;color:#5c636b;letter-spacing:1.2px}

  .foot{position:absolute;left:72px;right:72px;top:1532px;display:flex;justify-content:space-between;
    font-size:19px;color:#3f454d;letter-spacing:1.5px}
  .foot .r{font-family:ui-monospace,Menlo,monospace;letter-spacing:.5px;color:#343a41}
</style>`;

const bgPNG = path.join(buildDir, 'bg.png');
log('渲染底版');
await renderPNG(bgHTML, { width: W, height: H, out: bgPNG, dsf: 2 });

/* ---------------- 4. 字幕层 ---------------- */
const demoEnd = DEMO_START + rec.duration;
const captions = meta.demo.steps
  .map((s, i) => ({ ...s, at: rec.marks.find((m) => m.i === i)?.at ?? 0 }))
  .filter((s) => s.caption);

const overlays = [];
for (let i = 0; i < captions.length; i++) {
  const c = captions[i];
  const start = DEMO_START + c.at;
  const next = captions[i + 1];
  const end = next ? DEMO_START + next.at : demoEnd;
  if (end - start < 0.15) continue;
  const html = `
  <div class="cap">
    <b>${String(c.n ?? i + 1).padStart(2, '0')}/${String(captions.length).padStart(2, '0')}</b>
    <i></i>
    <span>${c.caption}</span>
  </div>
  <style>
    .cap{position:absolute;left:72px;top:1180px;display:flex;align-items:center;gap:18px;white-space:nowrap}
    .cap b{font:500 19px/1 ui-monospace,Menlo,monospace;color:#5b626a;letter-spacing:1px}
    .cap i{width:1px;height:22px;background:#272c32}
    .cap span{font-size:40px;font-weight:600;color:#f2f5f7;letter-spacing:.4px}
  </style>`;
  const big = path.join(buildDir, `cap${i}@2x.png`);
  const png = path.join(buildDir, `cap${i}.png`);
  await renderPNG(html, { width: W, height: H, out: big, transparent: true, dsf: 2 });
  await shrinkPNG(big, png, W, H);
  overlays.push({ png, start: +start.toFixed(2), end: +end.toFixed(2) });
}

/* ---------------- 5. 片尾 CTA ---------------- */
const ctaHTML = `
<div class="cta">
  <div class="top">
    <span class="mk">${String(meta.day).padStart(2, '0')}</span>
    <span class="nm">每日一器</span>
    <span class="sep"></span>
    <span class="day">DAY ${String(meta.day).padStart(2, '0')}</span>
    <span class="tool">源码免费 · 主页自取</span>
  </div>
  <div class="hair"></div>

  <div class="ghost">${String(meta.day).padStart(2, '0')}</div>

  <div class="k">${meta.cta.kicker}</div>
  <h2>${meta.cta.title.map((t, i) => `<span class="${i ? 'hi' : ''}">${t}</span>`).join('')}</h2>
  <div class="rule"></div>
  <p>${meta.cta.sub}</p>
  <div class="file"><b>index.html</b><span>单文件 · 0 依赖 · 离线可用</span></div>

  <div class="hair low"></div>
  <div class="foot"><span>${meta.next || ''}</span><span class="r">${meta.name}</span></div>
</div>
<style>
  .cta{position:absolute;inset:0;background:#070809;
    font-family:"PingFang SC","Hiragino Sans GB",system-ui,sans-serif;
    -webkit-font-smoothing:antialiased;overflow:hidden}
  .top{position:absolute;left:72px;right:72px;top:92px;height:34px;display:flex;align-items:center;gap:14px}
  .mk{width:34px;height:34px;border-radius:8px;background:${accent};color:#04150f;
    font:700 15px/34px ui-monospace,Menlo,monospace;text-align:center}
  .nm{font-size:25px;font-weight:600;color:#e9eef3;letter-spacing:1px}
  .sep{width:1px;height:16px;background:#242a31}
  .day{font:500 21px/1 ui-monospace,Menlo,monospace;color:#79818a;letter-spacing:1.5px}
  .tool{margin-left:auto;font-size:22px;color:#6d757e}
  .hair{position:absolute;left:72px;right:72px;top:156px;height:1px;background:#1a1e23}
  .hair.low{top:1500px;background:#15181c}

  /* 背景只放一个巨大的等宽日号，当作印刷底纹 */
  .ghost{position:absolute;right:-24px;top:1010px;
    font:700 520px/1 ui-monospace,Menlo,monospace;color:#0d1013;letter-spacing:-30px}

  .k{position:absolute;left:72px;top:520px;font:500 22px/1 ui-monospace,Menlo,monospace;
    color:${accent};letter-spacing:5px}
  h2{position:absolute;left:72px;top:574px;display:flex;flex-direction:column;
    font-size:86px;font-weight:600;line-height:1.08;letter-spacing:-2px;color:#f4f6f8}
  h2 .hi{color:${accent}}
  .rule{position:absolute;left:72px;top:814px;width:72px;height:3px;background:${accent}}
  p{position:absolute;left:72px;top:854px;font-size:30px;color:#8b929a;letter-spacing:.6px}
  .file{position:absolute;left:72px;top:960px;display:flex;align-items:center;gap:14px;
    border:1px solid #1e2227;border-radius:8px;padding:14px 20px}
  .file b{font:500 21px/1 ui-monospace,Menlo,monospace;color:#c9d1d9;letter-spacing:.3px}
  .file span{font-size:19px;color:#5a6067}

  .foot{position:absolute;left:72px;right:72px;top:1532px;display:flex;justify-content:space-between;
    font-size:19px;color:#3f454d;letter-spacing:1.2px}
  .foot .r{font-family:ui-monospace,Menlo,monospace;letter-spacing:.5px;color:#343a41}
</style>`;
const ctaBig = path.join(buildDir, 'cta@2x.png');
const ctaPNG = path.join(buildDir, 'cta.png');
await renderPNG(ctaHTML, { width: W, height: H, out: ctaBig, dsf: 2, transparent: false });
await shrinkPNG(ctaBig, ctaPNG, W, H);
overlays.push({ png: ctaPNG, start: +(demoEnd + 0.25).toFixed(2), end: +(demoEnd + OUTRO).toFixed(2) });

const total = +(demoEnd + OUTRO).toFixed(2);

/* ---------------- 6. 合成画面 ---------------- */
log(`合成 ${total}s 成片，${overlays.length} 层字幕`);
const silentMp4 = path.join(buildDir, 'silent.mp4');
const finalMp4 = path.join(buildDir, `${meta.id}.mp4`);
await compose({
  bg: bgPNG, demo: rawMp4, demoStart: DEMO_START, overlays,
  out: silentMp4, width: W, height: H, demoW, demoY, total,
});

/* ---------------- 7. 声音：解说 + 背景音床 ---------------- */
if (tts && tts.some(Boolean)) {
  const segs = [];
  meta.demo.steps.forEach((st, i) => {
    if (!tts[i]) return;
    const mark = rec.marks.find((m) => m.i === i);
    const at = i === 0 ? 0.35 : DEMO_START + (mark ? mark.at : 0);
    segs.push({ file: tts[i].file, at: +at.toFixed(2) });
  });
  if (ttsOutro) segs.push({ file: ttsOutro.file, at: +(demoEnd + 0.35).toFixed(2) });
  const bed = path.join(buildDir, 'bed.m4a');
  const track = path.join(buildDir, 'track.m4a');
  // 如果你自己放了曲子（demo-assets/bgm/*.mp3|m4a|wav），就用你的，不再合成音床
  const bgmDir = path.join(ROOT, 'demo-assets', 'bgm');
  const custom = await fs.readdir(bgmDir).catch(() => []);
  const track0 = custom.find((f) => /\.(mp3|m4a|wav|aac)$/i.test(f));
  if (track0) {
    log('使用自定义背景音乐:', track0);
    await fs.copyFile(path.join(bgmDir, track0), bed);
  } else {
    log('生成背景音床');
    await makeBed(total, bed);
  }
  log(`混音：${segs.length} 句解说 + 音床`);
  await buildTrack({ segments: segs, total, bedPath: bed, out: track });
  await mux(silentMp4, track, finalMp4);
  log('已成片（含解说+背景音）');
} else {
  await fs.copyFile(silentMp4, finalMp4);
  log('⚠️ 没有配置解说词，成片无音轨');
}

const info = await probe(finalMp4);
const result = {
  id: meta.id, video: finalMp4, duration: info.duration, bytes: info.bytes,
  demoDuration: +rec.duration.toFixed(2), total, captions: overlays.length,
};
await fs.writeFile(path.join(buildDir, 'result.json'), JSON.stringify(result, null, 2));
console.log('\n✅ 成片:', finalMp4);
console.log(`   ${info.duration?.toFixed(2)}s · ${(info.bytes / 1048576).toFixed(1)}MB`);
