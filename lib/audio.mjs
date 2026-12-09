// 音轨：合成背景音床 + 把解说按时间点铺到时间轴上 + 与视频合流
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';

const run = promisify(execFile);
const FFMPEG = '/Users/yangjun/Documents/orca/zq/.setup/py/imageio_ffmpeg/binaries/ffmpeg-macos-aarch64-v7.1';

/**
 * 合成一段克制的氛围音床：两个正弦做五度叠加 + 极慢音量起伏 + 低通 + 一点点底噪。
 * 不用现成曲目是为了零版权风险；音量压得很低，衬在解说下面。
 */
export async function makeBed(duration, out, { freq = 110, level = 0.17 } = {}) {
  const d = Math.max(4, duration + 1);
  // 三个正弦（根音 / 纯五度 / 八度）+ 一点粉噪，直接作为 lavfi 输入
  const sources = [
    `sine=frequency=${freq}:duration=${d}`,
    `sine=frequency=${freq * 1.5}:duration=${d}`,
    `sine=frequency=${freq * 2}:duration=${d}`,
    `anoisesrc=duration=${d}:color=pink:amplitude=0.015`,
  ];

  const graph = [
    '[0:a]volume=0.55[a0]',
    '[1:a]volume=0.28[a1]',
    '[2:a]volume=0.12[a2]',
    '[3:a]volume=0.5[a3]',
    '[a0][a1][a2][a3]amix=inputs=4:normalize=0[mix]',
    // 压掉高频，做出"垫子"的听感
    '[mix]lowpass=f=900,highpass=f=60,tremolo=f=0.12:d=0.35[pad]',
    `[pad]afade=t=in:st=0:d=1.2,afade=t=out:st=${(d - 1.6).toFixed(2)}:d=1.6,volume=${level}[bed]`,
  ].join(';');

  const args = ['-y'];
  for (const src of sources) args.push('-f', 'lavfi', '-i', src);
  args.push('-filter_complex', graph, '-map', '[bed]', '-t', String(d),
    '-ar', '44100', '-ac', '2', '-c:a', 'aac', out);
  await run(FFMPEG, args, { maxBuffer: 1 << 26 });
  return out;
}

/**
 * 把解说片段铺到时间轴上，再和音床混一起。
 * segments: [{file, at}] —— at 是相对成片开头的秒数
 */
export async function buildTrack({ segments, total, bedPath, out, bedLevel = 0.30, voiceGain = 1.0 }) {
  const inputs = ['-f', 'lavfi', '-t', String(total), '-i', 'anullsrc=r=44100:cl=stereo'];
  const filters = [];
  const mixIns = ['[0:a]'];

  segments.forEach((s, i) => {
    inputs.push('-i', s.file);
    const idx = i + 1;
    const delayMs = Math.max(0, Math.round(s.at * 1000));
    filters.push(`[${idx}:a]aresample=44100,volume=${voiceGain},adelay=${delayMs}|${delayMs}[v${i}]`);
    mixIns.push(`[v${i}]`);
  });

  if (bedPath) {
    inputs.push('-i', bedPath);
    const bedIdx = segments.length + 1;
    filters.push(`[${bedIdx}:a]volume=${bedLevel},atrim=0:${total},apad=whole_dur=${total}[bed]`);
    mixIns.push('[bed]');
  }

  filters.push(`${mixIns.join('')}amix=inputs=${mixIns.length}:normalize=0:dropout_transition=0[mixed]`);
  // 总输出做一次软限幅，避免叠加后削波
  filters.push(`[mixed]alimiter=limit=0.95,loudnorm=I=-16:TP=-1.5:LRA=11[aout]`);

  await run(FFMPEG, ['-y', ...inputs, '-filter_complex', filters.join(';'),
    '-map', '[aout]', '-t', String(total), '-ar', '44100', '-ac', '2', '-c:a', 'aac', '-b:a', '160k', out],
    { maxBuffer: 1 << 27 });
  return out;
}

export async function mux(video, audio, out) {
  await run(FFMPEG, ['-y', '-i', video, '-i', audio,
    '-map', '0:v:0', '-map', '1:a:0',
    '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k',
    '-shortest', '-movflags', '+faststart', out], { maxBuffer: 1 << 27 });
  return out;
}
