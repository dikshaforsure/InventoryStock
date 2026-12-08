// The first page before sign-in (owner request, December 6, 2026): the logo at the centre, containers moving
// on a conveyor, and a short animated story of what InventoryStocks does, with the sign-in button. Pure HTML,
// CSS and inline SVG, so it needs no other request. Motion stops for people who ask their device for less motion.
const box = (x, y, w, h, fill, side, top) => `<g transform="translate(${x} ${y})"><rect width="${w}" height="${h}" rx="3" fill="${fill}"/>` +
  `<rect width="${w}" height="${Math.round(h * 0.22)}" rx="3" fill="${top}"/><rect x="${w / 2 - 3}" width="6" height="${h}" fill="${side}" opacity=".55"/></g>`;
const container = (x, y, w, h, fill, ridge) => `<g transform="translate(${x} ${y})"><rect width="${w}" height="${h}" rx="2" fill="${fill}"/>` +
  Array.from({ length: Math.floor(w / 9) - 1 }, (_, i) => `<rect x="${7 + i * 9}" y="5" width="3" height="${h - 10}" fill="${ridge}" opacity=".45"/>`).join('') + '</g>';

// One strip of freight; the belt shows two copies side by side and slides by one strip width, so it loops seamlessly.
const freight = [
  container(10, 18, 92, 46, '#B5502C', '#7E3518'), box(116, 34, 40, 30, '#D7B07A', '#A9834D', '#E8C996'),
  box(168, 22, 52, 42, '#C99B5E', '#9A6F38', '#DDB57C'), container(236, 24, 110, 40, '#2F6B5A', '#1C3A33'),
  box(360, 38, 30, 26, '#E9A23B', '#B57718', '#F3C06B'), box(400, 28, 44, 36, '#D7B07A', '#A9834D', '#E8C996'),
  container(458, 14, 98, 50, '#E9A23B', '#B57718'), box(570, 30, 38, 34, '#C99B5E', '#9A6F38', '#DDB57C'),
  container(622, 22, 104, 42, '#5E9C86', '#2F6B5A'), box(740, 36, 34, 28, '#D7B07A', '#A9834D', '#E8C996'),
].join('');

