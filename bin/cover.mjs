// 生成 3:4 竖版封面（抖音封面位是 3:4，直接拿视频帧当封面文字太小）
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderPNG } from '../lib/render.mjs';
import { shrinkPNG } from '../lib/video.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const id = process.argv[2];
if (!id) {
  console.error('用法: node bin/cover.mjs <tool-id>');
  process.exit(1);
}
const meta = JSON.parse(await fs.readFile(path.join(ROOT, 'tools', id, 'meta.json'), 'utf8'));
const accent = meta.accent || '#35e0a1';
const W = 1080, H = 1440;
const lines = meta.hook.lines;
const stats = meta.coverStats || [];

const html = `
<div class="cv">
  <div class="glow"></div>
  <div class="grid"></div>
  <div class="top"><i></i>每日一器<span>/</span><b>DAY ${String(meta.day).padStart(2, '0')}</b></div>
  <h1>${lines.map((l, i) => `<span class="${i === lines.length - 1 ? 'hi' : ''}">${l}</span>`).join('')}</h1>
  <div class="tool"><span class="bar"></span>${meta.name}</div>
  <div class="stats">${stats.map((s) => `<div class="st"><b>${s.v}</b><i>${s.k}</i></div>`).join('')}</div>
  <div class="foot">
    <span class="k">一个 HTML 文件</span>
    <span class="k2">双击就能用 · 源码免费</span>
  </div>
</div>
<style>
  .cv{position:relative;width:${W}px;height:${H}px;overflow:hidden;
    background:linear-gradient(165deg,#080a0d 0%,#0a0e13 55%,#070a0d 100%)}
  .glow{position:absolute;inset:0;
    background:radial-gradient(640px 470px at 6% -4%, ${accent}2b 0%, transparent 62%),
               radial-gradient(520px 400px at 104% 103%, #1a356047 0%, transparent 60%)}
  .grid{position:absolute;inset:0;opacity:.4;
    background-image:linear-gradient(#ffffff0a 1px,transparent 1px),linear-gradient(90deg,#ffffff0a 1px,transparent 1px);
    background-size:72px 72px;mask-image:radial-gradient(72% 62% at 50% 40%,#000 20%,transparent 100%)}
  .top{position:absolute;top:80px;left:72px;display:flex;align-items:center;gap:11px;
    font-size:23px;font-weight:600;color:#96a1b1;letter-spacing:2.5px}
  .top i{width:11px;height:11px;border-radius:99px;background:${accent};box-shadow:0 0 16px ${accent}}
  .top span{color:#39424e}
  .top b{color:${accent};font-family:ui-monospace,Menlo,monospace;letter-spacing:1px}
  h1{position:absolute;left:72px;top:250px;display:flex;flex-direction:column;
    font-size:100px;line-height:1.16;font-weight:850;letter-spacing:-3px}
  h1 span{display:block;color:#f4f8fc}
  h1 .hi{color:${accent}}
  .tool{position:absolute;left:72px;top:672px;display:flex;align-items:center;gap:16px;
    font-size:30px;color:#98a3b3;letter-spacing:1px}
  .tool .bar{width:38px;height:5px;border-radius:9px;background:${accent};display:block}
  .stats{position:absolute;left:72px;right:72px;top:840px;display:flex;gap:13px}
  .st{flex:1;background:#0f1319;border:1px solid #1d232c;border-radius:16px;padding:22px 18px}
  .st b{display:block;font:700 40px/1.1 ui-monospace,Menlo,monospace;color:${accent};letter-spacing:-1px}
  .st i{display:block;margin-top:9px;font-size:20px;color:#6d7887;font-style:normal;letter-spacing:.5px}
  .foot{position:absolute;left:72px;bottom:92px;display:flex;flex-direction:column;gap:9px}
  .foot .k{font-size:37px;font-weight:700;color:#e9eef6;letter-spacing:.5px}
  .foot .k2{font-size:24px;color:#6f7b8a;letter-spacing:1.5px}
</style>`;

const out = path.join(ROOT, 'build', id, 'cover.png');
const big = path.join(ROOT, 'build', id, 'cover@2x.png');
await renderPNG(html, { width: W, height: H, out: big, dsf: 2 });
await shrinkPNG(big, out, W, H);
console.log('✅ 封面:', out);
process.exit(0);
