// 用 CDP screencast 录屏：只在画面变化时收帧，帧时间戳精确 → 真实操作节奏
import { newPage, setViewport } from './cdp.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * @param {string} url  file:// 或 http 页面
 * @param {{width:number,height:number,steps:Array,outDir:string,keepAlive?:number}} opts
 * steps: [{wait},{eval},{click},{hover},{move:[x,y]},{type:{sel,text}},{scroll:{dy}}]
 */
export async function record(url, { width = 1280, height = 800, steps = [], outDir, settleMs = 600, setup = null }) {
  await fs.mkdir(outDir, { recursive: true });
  const page = await newPage('about:blank');
  const frames = [];
  const marks = [];
  let endedAt = null;

  try {
    await setViewport(page, { width, height, dsf: 2 });
    await page.send('Page.enable');
    await page.goto(url, { waitMs: 900 });
    await page.waitFor('document.readyState === "complete"', { timeout: 10000 }).catch(() => {});
    if (setup) await page.eval(setup);
    await new Promise((r) => setTimeout(r, settleMs));

    page.on('Page.screencastFrame', async (p) => {
      frames.push({ ts: Date.now() / 1000, data: p.data });
      try { await page.send('Page.screencastFrameAck', { sessionId: p.sessionId }); } catch {}
    });

    await page.send('Page.startScreencast', {
      format: 'jpeg', quality: 92, maxWidth: width, maxHeight: height, everyNthFrame: 1,
    });
    // 先静置一拍，保证首帧落在 t=0
    await new Promise((r) => setTimeout(r, 350));

    for (let si = 0; si < steps.length; si++) {
      const step = steps[si];
      marks.push({ i: si, at: Date.now() / 1000 });
      if (step.wait) await new Promise((r) => setTimeout(r, step.wait));
      if (step.eval) await page.eval(step.eval, { awaitPromise: true });
      if (step.hover) {
        const p = await boxOf(page, step.hover);
        if (p) await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
      }
      if (step.click) {
        const p = await boxOf(page, step.click);
        if (!p) throw new Error('录制脚本找不到元素: ' + step.click);
        await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
        await new Promise((r) => setTimeout(r, 120));
        await page.clickAt(p.x, p.y);
      }
      if (step.type) {
        await page.click(step.type.sel);
        await page.humanType(step.type.text);
      }
      if (step.scroll) {
        await page.send('Input.dispatchMouseEvent', {
          type: 'mouseWheel', x: width / 2, y: height / 2, deltaX: 0, deltaY: step.scroll.dy,
        });
      }
      if (step.pause) await new Promise((r) => setTimeout(r, step.pause));
    }

    await new Promise((r) => setTimeout(r, 400));
    endedAt = Date.now() / 1000;
    await page.send('Page.stopScreencast');
  } finally {
    await page.closeTarget();
  }

  // 落盘：按时间戳算每帧时长
  const t0frame = frames[0]?.ts ?? 0;
  const written = [];
  for (let i = 0; i < frames.length; i++) {
    const name = `f${String(i).padStart(5, '0')}.jpg`;
    await fs.writeFile(path.join(outDir, name), Buffer.from(frames[i].data, 'base64'));
    const next = frames[i + 1]?.ts ?? frames[i].ts + 0.1;
    written.push({ file: name, start: frames[i].ts - t0frame, dur: Math.max(0.008, next - frames[i].ts) });
  }
  // 尾部停顿不会被录到（画面没变化），补一帧把时间轴填满
  if (endedAt && written.length) {
    const lastTs = frames[frames.length - 1].ts;
    written[written.length - 1].dur = Math.max(written[written.length - 1].dur, endedAt - lastTs);
  }
  const listPath = path.join(outDir, 'frames.txt');
  await fs.writeFile(listPath, written.map((w) => `file '${w.file}'\nduration ${w.dur.toFixed(4)}`).join('\n') + `\nfile '${written[written.length - 1].file}'\n`);
  const total = written.reduce((s, w) => s + w.dur, 0);
  const first = frames[0]?.ts ?? 0;
  return {
    frames: written.length,
    duration: total,
    framesDir: outDir,
    listPath,
    marks: marks.map((m) => ({ i: m.i, at: Math.max(0, m.at - first) })),
  };
}

async function boxOf(page, selector) {
  return page.eval(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return null;
    el.scrollIntoView({block:'center'});
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2) };
  })()`);
}
