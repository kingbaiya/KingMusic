import { memberService } from './member-service.mjs';
import { execFile, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const exec = promisify(execFile);
const base = fileURLToPath(new URL('../../../', import.meta.url));
const cli = path.join(
  base,
  'node_modules',
  '@music163',
  'ncm-cli',
  'dist',
  'index.js',
);
const home = path.join(base, 'data', 'netease');
const options = () => {
  mkdirSync(home, { recursive: true });
  // The official Windows CLI owns its credentials, device ID and token files.
  const env = {
    USERPROFILE: home,
    HOME: home,
    APPDATA: home,
    LOCALAPPDATA: home,
  };
  for (const key of [
    'SystemRoot',
    'WINDIR',
    'SystemDrive',
    'ComSpec',
    'PATH',
    'TEMP',
    'TMP',
    'PATHEXT',
    'USERNAME',
    'COMPUTERNAME',
    'OS',
    'PROCESSOR_ARCHITECTURE',
  ])
    if (process.env[key]) env[key] = process.env[key];
  const player = path.join(base, 'data', 'mpv');
  if (existsSync(path.join(player, 'mpv.exe')))
    env.PATH = player + path.delimiter + (env.PATH || '');
  return { cwd: home, env };
};

export function loginState(output) {
  try {
    const result = JSON.parse(output);
    if (result.success === true) return 'connected';
    if (
      result.success === false &&
      /未登录|未授权|已过期|失效/.test(result.message)
    )
      return 'signedOut';
  } catch {}
  return 'unknown';
}

async function status() {
  if (!existsSync(cli)) return 'unavailable';
  if (!existsSync(home)) return 'unconfigured';
  try {
    const { stdout } = await exec(process.execPath, [cli, 'login', '--check'], {
      ...options(),
      windowsHide: true,
      timeout: 16000,
      maxBuffer: 65536,
    });
    return loginState(stdout);
  } catch (e) {
    if (/API key 未设置/i.test(String(e.stdout) + String(e.stderr)))
      return 'unconfigured';
    return loginState(e.stdout);
  }
}

// Fixed, read-only CLI commands. Playlist identifiers come from CLI results.
export async function neteaseRead(op, id) {
  const commands = {
    created: ['playlist', 'created', '--limit', '500'],
    collected: ['playlist', 'collected', '--limit', '500'],
    daily: ['recommend', 'daily', '--limit', '30'],
    favorite: ['user', 'favorite'],
    tracks: ['playlist', 'tracks', '--playlistId', id, '--limit', '500'],
  };
  if (
    !Object.hasOwn(commands, op) ||
    (op === 'tracks' &&
      !(
        typeof id === 'string' &&
        /^[\w+/=]{1,256}$/.test(id) &&
        !id.startsWith('-')
      ))
  )
    throw Error();
  if (!existsSync(home) || !existsSync(cli)) throw Error();
  try {
    const { stdout } = await exec(process.execPath, [cli, ...commands[op]], {
      ...options(),
      windowsHide: true,
      timeout: 18500,
      maxBuffer: 12 * 1024 * 1024,
    });
    const result = JSON.parse(stdout);
    if (result.code !== 200 || !result.data) throw Error();
    if (['daily', 'tracks'].includes(op)) accountPlayer.index(result.data);
    return result.data;
  } catch {
    throw Object.assign(
      new Error(
        '无法读取网易云账号歌单，请在「设置 › 平台账号」检查登录和接口权限。',
      ),
      { status: 502 },
    );
  }
}
let wizardPID;
function active() {
  if (!wizardPID) return false;
  try {
    process.kill(wizardPID, 0);
    return true;
  } catch {
    wizardPID = undefined;
    return false;
  }
}
export async function netease(op) {
  if (active()) {
    // A live process cannot prove that the user can see the console.
    // A manual login can also finish while an older wizard is still open.
    if (op === 'status' && (await status()) === 'connected') return 'connected';
    if (op !== 'logout') return 'authorizing';
  }
  if (op === 'status') return status();
  if (op === 'logout') {
    await accountPlayer({ op: 'reset' });
    await exec(process.execPath, [cli, 'logout'], {
      ...options(),
      windowsHide: true,
      timeout: 16000,
      maxBuffer: 65536,
    });
    return status();
  }
  if (!['configure', 'login'].includes(op) || !existsSync(cli)) throw Error();
  await accountPlayer({ op: 'reset' });
  // Start a separate interactive console only on an explicit click. No shell input from requests.
  const ps = path.join(
    process.env.SystemRoot,
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe',
  );
  const script =
    "$p=Start-Process -FilePath (Join-Path $PWD.Path 'node.exe') -ArgumentList 'src/server/accounts/netease-account.mjs','" +
    (op === 'configure' ? 'setup' : 'signin') +
    "' -WorkingDirectory $PWD.Path -WindowStyle Normal -PassThru -ErrorAction Stop; Start-Sleep -Milliseconds 450; $p.Refresh(); if (!$p.HasExited) { $p.Id }";
  const { stdout } = await exec(
    ps,
    ['-NoProfile', '-NonInteractive', '-Command', script],
    { cwd: base, windowsHide: true, timeout: 10000 },
  );
  const launched = Number(stdout.trim());
  if (!Number.isSafeInteger(launched) || launched < 1) throw Error();
  wizardPID = launched;
  return 'authorizing';
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url &&
  ['setup', 'signin', 'manual'].includes(process.argv[2])
) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    console.error(
      '请双击项目目录下的 NetEase Login.cmd 在交互窗口内完成配置。',
    );
    process.exit(1);
  }
  process.title = 'KingMusic - NetEase Music';
  console.log(
    'KingMusic  ·  网易云音乐授权\n请仅在官方工具中填写凭据。完成后回到网页点击「检查登录」。\n',
  );
  const run = (op) =>
    spawnSync(process.execPath, [cli, op], { ...options(), stdio: 'inherit' })
      .status === 0;
  const mode = process.argv[2];
  const before = mode === 'manual' ? await status() : null;
  const configure =
    mode === 'setup' || (mode === 'manual' && before !== 'signedOut');
  if (before === 'connected') {
    console.log('网易云音乐已登录。');
  } else {
    const ok = (!configure || run('configure')) && run('login');
    console.log(
      ok
        ? '\n授权步骤结束，请回到网页检查登录状态。'
        : '\n授权未完成，请检查上方提示。',
    );
    process.exitCode = ok ? 0 : 1;
  }
  console.log('按回车关闭窗口。');
  process.stdin.once('data', () => process.exit(process.exitCode || 0));
}

export const accountPlayer = memberService({
  invoke: async (args) => {
    try {
      if (!existsSync(home) || !existsSync(cli)) throw Error();
      const { stdout } = await exec(process.execPath, [cli, ...args], {
        ...options(),
        windowsHide: true,
        timeout: 16000,
        maxBuffer: 4 * 1024 * 1024,
      });
      if (args[0] === 'play' && !stdout.trim()) return null;
      return JSON.parse(stdout);
    } catch {
      throw Object.assign(
        Error('网易云官方工具无法完成请求，请检查登录与播放器配置'),
        { status: 502 },
      );
    }
  },
});
