import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildClient } from '../../scripts/build.mjs';
test('浏览器模块回归：入口、静态分块和延迟页面全部可寻址，首屏不引入播放器特效或编辑器', async () => {
  const {
    metafile: { outputs },
  } = await buildClient({ write: false });
  const index = await readFile(
    new URL('../../public/index.html', import.meta.url),
    'utf8',
  );
  assert.match(index, /<script type="module" src="\/app\.js"/);
  const entry = 'public/app.js',
    seen = new Set();
  function visit(path) {
    if (seen.has(path)) return;
    seen.add(path);
    for (const ref of outputs[path].imports)
      if (ref.kind === 'import-statement') visit(ref.path);
  }
  visit(entry);
  for (const [path, out] of Object.entries(outputs)) {
    if (path !== entry)
      assert.match(path, /^public\/chunks\/[\w-]+-[A-Z0-9]{8}\.js$/);
    for (const ref of out.imports) assert.ok(outputs[ref.path], ref.path);
  }
  for (const name of [
    'Stage',
    'MediaEditor',
    'Radio',
    'SmartLibrary',
    'Settings',
    'BackupPanel',
  ]) {
    const row = Object.entries(outputs).find(
      ([, v]) =>
        v.entryPoint?.startsWith('src/client/') &&
        v.entryPoint.endsWith('/' + name + '.jsx'),
    );
    assert.ok(row, name);
    assert.ok(!seen.has(row[0]), name);
  }
  const initial = [...seen].reduce((n, p) => n + outputs[p].bytes, 0);
  assert.ok(initial < 900000, '首屏脚本超过 900 KB：' + initial);
});
