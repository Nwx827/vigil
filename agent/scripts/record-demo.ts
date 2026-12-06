// Records a ~2 min demo video of the REAL agent: live terminal (real `npm run` processes streamed into a page),
// the ENS-only dashboard, and HashScan. Human-paced typing incl. a typo, captions, visible cursor. Output: demo/vigil-demo.mp4
// Usage: npm run record
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { chromium, type Page } from "playwright-core";
import ffmpeg from "ffmpeg-static";
import { AGENT_DIR, REPO_DIR, cfg } from "../src/config.js";

const PORT = 5180;
const WEB = path.join(REPO_DIR, "web");
const OUT = path.join(REPO_DIR, "demo");
const ENS = cfg.ensName;
const ALLOWED = [/^npm run once$/, /^npm run once -- --force-large$/, /^npm run approve [0-9a-f]{6}$/, /^npm run pending$/];

const TERM_HTML = `<!doctype html><html><head><meta charset="utf-8"><title>Windows PowerShell</title><style>
body{margin:0;background:#0c0c0c;font:15px/1.45 Consolas,ui-monospace,monospace;color:#cccccc}
.bar{background:#1f1f1f;color:#ddd;padding:8px 14px;font:13px Segoe UI,system-ui;border-bottom:1px solid #333}
#t{padding:14px 18px;height:calc(100vh - 60px);overflow:auto;white-space:pre-wrap;word-break:break-word}
.p{color:#cccccc}.c{color:#f9f1a5}.ok{color:#16c60c}.warn{color:#f9f1a5}.err{color:#e74856}.dim{color:#767676}.hl{color:#61d6d6}
.cur{display:inline-block;width:9px;background:#ccc;animation:b 1s steps(1) infinite}@keyframes b{50%{opacity:0}}
</style></head><body><div class="bar">Windows PowerShell — vigil\\agent</div><div id="t"></div><script>
const t=document.getElementById('t');let buf='',busy=false;const P='PS C:\\\\vigil\\\\agent> ';
function line(txt,cls){const d=document.createElement('div');d.className=cls||'';d.textContent=txt;t.appendChild(d);t.scrollTop=t.scrollHeight;return d}
let cur;function prompt(){cur=line('', 'p');render()}
function render(){cur.innerHTML='';const a=document.createElement('span');a.textContent=P;const b=document.createElement('span');b.className='c';b.textContent=buf;const c=document.createElement('span');c.className='cur';c.innerHTML='&nbsp;';cur.append(a,b,c);t.scrollTop=t.scrollHeight}
function cls(s){if(/EXECUTED|SUCCESS|APPROVED|verified/.test(s))return'ok';if(/HELD|HOLD_FOR|awaiting/.test(s))return'warn';if(/FAIL|REJECT|error|not recognized/i.test(s))return'err';if(/^>|^\\s*$/.test(s))return'dim';if(/brain|guard:|audit|https:/.test(s))return'hl';return''}
document.addEventListener('keydown',e=>{if(busy)return;if(e.key==='Enter'){const cmd=buf.trim();cur.innerHTML='';cur.textContent=P+buf;buf='';if(!cmd){prompt();return}run(cmd);e.preventDefault()}else if(e.key==='Backspace'){buf=buf.slice(0,-1);render()}else if(e.key.length===1){buf+=e.key;render()}});
function run(cmd){busy=true;window.__lastOut='';const es=new EventSource('/run?cmd='+encodeURIComponent(cmd));
es.onmessage=ev=>{const s=JSON.parse(ev.data);window.__lastOut+=s+'\\n';line(s,cls(s))};
es.addEventListener('done',()=>{es.close();busy=false;line('');prompt();window.__done=(window.__done||0)+1});}
prompt();</script></body></html>`;