export function welcomePage(iconSvg, registration = false) {
  const logo = iconSvg.replace('<svg ', '<svg class="logo" role="img" aria-label="InventoryStocks" ');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#1C3A33">
<title>InventoryStocks · Stock counts that pick up where you left off</title>
<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,${encodeURIComponent(iconSvg)}">
<style>
*{box-sizing:border-box}html,body{margin:0;min-height:100%}
body{font-family:"Segoe UI",system-ui,-apple-system,Arial,sans-serif;color:#FFFDF9;background:#1C3A33;overflow-x:hidden;
  background-image:radial-gradient(ellipse at 50% 30%,#2B5247 0%,#1C3A33 55%,#142B26 100%);min-height:100vh;display:flex;flex-direction:column}
a{color:inherit}
.sky{position:fixed;inset:0;pointer-events:none;overflow:hidden}
.float{position:absolute;bottom:-60px;opacity:.16;animation:rise linear infinite}
.float svg{display:block}
@keyframes rise{from{transform:translateY(0) rotate(0)}to{transform:translateY(-115vh) rotate(25deg)}}
.hero{position:relative;z-index:2;flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:1.4rem 1.2rem .4rem}
.badge{position:relative;width:116px;height:116px;display:grid;place-items:center;margin-bottom:1rem;animation:bob 4.5s ease-in-out infinite}
.badge::before,.badge::after{content:"";position:absolute;inset:-14px;border-radius:38px;border:2px solid rgba(233,162,59,.55);animation:pulse 3s ease-out infinite}
.badge::after{animation-delay:1.5s}
.logo{width:116px;height:116px;border-radius:30px;box-shadow:0 18px 40px rgba(0,0,0,.35),0 0 0 3px rgba(255,253,249,.12)}
@keyframes bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-8px)}}
@keyframes pulse{0%{transform:scale(.92);opacity:.9}100%{transform:scale(1.25);opacity:0}}
h1{margin:0;font-size:clamp(2.1rem,6vw,3.3rem);font-style:italic;font-weight:800;letter-spacing:-.01em;animation:up .8s .1s both}
h1 span{color:#E9A23B}
.tag{margin:.55rem 0 0;font-size:clamp(1.02rem,2.6vw,1.3rem);color:#DCE6E1;max-width:36rem;animation:up .8s .25s both}
@keyframes up{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
.story{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:.8rem;width:min(100%,58rem);margin:1.5rem auto 0;animation:up .8s .4s both}
.step{position:relative;padding:1rem .9rem .95rem;border-radius:14px;background:rgba(255,253,249,.06);border:1px solid rgba(255,253,249,.12);
  text-align:left;animation:glow 12s ease-in-out infinite}
.step:nth-child(2){animation-delay:3s}.step:nth-child(3){animation-delay:6s}.step:nth-child(4){animation-delay:9s}
@keyframes glow{0%,22%{background:rgba(233,162,59,.17);border-color:rgba(233,162,59,.7);transform:translateY(-4px)}30%,100%{background:rgba(255,253,249,.06);border-color:rgba(255,253,249,.12);transform:none}}
.step i{display:grid;place-items:center;width:2.4rem;height:2.4rem;border-radius:50%;background:#E9A23B;color:#1C3A33;font-style:normal;margin-bottom:.55rem}
.step i svg{width:1.3rem;height:1.3rem}
.step b{display:block;font-size:1rem;margin-bottom:.2rem}
.step span{display:block;font-size:.86rem;line-height:1.4;color:#C9D6D0}
.devices{display:flex;align-items:center;justify-content:center;gap:0;margin:1.2rem auto 0;width:min(100%,26rem);animation:up .8s .55s both}
.devices svg{flex:none}
.wire{position:relative;flex:1;height:2px;margin:0 .6rem;background:repeating-linear-gradient(90deg,rgba(233,162,59,.7) 0 6px,transparent 6px 12px)}
.wire::after{content:"";position:absolute;top:-7px;left:0;width:16px;height:14px;border-radius:3px;background:#D7B07A;box-shadow:inset 0 3px 0 #E8C996;
  animation:ferry 3.2s ease-in-out infinite}
@keyframes ferry{0%{left:0}45%,55%{left:calc(100% - 16px)}100%{left:0}}
.devices small{display:block;font-size:.74rem;color:#A9BDB4;margin-top:.3rem}
.cta{display:flex;align-items:center;justify-content:space-between;gap:.75rem 2rem;width:min(100%,58rem);margin-top:1.4rem;animation:up .8s .7s both}
.signin-choice{display:flex;align-items:center;gap:.85rem;color:#DCE6E1;font-size:.94rem;font-weight:700}
.signin{display:inline-flex;align-items:center;gap:.7rem;padding:.9rem 1.6rem;border-radius:12px;background:#FFFDF9;color:#1C3A33;text-decoration:none;
  font-weight:700;font-size:1.05rem;box-shadow:0 10px 26px rgba(0,0,0,.3);transition:transform .15s,box-shadow .15s}
.signin:hover,.signin:focus-visible{transform:translateY(-2px);box-shadow:0 14px 30px rgba(0,0,0,.35);outline:none}
.signin:focus-visible,.register-link:focus-visible,.coordinator-help>summary:focus-visible{outline:3px solid #E9A23B;outline-offset:3px}
.signin svg{width:20px;height:20px}
.register-choice{display:flex;align-items:center;gap:.55rem;color:#DCE6E1;font-size:.94rem;font-weight:700}
.register-link{color:#E9A23B;text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:4px;font-weight:800}
.register-link:hover{color:#F3C06B}
.registration-closed{color:#A9BDB4;font-size:.84rem;font-weight:600}
.coordinator-help{position:relative;display:inline-flex;flex:none}
.coordinator-help>summary{display:grid;place-items:center;width:1.65rem;height:1.65rem;border:1px solid rgba(233,162,59,.75);border-radius:50%;
  background:rgba(255,253,249,.07);color:#E9A23B;cursor:pointer;font-family:Georgia,serif;font-size:1rem;font-style:italic;font-weight:800;line-height:1;list-style:none}
.coordinator-help>summary::-webkit-details-marker{display:none}
.coordinator-help>summary::marker{content:""}
.coordinator-guide{position:absolute;top:auto;bottom:calc(100% + .55rem);right:0;z-index:30;width:min(23rem,calc(100vw - 2.4rem));
  max-height:min(22rem,calc(100vh - 7rem));overflow-y:auto;overscroll-behavior:contain;padding:.9rem 1rem;
  border:1px solid #E3D9C9;border-top:3px solid #E9A23B;border-radius:12px;background:#FFFDF9;color:#51483E;
  box-shadow:0 12px 32px rgba(0,0,0,.28);text-align:left;font-size:.84rem;line-height:1.45}
.coordinator-guide h2{margin:0;color:#1C3A33;font-size:1rem}
.coordinator-guide ol{margin:.55rem 0 0;padding-left:1.2rem}
.coordinator-guide li{margin:.38rem 0}
.coordinator-guide strong{color:#1C3A33}
.belt{position:relative;z-index:1;height:104px;margin-top:.6rem;overflow:hidden}
.track{position:absolute;bottom:26px;left:0;display:flex;width:max-content;animation:slide 26s linear infinite}
.track svg{display:block}
@keyframes slide{from{transform:translateX(0)}to{transform:translateX(-784px)}}
.rail{position:absolute;bottom:12px;left:0;right:0;height:14px;background:#0F221E;border-top:3px solid #2F6B5A}
.rail::before{content:"";position:absolute;inset:3px 0 0;background:repeating-linear-gradient(90deg,#2F6B5A 0 10px,transparent 10px 28px);animation:roll 1s linear infinite;opacity:.6}
@keyframes roll{from{background-position:0 0}to{background-position:-28px 0}}
footer{position:relative;z-index:1;text-align:center;font-size:.78rem;color:#86A096;padding:.2rem 1rem 1rem;background:#0F221E}
@media (max-width:760px){.story{grid-template-columns:repeat(2,minmax(0,1fr))}.badge,.logo{width:104px;height:104px}.belt{height:100px}}
@media (max-width:600px){.cta{order:1;justify-content:center;flex-wrap:wrap;gap:.8rem 1.2rem;margin-top:1.2rem}.signin-choice{gap:.55rem;font-size:.86rem}.signin{padding:.78rem 1rem;font-size:.94rem}.register-choice{gap:.4rem;font-size:.88rem}.story{order:2;grid-template-columns:1fr;gap:.5rem;margin-top:1.5rem}.devices{order:3}.step{display:grid;grid-template-columns:2.2rem 1fr;column-gap:.75rem;align-items:center;padding:.7rem .85rem}.step i{grid-row:span 2;margin:0;width:2.2rem;height:2.2rem}.step b{margin:0}}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}.float{display:none}}
</style></head><body>
<div class="sky" aria-hidden="true">
  <div class="float" style="left:6%;animation-duration:24s;animation-delay:-4s"><svg width="46" height="40">${box(0, 0, 46, 40, '#D7B07A', '#A9834D', '#E8C996')}</svg></div>
  <div class="float" style="left:22%;animation-duration:30s;animation-delay:-16s"><svg width="70" height="34">${container(0, 0, 70, 34, '#B5502C', '#7E3518')}</svg></div>
  <div class="float" style="left:71%;animation-duration:27s;animation-delay:-9s"><svg width="38" height="34">${box(0, 0, 38, 34, '#E9A23B', '#B57718', '#F3C06B')}</svg></div>
  <div class="float" style="left:86%;animation-duration:33s;animation-delay:-22s"><svg width="80" height="38">${container(0, 0, 80, 38, '#5E9C86', '#2F6B5A')}</svg></div>
  <div class="float" style="left:48%;animation-duration:36s;animation-delay:-28s"><svg width="34" height="30">${box(0, 0, 34, 30, '#C99B5E', '#9A6F38', '#DDB57C')}</svg></div>
</div>
<main class="hero">
  <div class="badge">${logo}</div>
  <h1>Inventory<span>Stocks</span></h1>
  <p class="tag">Stock counts that pick up exactly where you left off: on any device, through any dropped connection.</p>
  <section class="story" aria-label="How it works">
    <div class="step"><i><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M4 12h10M4 17h7"/><path d="m15 17 2 2 4-4"/></svg></i>
      <b>Count</b><span>Type what is on the shelf. It saves as you type, even offline.</span></div>
    <div class="step"><i><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12a8 8 0 0 1 13.7-5.6L20 9"/><path d="M20 4v5h-5"/><path d="M20 12a8 8 0 0 1-13.7 5.6L4 15"/><path d="M4 20v-5h5"/></svg></i>
      <b>Sync</b><span>Your unfinished work follows you to your laptop, phone or tablet.</span></div>
    <div class="step"><i><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4v16M17 4v16"/><path d="M3 9h8M13 15h8"/></svg></i>
      <b>Settle</b><span>When two counts disagree, both are kept and a resolver decides.</span></div>
    <div class="step"><i><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h9l4 4v14H6z"/><path d="m9 14 2 2 4-4"/></svg></i>
      <b>Approve</b><span>A Reviewer approves the count and the final report is ready.</span></div>
  </section>
  <div class="devices" aria-hidden="true">
    <div><svg width="64" height="44" viewBox="0 0 64 44"><rect x="8" y="2" width="48" height="32" rx="3" fill="#FFFDF9" opacity=".9"/><rect x="12" y="6" width="40" height="24" rx="1" fill="#2F6B5A"/><rect x="18" y="12" width="14" height="3" rx="1" fill="#E9A23B"/><rect x="18" y="18" width="24" height="3" rx="1" fill="#D5DDD7"/><path d="M2 36h60l-4 6H6z" fill="#FFFDF9" opacity=".75"/></svg><small>Laptop</small></div>
    <div class="wire"></div>
    <div><svg width="34" height="44" viewBox="0 0 34 44"><rect x="5" y="1" width="24" height="42" rx="5" fill="#FFFDF9" opacity=".9"/><rect x="8" y="6" width="18" height="30" rx="1" fill="#2F6B5A"/><rect x="11" y="12" width="9" height="3" rx="1" fill="#E9A23B"/><rect x="11" y="18" width="12" height="3" rx="1" fill="#D5DDD7"/></svg><small>Phone</small></div>
  </div>
  <section class="cta" aria-label="Sign in or register as a Coordinator">
    <div class="signin-choice">
      <span>Already invited?</span>
      <a class="signin" href="/login"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24z"/><path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8z"/><path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9z"/></svg>Sign in with Google</a>
    </div>
    <div class="register-choice">
      <span>New Coordinator?</span>
      ${registration ? '<a class="register-link" href="/register">Register here</a>'
        : '<span class="registration-closed" role="status">Registration closed</span>'}
      <details class="coordinator-help">
        <summary aria-label="Coordinator setup guide" title="Coordinator setup guide">i</summary>
        <div class="coordinator-guide" role="region" aria-label="Getting started as a Coordinator">
          <h2>Getting started as a Coordinator</h2>
          <ol>
            <li><strong>Create your inventory.</strong> Choose an inventory name and start with an empty or sample catalog.</li>
            <li><strong>Sign in with Google.</strong> Complete registration using the Google account you want to use as the Coordinator.</li>
            <li><strong>Set up your team.</strong> Add the items you count, then invite team members and choose their roles.</li>
            <li><strong>Start a stocktake.</strong> Create a count and assign counters and a Reviewer.</li>
            <li><strong>Finish and approve.</strong> Track submitted counts, have differences resolved, then let the Reviewer approve the final report.</li>
          </ol>
        </div>
      </details>
    </div>
  </section>
</main>
<div class="belt" aria-hidden="true"><div class="track"><svg width="784" height="70" viewBox="0 0 784 70">${freight}</svg><svg width="784" height="70" viewBox="0 0 784 70">${freight}</svg><svg width="784" height="70" viewBox="0 0 784 70">${freight}</svg><svg width="784" height="70" viewBox="0 0 784 70">${freight}</svg></div><div class="rail"></div></div>
<footer>InventoryStocks · Counting, syncing and settling stock, together.</footer>
</body></html>`;
}
