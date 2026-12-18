import { testAudio } from '../tests/helpers/qa-audio.mjs';
// Optional Playwright regression. No live services, login, external requests or library writes.
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
const { chromium } = await import(
  process.env.KING_PLAYWRIGHT
    ? pathToFileURL(process.env.KING_PLAYWRIGHT).href
    : 'playwright-core'
);
const result = await build({
  stdin: {
    loader: 'jsx',
    resolveDir: import.meta.dirname,
    contents: `
 import React from 'react'
 import {createRoot} from 'react-dom/client'
 import {Queue} from '../src/client/player/Queue.jsx'
 import {SongActions} from '../src/client/library/SongMenu.jsx'
 import {checkAudio} from '../src/client/player/probe.mjs'
 import {TouchNavigation} from '../src/client/ui/TouchNavigation.jsx'
 const songs=Array.from({length:320},(_,i)=>({id:String(i),title:'Song '+i,artist:'Test',duration:120}))
 function Test(){
 const [current,start]=React.useState(songs[0])
 return <SongActions.Provider value={{now:{attrs:{'aria-current':'true'},state:'ready'}}}>
 <div className="shell"><main><div className="queueDock"><Queue p={{current,queueSongs:songs,queue:songs.map(t=>t.id),start}} Icon={()=>null} Cover={()=>null} clock={()=>''} collectionControls={()=>null}/></div></main>
 <footer/><TouchNavigation page="library" go={key=>document.title=key}/></div></SongActions.Provider>
 }
 createRoot(document.querySelector('#app')).render(<Test/>)
 window.check=mode=>checkAudio('/test-audio.mp3',AbortSignal.timeout(180000),mode)
`,
  },
  bundle: true,
  write: false,
  platform: 'browser',
  minify: true,
});
const browser = await chromium.launch({
  channel: process.env.KING_CHROME_CHANNEL || 'chrome',
  headless: true,
  args: ['--mute-audio'],
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const host = 'http://127.0.0.1:19877';
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== host) return route.abort();
    if (url.pathname === '/')
      return route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><meta charset="UTF-8"><div id="app"></div>',
      });
    if (url.pathname === '/test-audio.mp3')
      return route.fulfill({ body: testAudio(), contentType: 'audio/mpeg' });
    return route.abort();
  });
  await page.goto(host);
  for (const name of ['style', 'ui'])
    await page.addStyleTag({
      content: fs.readFileSync('public/' + name + '.css', 'utf8'),
    });
  await page.addScriptTag({ content: result.outputFiles[0].text });
  await page.locator('.qRow').first().waitFor();
  assert((await page.locator('.qRow').count()) < 50);
  await page.getByPlaceholder('搜索队列').fill('Song 299');
  await page.locator('.qSong').click({ timeout: 4000 });
  await page.getByText('定位当前').click();
  await page
    .locator('.qRow[aria-current=true]')
    .filter({ hasText: 'Song 299' })
    .waitFor({ timeout: 4000 });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: '设置', exact: true }).click();
  assert.equal(await page.title(), 'settings');
  const mode = process.argv.includes('--full') ? 'full' : 'start';
  const data = await page.evaluate((mode) => window.check(mode), mode);
  assert.equal(data.mode, mode);
  assert.deepEqual(errors, []);
  console.log('Browser OK', data);
} finally {
  await browser.close();
}
