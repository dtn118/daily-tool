// 生成源码分发站点：把每个工具拷成可在线试用 + 可下载的单文件页面
// node bin/site.mjs  → 输出到 site/
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = path.join(ROOT, 'docs');   // 放 docs/ 是为了 GitHub Pages 能直接选 /docs
const TOOLS = path.join(ROOT, 'tools');

const ids = (await fs.readdir(TOOLS)).filter((d) => !d.startsWith('.')).sort().reverse();
const items = [];
for (const id of ids) {
  try {
    const meta = JSON.parse(await fs.readFile(path.join(TOOLS, id, 'meta.json'), 'utf8'));
    const src = await fs.readFile(path.join(TOOLS, id, 'index.html'), 'utf8');
    await fs.mkdir(path.join(SITE, 't', id), { recursive: true });
    await fs.writeFile(path.join(SITE, 't', id, 'index.html'), src);
    items.push({
      id, day: meta.day, name: meta.name, oneLiner: meta.oneLiner,
      accent: meta.accent || '#35e0a1', bytes: Buffer.byteLength(src),
      date: meta.id.slice(0, 10),
    });
  } catch (e) {
    console.warn('跳过', id, e.message);
  }
}

const card = (t) => `
<div class="item">
  <div class="n">DAY ${String(t.day).padStart(2, '0')}</div>
  <div class="body">
    <h3><a href="./t/${t.id}/index.html" target="_blank">${t.name}</a></h3>
    <p>${t.oneLiner}</p>
  </div>
  <div class="meta">
    <span class="kb">${(t.bytes / 1024).toFixed(0)} KB · 单文件</span>
  </div>
  <div class="acts">
    <a class="go" href="./t/${t.id}/index.html" target="_blank">在线试用 →</a>
    <a class="dl" href="./t/${t.id}/index.html" download="${t.id}.html">下载源码</a>
  </div>
</div>`;

const html = `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>每日一器 · 每天一个能直接用的小工具</title>
<meta name="description" content="每天做一个单文件小工具，在线就能用，源码免费下载。">
<style>
  *{margin:0;padding:0;box-sizing:border-box}
  body{background:#08090c;color:#e9eef6;font:16px/1.65 "PingFang SC","Hiragino Sans GB",system-ui,sans-serif;
    -webkit-font-smoothing:antialiased;
    background-image:radial-gradient(900px 500px at 10% -5%,#0f2b23 0%,transparent 60%),
                     radial-gradient(700px 400px at 95% 100%,#12203a 0%,transparent 55%)}
  .wrap{max-width:920px;margin:0 auto;padding:72px 24px 110px}
  header{margin-bottom:56px}
  .eyebrow{display:inline-flex;align-items:center;gap:8px;font-size:13px;color:#35e0a1;
    border:1px solid #35e0a133;background:#35e0a10f;padding:6px 14px;border-radius:999px;letter-spacing:1px}
  .eyebrow i{width:7px;height:7px;border-radius:99px;background:#35e0a1;box-shadow:0 0 10px #35e0a1}
  h1{font-size:52px;line-height:1.12;letter-spacing:-1.5px;font-weight:800;margin:22px 0 16px}
  h1 em{font-style:normal;color:#35e0a1}
  .lead{color:#93a0b2;font-size:17px;max-width:620px}
  .lead b{color:#e9eef6;font-weight:600}
  .list{display:flex;flex-direction:column;gap:14px;margin-top:8px}
  .item{display:grid;grid-template-columns:76px 1fr auto auto;gap:18px;align-items:center;
    background:#101318;border:1px solid #1e242d;border-radius:16px;padding:20px 22px 20px 18px;
    transition:.18s}
  .item:hover{border-color:#35e0a166;background:#12161d;transform:translateY(-1px)}
  .n{font:600 12px/1 ui-monospace,Menlo,monospace;color:#5d6675;letter-spacing:1px}
  h3{font-size:20px;font-weight:650;letter-spacing:-.2px}
  .body p{color:#8b96a6;font-size:14px;margin-top:3px}
  h3 a{color:inherit;text-decoration:none}
  h3 a:hover{color:#35e0a1}
  .meta{font-size:12.5px;color:#6b7583;text-align:right;white-space:nowrap}
  .acts{display:flex;flex-direction:column;gap:7px;align-items:flex-end;min-width:92px}
  .acts .go{color:#35e0a1;font-weight:600;font-size:13.5px;text-decoration:none;white-space:nowrap}
  .acts .dl{color:#7d8798;font-size:12px;text-decoration:none;border-bottom:1px dotted #3a434f;white-space:nowrap}
  .acts .dl:hover{color:#e9eef6}
  .empty{color:#6b7583;padding:40px 0;text-align:center;border:1px dashed #1e242d;border-radius:16px}
  footer{margin-top:64px;padding-top:28px;border-top:1px solid #171c24;color:#5d6675;font-size:13px;
    display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px}
  @media(max-width:640px){
    h1{font-size:36px}.wrap{padding:48px 18px 80px}
    .item{grid-template-columns:1fr auto;gap:8px 14px}
    .n{grid-column:1/-1}
    .meta{text-align:left}
    .acts{align-items:flex-start;min-width:0}
  }
</style></head>
<body><div class="wrap">
<header>
  <span class="eyebrow"><i></i>每天一款 · 全部单文件</span>
  <h1>每天一个<em>能直接用</em>的小工具</h1>
  <p class="lead">不注册、不登录、不上传服务器。<b>每个工具都是一个 HTML 文件</b>，浏览器打开就能用，源码可以随便拿去改。</p>
</header>
<div class="list">
${items.length ? items.map(card).join('\n') : '<div class="empty">还没有工具，跑 node bin/site.mjs 生成</div>'}
</div>
<footer>
  <span>共 ${items.length} 个工具 · 每天更新</span>
  <span>源码全部开源 · <a href="https://github.com/yangjun9725/daily-tool" target="_blank" style="color:#35e0a1;text-decoration:none">GitHub 仓库</a> · MIT</span>
</footer>
</div></body></html>`;

await fs.writeFile(path.join(SITE, 'index.html'), html);
console.log(`✅ 站点已生成: site/index.html（${items.length} 个工具）`);
for (const i of items) console.log('  ·', i.id, i.name);
