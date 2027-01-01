// Records docs/live.gif from the real extension, in an editor window of its own.
// Run: npm run compile && node tools/video.js
// Needs macOS or Linux, VS Code, python3 and ffmpeg. VSCODE=<path> names another editor.
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const here = path.join(__dirname, '..');
const root = fs.mkdtempSync(path.join(fs.realpathSync('/tmp'), 'video-'));
const at = (...p) => path.join(root, ...p);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const mac = '/Applications/Visual Studio Code.app/Contents/MacOS';
const editor = process.env.VSCODE || (fs.existsSync(mac) ? path.join(mac, fs.readdirSync(mac)[0]) : '/usr/share/code/code');
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|ELECTRON_RUN|VSCODE)/.test(k)));
const PORT = 9530;
const SIZE = [860, 420];
const TITLE = 33; // the title bar

const CODE = `prices = {"tea": 3, "cake": 5, "bread": 4}

for name, price in prices.items():
    print(name, price * 2)

total = sum(prices.values())
print("Total:", total)

for day in range(1, 31):
    print("Day", day, day * total)
`;
const settings = {
  'window.commandCenter': false, 'workbench.startupEditor': 'none', 'workbench.welcomePage.experimentalOnboarding': false,
  'workbench.secondarySideBar.defaultVisibility': 'hidden', 'workbench.layoutControl.enabled': false, 'workbench.colorTheme': process.env.THEME || 'Dark Modern',
  'workbench.activityBar.location': 'hidden', 'workbench.sideBar.location': 'right', 'chat.disableAIFeatures': true, 'security.workspace.trust.enabled': false,
  'telemetry.telemetryLevel': 'off', 'update.mode': 'none', 'breadcrumbs.enabled': false, 'editor.minimap.enabled': false, 'git.enabled': false,
  'extensions.ignoreRecommendations': true, 'editor.fontSize': 15, 'editor.lineHeight': 1.7, 'files.autoSave': 'off', 'editor.renderLineHighlight': 'none',
  'editor.autoClosingBrackets': 'never', 'editor.occurrencesHighlight': 'off', 'editor.quickSuggestions': { other: 'off' }, 'editor.hover.delay': 200,
};

async function connect(url) {
  const ws = new WebSocket(url);
  await new Promise((r) => (ws.onopen = r));
  const calls = new Map();
  const heard = [];
  let n = 0;
  ws.onmessage = (e) => {
    const d = JSON.parse(e.data);
    if (d.id) calls.get(d.id)?.(d);
    else heard.forEach((f) => f(d));
  };
  const send = (method, params = {}) => new Promise((r) => (calls.set(++n, r), ws.send(JSON.stringify({ id: n, method, params }))));
  const run = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true })).result?.result?.value;
  return { send, run, heard };
}

