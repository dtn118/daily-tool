// 零依赖 CDP 客户端（Node 22+ 自带 WebSocket）
// 用法： const { openPage } = await import('./cdp.mjs')
//        const page = await openPage('https://creator.douyin.com')
//        await page.goto('...'); await page.eval('document.title'); await page.shot('a.png')

const HOST = process.env.CDP_HOST || '127.0.0.1';
const PORT = process.env.CDP_PORT || '9222';
const BASE = `http://${HOST}:${PORT}`;

async function json(path) {
  const r = await fetch(BASE + path);
  if (!r.ok) throw new Error(`${path} -> ${r.status}`);
  return r.json();
}

class Page {
  constructor(ws, targetId) {
    this.ws = ws;
    this.targetId = targetId;
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
      } else if (msg.method) {
        for (const fn of this.listeners.get(msg.method) || []) fn(msg.params);
        for (const fn of this.listeners.get('*') || []) fn(msg);
      }
    });
  }

  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP timeout: ${method}`));
        }
      }, 60000);
    });
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
    return this;
  }

  async goto(url, { waitMs = 1500 } = {}) {
    await this.send('Page.enable');
    await this.send('Page.navigate', { url });
    await new Promise((r) => setTimeout(r, waitMs));
    return this.url();
  }

  async url() {
    const { result } = await this.send('Runtime.evaluate', { expression: 'location.href', returnByValue: true });
    return result.value;
  }

  async eval(expression, { awaitPromise = true } = {}) {
    const { result, exceptionDetails } = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise,
      userGesture: true,
    });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
    return result.value;
  }

  async waitFor(expression, { timeout = 20000, interval = 400 } = {}) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      try {
        const v = await this.eval(`!!(${expression})`);
        if (v) return true;
      } catch { /* 页面在跳转时就当还没准备好 */ }
      await new Promise((r) => setTimeout(r, interval));
    }
    throw new Error(`waitFor 超时: ${expression}`);
  }

  async shot(path, { fullPage = false } = {}) {
    const params = { format: 'png' };
    if (fullPage) params.captureBeyondViewport = true;
    const { data } = await this.send('Page.captureScreenshot', params);
    const fs = await import('node:fs/promises');
    await fs.writeFile(path, Buffer.from(data, 'base64'));
    return path;
  }

  // 模拟真人输入：逐字符 + 小随机间隔
  async humanType(text, { minMs = 30, maxMs = 110 } = {}) {
    for (const ch of text) {
      await this.send('Input.insertText', { text: ch });
      await new Promise((r) => setTimeout(r, minMs + Math.random() * (maxMs - minMs)));
    }
  }

  async clickAt(x, y) {
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  }

  async click(selector) {
    const box = await this.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      el.scrollIntoView({block:'center'});
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width/2, y: r.y + r.height/2 };
    })()`);
    if (!box) throw new Error(`找不到元素: ${selector}`);
    await this.clickAt(box.x, box.y);
  }

  // 通过 CDP 直接给 <input type=file> 塞文件，绕开系统选择框
  async setFileInput(selector, files) {
    const { root } = await this.send('DOM.getDocument', { depth: -1, pierce: true });
    const { nodeId } = await this.send('DOM.querySelector', { nodeId: root.nodeId, selector });
    if (!nodeId) throw new Error(`找不到文件输入框: ${selector}`);
    await this.send('DOM.setFileInputFiles', { nodeId, files });
  }

  async close() {
    try { this.ws.close(); } catch {}
  }
}

export async function openPage(url) {
  const targets = await json('/json/list');
  let target = targets.find((t) => t.type === 'page');
  if (!target) {
    const r = await fetch(`${BASE}/json/new?about:blank`, { method: 'PUT' });
    target = await r.json();
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  const page = new Page(ws, target.id);
  await page.send('Page.enable');
  await page.send('Runtime.enable');
  if (url) await page.goto(url);
  return page;
}

// 选中 URL 包含某段字符串的标签页（发布时必须锁定抖音那一个，别抓错标签）
export async function openPageMatching(substr) {
  const targets = await json('/json/list');
  const pages = targets.filter((t) => t.type === 'page');
  const hit = pages.find((t) => t.url.includes(substr)) || pages[0];
  if (!hit) return openPage();
  const ws = new WebSocket(hit.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  const page = new Page(ws, hit.id);
  await page.send('Page.enable');
  await page.send('Runtime.enable');
  return page;
}

export async function browserVersion() {
  return json('/json/version');
}

// 新开一个独立标签页（渲染用，互不干扰）
export async function newPage(url = 'about:blank') {
  const r = await fetch(`${BASE}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' });
  if (!r.ok) throw new Error('无法新建标签页: ' + r.status);
  const target = await r.json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  const page = new Page(ws, target.id);
  page.closeTarget = async () => {
    try {
      await fetch(`${BASE}/json/close/${target.id}`);
    } catch {}
    page.close();
  };
  await page.send('Page.enable');
  await page.send('Runtime.enable');
  return page;
}

export async function setViewport(page, { width, height, dsf = 2, mobile = false }) {
  await page.send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: dsf, mobile,
    screenWidth: width, screenHeight: height,
  });
  return page;
}
