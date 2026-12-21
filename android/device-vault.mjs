import { createInterface } from 'node:readline';
import { Socket } from 'node:net';

// createSession serializes reads and writes. The descriptor is inherited
// directly from the Android service, with no public listener or path.
export function androidVault(channel) {
  let active;
  const lines = createInterface({ input: channel });
  function fail() {
    active?.(null);
  }
  channel.on('error', fail);
  lines.on('close', fail);
  lines.on('line', (line) => {
    try {
      active?.(JSON.parse(line));
    } catch {
      fail();
    }
  });
  function request(op, value) {
    return new Promise((resolve, reject) => {
      const unavailable = () => reject(Error('设备加密存储不可用'));
      if (active || channel.destroyed) return unavailable();
      const timer = setTimeout(() => {
        channel.destroy();
        fail();
      }, 10000);
      active = (r) => {
        active = null;
        clearTimeout(timer);
        if (!r?.ok) return unavailable();
        resolve(r.value ?? null);
      };
      channel.write(JSON.stringify({ op, value }) + '\n');
    });
  }
  return {
    read: () => request('read'),
    write: (value) => request('write', value),
    clear: () => request('clear'),
  };
}

export function deviceVault() {
  const fd = Number(process.env.KING_VAULT_FD);
  delete process.env.KING_VAULT_FD;
  if (Number.isInteger(fd) && fd > 2) {
    try {
      return androidVault(new Socket({ fd, readable: true, writable: true }));
    } catch {}
  }
  const unavailable = async () => {
    throw Error('设备加密存储不可用');
  };
  return { read: unavailable, write: unavailable, clear: unavailable };
}
