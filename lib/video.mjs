// 合成：静态背景 + 录屏片段（延时出现）+ 多个定时叠加层 → 9:16 h264
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const FFMPEG = process.env.FFMPEG || '/Users/yangjun/Documents/orca/zq/.setup/py/imageio_ffmpeg/binaries/ffmpeg-macos-aarch64-v7.1';

export async function encodeFrames({ framesDir, listPath, out, fps = 30, scale = null }) {
  const vf = [`fps=${fps}`, 'format=yuv420p'];
  if (scale) vf.unshift(scale);
  const args = [
    '-y',
    '-f', 'concat', '-safe', '0', '-i', listPath,
    '-vf', vf.join(','),
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '20',
    '-r', String(fps), out,
  ];
  await run(FFMPEG, args, { maxBuffer: 1 << 26 });
  return out;
}

/**
 * @param {{bg:string,demo:string,demoStart:number,overlays:Array<{png:string,start:number,end:number}>,out:string,width:number,height:number,demoW:number,demoY:number,total:number}} o
 */
export async function compose(o) {
  const { bg, demo, demoStart, overlays, out, width = 1080, height = 1920, demoW = 1000, demoY = 545, total } = o;

  const inputs = ['-loop', '1', '-t', String(total), '-i', bg];
  inputs.push('-i', demo);
  for (const ov of overlays) inputs.push('-loop', '1', '-t', String(total), '-i', ov.png);
  inputs.push('-f', 'lavfi', '-t', String(total), '-i', 'anullsrc=r=44100:cl=stereo');

  const demoStartMs = (demoStart * 1000).toFixed(0);
  const f = [];
  f.push(`[0:v]scale=${width}:${height},setsar=1,fps=30[base]`);
  // 录屏时用 deviceScaleFactor=2 抓的，先降采样到目标宽度
  f.push(`[1:v]scale=${demoW}:-2:flags=lanczos,setsar=1,setpts=PTS+${demoStart}/TB,fade=t=in:st=${demoStart}:d=0.35[demo]`);
  f.push(`[base][demo]overlay=x=(W-w)/2:y=${demoY}:enable='between(t,${demoStart},${(demoStart + 9999).toFixed(0)})'[v0]`);

  let last = 'v0';
  overlays.forEach((ov, i) => {
    const idx = i + 2;
    f.push(`[${last}][${idx}:v]overlay=0:0:enable='between(t,${ov.start},${ov.end})'[v${i + 1}]`);
    last = `v${i + 1}`;
  });

  // 统一成标准色域，避免部分安卓机 yuvj420p 偏色
  f.push(`[${last}]format=yuv420p[vout]`);
  last = 'vout';
  const audioIdx = overlays.length + 2;
  f.push(`[${audioIdx}:a]anull[aout]`);

  const args = [
    '-y', ...inputs,
    '-filter_complex', f.join(';'),
    '-map', `[${last}]`, '-map', '[aout]',
    '-t', String(total),
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '19', '-pix_fmt', 'yuv420p',
    '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    '-c:a', 'aac', '-b:a', '128k', '-r', '30',
    '-movflags', '+faststart', out,
  ];
  await fs.mkdir(path.dirname(out), { recursive: true });
  await run(FFMPEG, args, { maxBuffer: 1 << 28 });
  return out;
}

export async function shrinkPNG(src, dst, width, height) {
  await run(FFMPEG, ['-y', '-i', src, '-vf', `scale=${width}:${height}:flags=lanczos`, '-frames:v', '1', dst], { maxBuffer: 1 << 26 });
  return dst;
}

export async function probe(file) {
  const out = await run(FFMPEG, ['-hide_banner', '-i', file, '-f', 'null', '-'], { maxBuffer: 1 << 24 })
    .then((r) => r.stderr).catch((e) => e.stderr || '');
  const dur = /Duration:\s*(\d+):(\d+):(\d+\.\d+)/.exec(out);
  const size = (await fs.stat(file)).size;
  return {
    duration: dur ? (+dur[1]) * 3600 + (+dur[2]) * 60 + parseFloat(dur[3]) : null,
    bytes: size,
  };
}
