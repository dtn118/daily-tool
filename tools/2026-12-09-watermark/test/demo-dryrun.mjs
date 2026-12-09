// 录屏预演：完全按 bin/build.mjs 的方式注入 __zqLoadSamples + 跑 meta.demo.steps，
// 只是把帧写到临时目录，不碰 build/ 和 site/。用来确认 meta.json 里的演示脚本真能跑通。
// 跑法：node tools/2026-12-09-watermark/test/demo-dryrun.mjs
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { record } from '../../../lib/record.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TOOL = path.resolve(HERE, '..');
const ROOT = path.resolve(TOOL, '../..');
const meta = JSON.parse(await fs.readFile(path.join(TOOL, 'meta.json'), 'utf8'));

const sampleDir = path.join(ROOT, 'demo-assets', 'samples');
const sampleFiles = (await fs.readdir(sampleDir)).filter((f) => /\.(jpe?g|png|webp)$/i.test(f)).sort();
const sampleData = [];
for (const f of sampleFiles) {
  const buf = await fs.readFile(path.join(sampleDir, f));
  sampleData.push({ name: f, data: `data:${/\.png$/i.test(f) ? 'image/png' : 'image/jpeg'};base64,${buf.toString('base64')}` });
}
// 和 bin/build.mjs 里那段完全一致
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

const outDir = path.join(os.tmpdir(), 'zq-wm-demo-dryrun');
await fs.rm(outDir, { recursive: true, force: true });

console.log(`预演 ${meta.id}：${meta.demo.width}x${meta.demo.height}，${meta.demo.steps.length} 步`);
const rec = await record('file://' + path.join(TOOL, 'index.html'), {
  width: meta.demo.width,
  height: meta.demo.height,
  steps: meta.demo.steps,
  outDir,
  setup: inject,
});

console.log(`\n收到 ${rec.frames} 帧，时长 ${rec.duration.toFixed(2)}s`);
meta.demo.steps.forEach((s, i) => {
  const mark = rec.marks.find((m) => m.i === i);
  console.log(`  ${String(i).padStart(2)}  ${mark ? mark.at.toFixed(2).padStart(6) + 's' : '   -  '}  ${s.caption || '（空等，给首帧留白）'}`);
});
console.log(`\n帧落在：${outDir}`);
const bad = rec.frames < 20 || rec.duration < 10;
console.log(bad ? '⚠️ 帧数/时长偏少，检查一下演示步骤' : '✅ 演示脚本跑通，可以直接 node bin/build.mjs ' + meta.id);
process.exit(bad ? 1 : 0);