function server() {
  return http.createServer((req, res) => {
    const u = new URL(req.url!, `http://localhost:${PORT}`);
    if (u.pathname === "/term") return res.writeHead(200, { "content-type": "text/html" }).end(TERM_HTML);
    if (u.pathname === "/run") {
      const cmd = (u.searchParams.get("cmd") ?? "").trim();
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
      const send = (s: string) => res.write(`data: ${JSON.stringify(s)}\n\n`);
      if (!ALLOWED.some((r) => r.test(cmd))) {
        send(`${cmd.split(" ")[0]} : The term '${cmd}' is not recognized as a command.`);
        return res.end("event: done\ndata: 1\n\n");
      }
      const p = spawn(cmd, { cwd: AGENT_DIR, shell: true, env: { ...process.env, FORCE_COLOR: "0", NO_COLOR: "1" } });
      let rest = "";
      const onData = (d: Buffer) => {
        rest += d.toString();
        const parts = rest.split(/\r?\n/);
        rest = parts.pop()!;
        parts.forEach(send);
      };
      p.stdout.on("data", onData);
      p.stderr.on("data", onData);
      p.on("close", () => {
        if (rest) send(rest);
        res.end("event: done\ndata: 1\n\n");
      });
      return;
    }
    let f = path.join(WEB, u.pathname === "/" ? "index.html" : u.pathname);
    if (!f.startsWith(WEB) || !fs.existsSync(f)) return res.writeHead(404).end();
    res.writeHead(200, { "content-type": f.endsWith(".html") ? "text/html" : "application/json" }).end(fs.readFileSync(f));
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
let mx = 640, my = 360;

async function cursor(page: Page) {
  await page.evaluate(() => {
    if (document.getElementById("__cur")) return;
    const c = document.createElement("div");
    c.id = "__cur";
    Object.assign(c.style, { position: "fixed", left: "640px", top: "360px", width: "16px", height: "16px", borderRadius: "50%", background: "rgba(255,255,255,.92)", border: "2px solid #111", zIndex: "2147483647", pointerEvents: "none", transform: "translate(-50%,-50%)", boxShadow: "0 0 0 3px rgba(124,156,255,.35)" });
    document.body.appendChild(c);
    document.addEventListener("mousemove", (e) => { c.style.left = e.clientX + "px"; c.style.top = e.clientY + "px"; }, true);
    document.addEventListener("mousedown", () => (c.style.background = "rgba(124,156,255,.95)"), true);
    document.addEventListener("mouseup", () => (c.style.background = "rgba(255,255,255,.92)"), true);
  });
  await page.mouse.move(mx + 1, my + 1);
}

async function moveTo(page: Page, x: number, y: number) {
  await page.mouse.move(x, y, { steps: Math.round(rnd(18, 32)) });
  mx = x; my = y;
  await sleep(rnd(150, 350));
}

async function clickOn(page: Page, selector: string) {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error(`no element ${selector}`);
  await moveTo(page, box.x + box.width * rnd(0.35, 0.65), box.y + box.height * rnd(0.35, 0.65));
  await page.mouse.down(); await sleep(rnd(60, 120)); await page.mouse.up();
  await sleep(rnd(250, 500));
}

async function typeHuman(page: Page, text: string) {
  for (const ch of text) {
    await page.keyboard.type(ch);
    await sleep(ch === " " ? rnd(120, 220) : rnd(55, 150));
  }
}

async function caption(page: Page, text: string, ms = 3500) {
  await page.evaluate((t) => {
    let c = document.getElementById("__cap");
    if (!c) {
      c = document.createElement("div");
      c.id = "__cap";
      Object.assign(c.style, { position: "fixed", left: "50%", bottom: "26px", transform: "translateX(-50%)", maxWidth: "86%", padding: "10px 18px", borderRadius: "12px", background: "rgba(15,18,28,.88)", color: "#fff", font: "600 17px Segoe UI,system-ui,sans-serif", zIndex: "2147483646", border: "1px solid rgba(124,156,255,.5)", textAlign: "center", transition: "opacity .3s" });
      document.body.appendChild(c);
    }
    c.textContent = t;
    c.style.opacity = "1";
  }, text);
  await sleep(ms);
}
const hideCaption = (page: Page) => page.evaluate(() => { const c = document.getElementById("__cap"); if (c) c.style.opacity = "0"; });

async function term(page: Page, typed: string[], waitDoneOf: number) {
  // typed: sequence of strings; "\b" = backspace
  for (const part of typed) {
    if (part === "\b") { await page.keyboard.press("Backspace"); await sleep(rnd(120, 220)); }
    else if (part === "\n") { await sleep(rnd(300, 600)); await page.keyboard.press("Enter"); }
    else await typeHuman(page, part);
  }
  await page.waitForFunction(() => ((window as any).__done || 0) >= 1, undefined, { timeout: 180_000 }); // page reloads per visit, so 1 command per visit
  await sleep(1200);
  return (await page.evaluate(() => (window as any).__lastOut as string)) || "";
}

async function dashboard(page: Page, first: boolean) {
  await page.goto(`http://localhost:${PORT}/`);
  await cursor(page);
  await sleep(1200);
  const input = "#name";
  await clickOn(page, input);
  if (first) {
    await typeHuman(page, "vigilagnet.eth"); // human typo
    await sleep(500);
    await page.keyboard.press("Enter");
    await page.waitForSelector(".err", { timeout: 60_000 });
    await caption(page, "Oops, typo. Nothing resolves, because the agent's identity lives only in ENS", 3800);
    await hideCaption(page);
    await page.keyboard.press("Control+A");
    await sleep(300);
  }
  await typeHuman(page, ENS);
  await sleep(400);
  await page.keyboard.press("Enter");
  await page.waitForSelector(".timeline", { timeout: 90_000 });
  await sleep(1500);
}

async function scrollSlow(page: Page, px: number, steps = 8) {
  for (let i = 0; i < steps; i++) { await page.mouse.wheel(0, px / steps); await sleep(rnd(180, 320)); }
}

async function main() {
  if (!ENS) throw new Error("ENS_NAME missing");
  fs.mkdirSync(OUT, { recursive: true });
  const srv = server().listen(PORT);
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, recordVideo: { dir: OUT, size: { width: 1280, height: 720 } }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  let done = 0;
  try {
    if (process.argv.includes("--test")) {
      await page.goto(`http://localhost:${PORT}/term`);
      await cursor(page);
      await caption(page, "pipeline test", 800);
      await term(page, ["npm run pendin", "\b", "ng", "\b", "\n"], ++done);
      return;
    }
    // 1. Discover the agent from ENS only
    await dashboard(page, true);
    await caption(page, "Resolved from ENS alone: Hedera account, HCS audit log, limits, ERC-8004 identity (verified both ways)", 4500);
    await moveTo(page, 330, 330); await sleep(800);
    await scrollSlow(page, 520);
    await caption(page, "Every decision the agent ever made is public on Hedera Consensus Service", 3500);
    await hideCaption(page);

    // 2. Run the agent live
    await page.goto(`http://localhost:${PORT}/term`);
    await cursor(page);
    await caption(page, "Run one tick: oracle price → AI decides → guardrails → SaucerSwap → HCS log", 2600);
    await hideCaption(page);
    let out = await term(page, ["npm run onc", "\b", "\b", "nce", "\n"], ++done);
    await caption(page, "The AI chose a small rebalance within the limit, so the guardrail let it execute on SaucerSwap", 4200);
    await hideCaption(page);

    // 3. Dashboard shows it
    await sleep(4000); // mirror node propagation
    await dashboard(page, false);
    await caption(page, "The new decision, its reasoning, and the swap tx appear instantly", 3800);
    await hideCaption(page);

    // 4. Large trade → held
    await page.goto(`http://localhost:${PORT}/term`);
    await cursor(page);
    await caption(page, "Now a trade twice the auto-execute limit…", 2200);
    await hideCaption(page);
    out = await term(page, ["npm run once -- --force-large", "\n"], ++done);
    const id = out.match(/npm run approve ([0-9a-f]{6})/)?.[1];
    if (!id) throw new Error("no held id in output:\n" + out);
    await caption(page, "Guardrail: HOLD_FOR_APPROVAL. It cannot move until a human approves", 3800);
    await hideCaption(page);

    await sleep(3500);
    await dashboard(page, false);
    await caption(page, "The dashboard flags it as awaiting human approval", 3500);
    await hideCaption(page);

    // 5. Human approves
    await page.goto(`http://localhost:${PORT}/term`);
    await cursor(page);
    out = await term(page, [`npm run approve ${id}`, "\n"], ++done);
    await caption(page, "Approved by the operator → executed → APPROVED entry written to HCS", 3800);
    await hideCaption(page);

    await sleep(3500);
    await dashboard(page, false);
    await scrollSlow(page, 300, 5);
    await caption(page, "Full trail: EXECUTED, HELD, APPROVED, all verifiable on-chain", 3500);
    await hideCaption(page);

    // 6. HashScan
    await page.goto(`https://hashscan.io/testnet/topic/${cfg.hcsTopicId}`);
    await sleep(3000);
    const reject = page.getByText("REJECT", { exact: true });
    if (await reject.count()) { await cursor(page); await clickOn(page, "text=REJECT"); }
    await cursor(page);
    await sleep(2500);
    await caption(page, `HCS topic ${cfg.hcsTopicId} on HashScan: the tamper-proof decision log`, 4500);
    await scrollSlow(page, 400, 6);
    await sleep(2000);
  } finally {
    await ctx.close();
    await browser.close();
    srv.close();
  }
  const webm = await page.video()!.path();
  const mp4 = path.join(OUT, process.argv.includes("--test") ? "test.mp4" : "vigil-demo.mp4");
  execFileSync(ffmpeg as unknown as string, ["-y", "-i", webm, "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-pix_fmt", "yuv420p", "-movflags", "+faststart", mp4], { stdio: "ignore" });
  fs.rmSync(webm, { force: true });
  console.log(`Video saved: ${mp4}`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
