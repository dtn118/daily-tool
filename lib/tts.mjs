// 解说配音：edge-tts（微软神经网络音色），带缓存，按文本 hash 复用
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const run = promisify(execFile);
const ROOT = '/Users/yangjun/Documents/orca/zq';
const PY = path.join(ROOT, '.setup/py');
const CACHE = path.join(ROOT, '.state/tts');
const FFMPEG = path.join(ROOT, '.setup/py/imageio_ffmpeg/binaries/ffmpeg-macos-aarch64-v7.1');

export const VOICE = process.env.ZQ_VOICE || 'zh-CN-XiaoxiaoNeural';
export const RATE = process.env.ZQ_RATE || '+8%';

export async function synth(text, { voice = VOICE, rate = RATE } = {}) {
  await fs.mkdir(CACHE, { recursive: true });
  const key = crypto.createHash('sha1').update(`${voice}|${rate}|${text}`).digest('hex').slice(0, 16);
  const out = path.join(CACHE, `${key}.mp3`);
  try {
    await fs.access(out);
  } catch {
    await run('python3', ['-m', 'edge_tts', '--voice', voice, '--rate', rate,
      '--text', text, '--write-media', out], {
      env: { ...process.env, PYTHONPATH: PY },
      maxBuffer: 1 << 24,
    });
  }
  return out;
}

export async function audioDuration(file) {
  const out = await run(FFMPEG, ['-hide_banner', '-i', file, '-f', 'null', '-'], { maxBuffer: 1 << 22 })
    .then((r) => r.stderr).catch((e) => e.stderr || '');
  const m = /Duration:\s*(\d+):(\d+):(\d+\.\d+)/.exec(out);
  return m ? (+m[1]) * 3600 + (+m[2]) * 60 + parseFloat(m[3]) : 0;
}

// 一次性给一组文本配音，返回 [{file, dur}]
export async function synthAll(texts, opts = {}) {
  const results = [];
  for (const t of texts) {
    if (!t || !t.trim()) { results.push(null); continue; }
    const file = await synth(t, opts);
    results.push({ file, dur: await audioDuration(file) });
  }
  return results;
}
