import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

// DPAPI CurrentUser. Only the fixed program is on the command line, input and output
// go through private pipes. Do not propagate child errors, stdout or stderr.
function protect(bytes, decrypt) {
  return new Promise((resolve, reject) => {
    const script = [
      "$ErrorActionPreference='Stop'",
      'Add-Type -AssemblyName System.Security',
      '$buf=[Convert]::FromBase64String([Console]::In.ReadToEnd())',
      '$result=[System.Security.Cryptography.ProtectedData]::' +
        (decrypt ? 'Unprotect' : 'Protect') +
        "($buf,[Text.Encoding]::UTF8.GetBytes('KingMusic.NetEase.v1'),[System.Security.Cryptography.DataProtectionScope]::CurrentUser)",
      '[Console]::Out.Write([Convert]::ToBase64String($result))',
    ].join(';');
    const fail = () => reject(Error('Windows 登录保护不可用'));
    const child = execFile(
      join(
        process.env.SystemRoot,
        'System32',
        'WindowsPowerShell',
        'v1.0',
        'powershell.exe',
      ),
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, timeout: 10000, maxBuffer: 256 * 1024 },
      (err, stdout) => {
        if (err || !/^[A-Za-z0-9+/]+={0,2}$/.test(stdout)) return fail();
        resolve(Buffer.from(stdout, 'base64'));
      },
    );
    child.stdin.on('error', fail);
    child.stdin.end(bytes.toString('base64'));
  });
}
export function windowsVault(data) {
  if (process.platform !== 'win32') return;
  const directory = join(data, 'private');
  const account = createHash('sha256')
    .update(homedir())
    .digest('hex')
    .slice(0, 20);
  const file = join(directory, 'netease-' + account + '.bin');
  return {
    async read() {
      let bytes;
      try {
        bytes = await readFile(file);
      } catch (e) {
        if (e.code === 'ENOENT') return null;
        throw e;
      }
      if (!bytes.length || bytes.length > 131072) throw Error('登录记录损坏');
      return (await protect(bytes, true)).toString('utf8');
    },
    async write(value) {
      const bytes = await protect(Buffer.from(value, 'utf8'), false);
      await mkdir(directory, { recursive: true });
      const tmp = file + '.' + randomUUID() + '.tmp';
      try {
        await writeFile(tmp, bytes, { flag: 'wx', mode: 0o600 });
        await rename(tmp, file);
      } finally {
        await unlink(tmp).catch(() => {});
      }
    },
    async clear() {
      try {
        await unlink(file);
      } catch (e) {
        if (e.code !== 'ENOENT') throw e;
      }
    },
  };
}
