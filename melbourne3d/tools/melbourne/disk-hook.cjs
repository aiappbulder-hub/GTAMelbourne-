// tools/melbourne/disk-hook.cjs: runs any browser test without a web server. Preload it:
//   NODE_OPTIONS="--require ./tools/melbourne/disk-hook.cjs" node tools/melbourne/test-x.cjs
// Every Playwright browser context then answers localhost:8765 from the repo root and localhost:8801 from melbourne3d/
// (the roots the tests' own comments ask to serve), through tools/melbourne/disk-route.cjs.
const path = require('node:path');
const diskRoute = require('./disk-route.cjs');
const pw = require('playwright');
const REPO = path.resolve(__dirname, '../../..'), GAME = path.resolve(__dirname, '../..');
const wrapBrowser = (b) => {
  const nc = b.newContext.bind(b), np = b.newPage.bind(b);
  b.newContext = async (...a) => { const c = await nc(...a); await diskRoute(c, 8765, REPO); await diskRoute(c, 8801, GAME, REPO); return c; };
  b.newPage = async (...a) => { const c = await b.newContext(...a); return c.newPage(); };
  return b;
};
for (const t of ['chromium', 'firefox', 'webkit']) {
  const bt = pw[t];
  if (!bt) continue;
  const launch = bt.launch.bind(bt);
  bt.launch = async (...a) => wrapBrowser(await launch(...a));
}