(async () => {
  fs.mkdirSync(at('user/User'), { recursive: true });
  fs.mkdirSync(at('shop'));
  fs.writeFileSync(at('user/User/settings.json'), JSON.stringify(settings));
  fs.writeFileSync(at('shop/shop.py'), CODE);
  const app = spawn(editor, [`--user-data-dir=${at('user')}`, `--extensions-dir=${at('none')}`, `--extensionDevelopmentPath=${process.env.EXTENSION || here}`,
    `--remote-debugging-port=${PORT}`, '--new-window', at('shop'), at('shop/shop.py')], { env, stdio: 'ignore' });
  let failed = false;
  try {
    let found;
    for (const end = Date.now() + 30_000; !found && Date.now() < end; await wait(300)) {
      const pages = await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json(), () => []);
      found = pages.find((p) => p.type === 'page' && /workbench/.test(p.url));
    }
    const page = await connect(found.webSocketDebuggerUrl);
    const until = async (expression, ms = 15_000) => {
      for (const end = Date.now() + ms; Date.now() < end; await wait(150)) if (await page.run(expression)) return;
      throw new Error(`waited in vain for ${expression}`);
    };
    /* Chips are drawn after the code, as the `content` of a style rule. */
    const shown = `[...document.querySelectorAll(".view-line span")].map((e) => getComputedStyle(e, "::after").content).join("\\n").replace(/\\u00a0/g, " ")`;
    const shows = (text) => until(`(${shown}).includes(${JSON.stringify(text)})`);
    await until(`!!document.querySelector(".view-line")`);
    await wait(2000);
    await page.run(`resizeTo(${SIZE})`);
    let mouse = [560, 300];
    await page.run(`(() => {
      const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"), p = document.createElementNS(s.namespaceURI, "path");
      s.id = "pointer"; s.setAttribute("viewBox", "0 0 16 20");
      Object.assign(s.style, { position: "fixed", left: 0, top: 0, width: "17px", height: "21px", zIndex: 999999, pointerEvents: "none", overflow: "visible", transform: "translate(${mouse[0]}px,${mouse[1]}px)" });
      p.setAttribute("d", "M1 1v15l4-3.6 2.6 5.9 2.7-1.2-2.6-5.7h5.3z");
      p.setAttribute("fill", "#fff"); p.setAttribute("stroke", "#111"); p.setAttribute("stroke-width", "1.2");
      s.append(p); document.body.append(s);
    })()`);
    const go = async ([x, y]) => {
      const [fx, fy] = mouse;
      for (let i = 1; i <= 18; i++) {
        const t = (i / 18) ** 2 * (3 - (2 * i) / 18);
        const p = [fx + (x - fx) * t, fy + (y - fy) * t];
        await page.run(`document.getElementById("pointer").style.transform = "translate(${p[0]}px,${p[1]}px)"`);
        if (i % 3 === 0) await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p[0], y: p[1] });
        await wait(22);
      }
      mouse = [x, y];
      await wait(250);
    };
    const click = async () => {
      for (const type of ['mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type, x: mouse[0], y: mouse[1], button: 'left', clickCount: 1 });
      await wait(300);
    };
    const press = async (key, code) => {
      for (const type of ['keyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: code });
    };
    /* Where a piece of code ends on screen. */
    const endOf = (line, text) => page.run(`(() => {
      const l = [...document.querySelectorAll(".view-line")].sort((a, b) => a.getBoundingClientRect().y - b.getBoundingClientRect().y)[${line - 1}];
      const walk = document.createTreeWalker(l, NodeFilter.SHOW_TEXT); let left = l.textContent.replace(/\\u00a0/g, " ").indexOf(${JSON.stringify(text)}) + ${text.length};
      for (let n; (n = walk.nextNode()); left -= n.length) if (left <= n.length) { const r = document.createRange(); r.setStart(n, left - 1); r.setEnd(n, left); const b = r.getBoundingClientRect(); return [b.right, b.y + b.height / 2]; }
    })()`);

    const film = [];
    page.heard.push(({ method, params }) => {
      if (method !== 'Page.screencastFrame') return;
      void page.send('Page.screencastFrameAck', { sessionId: params.sessionId });
      film.push([params.metadata.timestamp, params.data]);
    });
    // The side bar is not needed.
    await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'b', code: 'KeyB', windowsVirtualKeyCode: 66, modifiers: process.platform === 'darwin' ? 4 : 2 });
    await wait(900);
    film.push([Date.now() / 1000, (await page.send('Page.captureScreenshot', { format: 'png' })).result.data]);
    await page.send('Page.startScreencast', { format: 'png', maxWidth: SIZE[0] * 2, maxHeight: SIZE[1] * 2, everyNthFrame: 2 });
    await wait(1500);
    const play = await page.run(`(() => { const r = [...document.querySelectorAll(".editor-actions .action-label")].find((e) => /Inline Output/.test(e.ariaLabel || e.title))?.getBoundingClientRect(); return r && [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    if (!play) throw new Error('the play button is not there');
    await go(play), await wait(300), await click();
    await shows('Total: 12'), await wait(2200);
    await go(await endOf(1, '"cake": 5')), await click(), await wait(500);
    await press('Backspace', 8), await wait(250), await page.send('Input.insertText', { text: '9' });
    await shows('Total: 16'), await wait(2500);
    await go((await endOf(10, 'total)')).map((v, i) => v + (i ? 0 : 60)));
    await until(`[...document.querySelectorAll(".monaco-hover")].some((e) => e.offsetWidth && /30 outputs/.test(e.innerText))`), await wait(3200);
    await page.send('Page.stopScreencast');

    film.sort((a, b) => a[0] - b[0]);
    const end = Date.now() / 1000;
    const list = film.map(([t, data], i) => {
      fs.writeFileSync(at(`${i}.png`), Buffer.from(data, 'base64'));
      return `file '${at(`${i}.png`)}'\nduration ${Math.max(0.01, (film[i + 1]?.[0] ?? end) - t).toFixed(3)}\n`;
    });
    fs.writeFileSync(at('list.txt'), `ffconcat version 1.0\n${list.join('')}file '${at(`${film.length - 1}.png`)}'\n`);
    const look = `crop=iw:ih*${(SIZE[1] - TITLE) / SIZE[1]}:0:ih*${TITLE / SIZE[1]},fps=12,scale=1100:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle`;
    const out = process.env.OUT || path.join(here, 'docs/live.gif');
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', at('list.txt'), '-vf', look, out]);
    console.log(`${(end - film[0][0]).toFixed(0)} s, ${Math.round(fs.statSync(out).size / 1024)} KB`);
  } catch (e) {
    failed = true;
    console.error(e.message);
  } finally {
    app.kill();
    await wait(1500);
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  }
  process.exit(failed ? 1 : 0);
})();
