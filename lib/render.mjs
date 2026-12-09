// 把 HTML 渲染成透明 PNG（用作视频叠加层）—— 用 Chrome 排版，中文字体/阴影/圆角全部真实
import { newPage, setViewport } from './cdp.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';

const FONT_STACK = `"PingFang SC","Hiragino Sans GB","Heiti SC","Apple Color Emoji",system-ui,sans-serif`;

export const BRAND = {
  bg: '#0a0c0f',
  accent: '#35e0a1',
  text: '#eef2f8',
  dim: '#8b95a5',
  font: FONT_STACK,
};

/**
 * @param {string} html  完整 HTML 或仅 body 内容
 * @param {{width:number,height:number,out:string,transparent?:boolean,dsf?:number}} opts
 */
export async function renderPNG(html, { width, height, out, transparent = false, dsf = 2 }) {
  const page = await newPage('about:blank');
  try {
    await setViewport(page, { width, height, dsf });
    if (transparent) {
      await page.send('Emulation.setDefaultBackgroundColorOverride', {
        color: { r: 0, g: 0, b: 0, a: 0 },
      });
    }
    const isFullDoc = /<html[\s>]/i.test(html);
    const doc = isFullDoc ? html : `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
      *{margin:0;padding:0;box-sizing:border-box}
      html,body{width:${width}px;height:${height}px;overflow:hidden;background:transparent}
      body{font-family:${FONT_STACK};color:${BRAND.text};-webkit-font-smoothing:antialiased}
    </style></head><body>${html}</body></html>`;
    // 用 Page.setDocumentContent 会失去自定义字体；改用 data URL 导航
    const url = 'data:text/html;charset=utf-8,' + encodeURIComponent(doc);
    await page.goto(url, { waitMs: 500 });
    await page.waitFor('document.fonts.status === "loaded"', { timeout: 8000 }).catch(() => {});
    await new Promise((r) => setTimeout(r, 200));
    await fs.mkdir(path.dirname(out), { recursive: true });
    await page.shot(out);
    return out;
  } finally {
    await page.closeTarget();
  }
}

export async function renderMany(items) {
  const results = [];
  for (const it of items) results.push(await renderPNG(it.html, it));
  return results;
}
