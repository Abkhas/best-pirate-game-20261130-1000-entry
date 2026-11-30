// SALTCHART — capture.mjs. Serves game/ over HTTP on 127.0.0.1, drives
// headless Chromium (stock playwright chromium from the local cache —
// swiftshader WebGL, no domain policy needed), takes the 4 staged
// screenshots (1280x800 JPEG, each <= 256 KiB) and runs the seeded
// captain's leg into record.json.
// Usage: node capture.mjs [--shots] [--record] [--seed N]
//   --shots   take the 4 staged screenshots into screenshots/
//   --record  run the seeded leg (captain AI vs the cutter) into record.json
import http from 'node:http';
import { readFile, writeFile, stat, mkdir } from 'node:fs/promises';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('/home/hatch/workspace/makefun-spot-the-difference-20261121/dev/node_modules/playwright-core');

const here = dirname(fileURLToPath(import.meta.url));
const gameDir = join(here, 'game');
const shotsDir = join(here, 'screenshots');

const args = new Set(process.argv.slice(2));
const seedArg = process.argv.find((a) => a.startsWith('--seed'));
const SEED = seedArg ? seedArg.split('=')[1] : '7';

// The four shots, in dossier order: the cover is the raking broadside
// (the graded moment), then the tack, the ledger, the run.
const SHOTS = [
  { name: '01-cover.jpg', shot: 'cover' },
  { name: '02-tack.jpg', shot: 'tack' },
  { name: '03-ledger.jpg', shot: 'ledger' },
  { name: '04-run.jpg', shot: 'run' },
];

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg',
};

function serve() {
  return new Promise((resolve) => {
    const srv = http.createServer(async (req, res) => {
      try {
        const url = decodeURIComponent(req.url.split('?')[0]);
        const p = join(gameDir, url === '/' ? 'index.html' : url);
        if (!p.startsWith(gameDir)) { res.writeHead(403); res.end(); return; }
        const data = await readFile(p);
        res.writeHead(200, { 'content-type': MIME[extname(p)] || 'application/octet-stream' });
        res.end(data);
      } catch { res.writeHead(404); res.end('not found'); }
    });
    srv.listen(0, '127.0.0.1', () => resolve({ srv, port: srv.address().port }));
  });
}

async function main() {
  await mkdir(shotsDir, { recursive: true });
  const { srv, port } = await serve();
  const base = `http://127.0.0.1:${port}`;
  const errors = [];
  let browser;
  let code = 0;
  try {
    browser = await chromium.launch({
      args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'],
    });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.on('pageerror', (e) => errors.push('pageerror: ' + String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

    async function shot(s) {
      await page.goto(`${base}/index.html?shot=${s.shot}&seed=${SEED}&mute=1`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction('window.__shotReady === true', null, { timeout: 120000 });
      // the first WebGL frame after the heavy synchronous staging needs
      // shader-compile time on swiftshader — give it 2 s, not 0.5
      await page.waitForTimeout(2000);
      let quality = 82;
      let size = 0;
      for (const q of [82, 74, 64, 55]) {
        await page.screenshot({ path: join(shotsDir, s.name), type: 'jpeg', quality: q });
        size = (await stat(join(shotsDir, s.name))).size;
        quality = q;
        if (size <= 262144) break;
      }
      console.log('wrote', s.name, size, 'bytes', 'quality', quality, size <= 262144 ? 'OK' : 'OVER 256KiB');
      if (errors.length) { console.log('errors during', s.shot + ':'); errors.splice(0).forEach((e) => console.log('  ', e)); }
      return size;
    }

    if (args.has('--shots')) {
      for (const s of SHOTS) await shot(s);
    }

    if (args.has('--record')) {
      await page.goto(`${base}/index.html?record=1&seed=${SEED}&mute=1`, { waitUntil: 'domcontentloaded' });
      console.log('record leg running (seed ' + SEED + ', captain AI vs HMS Vigilant) ...');
      await page.waitForFunction('window.__recordDone === true', null, { timeout: 300000 });
      const rec = await page.evaluate(() => window.__record);
      await writeFile(join(here, 'record.json'), JSON.stringify(rec, null, 2) + '\n');
      console.log('wrote record.json:', rec.result, 'in', rec.duration_s + 's,', rec.eventCount, 'events, gold', rec.hold.gold);
      if (errors.length) { console.log('errors during record:'); errors.splice(0).forEach((e) => console.log('  ', e)); }
    }
  } catch (err) {
    console.error('CAPTURE FAILED:', err.message);
    code = 1;
  } finally {
    if (browser) await browser.close().catch(() => {});
    srv.close();
  }
  process.exit(code);
}

main();
