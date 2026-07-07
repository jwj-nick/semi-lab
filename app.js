/* semi-lab — 무빌드 바닐라 hub 로더 (manifest 구동 · 해시 라우팅) */
'use strict';

const CONTENT = 'content/';
let MANIFEST = null;
let _currentId = null;
const MODULES = {}; // id -> module (섹션 평탄화)

const $ = (sel, el = document) => el.querySelector(sel);
const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstChild; };
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* ---------- 부트 ---------- */
async function boot() {
  try {
    MANIFEST = await fetchJSON(CONTENT + 'manifest.json');
  } catch (e) {
    $('#content').innerHTML = `<div class="planned-page">manifest 로드 실패<br><small>${esc(e.message)} — 로컬 서버로 열었는지 확인 (file:// 불가)</small></div>`;
    return;
  }
  document.title = `${MANIFEST.title} — ${MANIFEST.tagline || ''}`;
  MANIFEST.sections.forEach((s) => s.modules.forEach((m) => { m._section = s; MODULES[m.id] = m; }));
  buildSidebar();
  applyThemeLabel();
  window.addEventListener('hashchange', router);
  router();
}

async function fetchJSON(path) { const r = await fetch(path); if (!r.ok) throw new Error(`${r.status} ${path}`); return r.json(); }
async function fetchText(path) { const r = await fetch(path); if (!r.ok) throw new Error(`${r.status} ${path}`); return r.text(); }

/* CDN(marked/mermaid)이 defer라 아직 안 왔을 수 있음 — 준비될 때까지 대기(막힌 CDN은 timeout) */
function waitFor(test, ms = 6000) {
  return new Promise((res) => {
    if (test()) return res(true);
    const t0 = Date.now();
    const iv = setInterval(() => { if (test() || Date.now() - t0 > ms) { clearInterval(iv); res(test()); } }, 60);
  });
}
/* 스크립트를 동적으로 1회만 로드 (mermaid on-demand용) */
const _loaded = {};
function loadScript(src) {
  if (_loaded[src]) return _loaded[src];
  _loaded[src] = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.onload = () => res(true); s.onerror = () => rej(new Error('load fail: ' + src));
    document.head.appendChild(s);
  });
  return _loaded[src];
}
let _mermaidInit = false;
function initMermaid() {
  if (_mermaidInit || typeof mermaid === 'undefined') return;
  const theme = document.documentElement.getAttribute('data-theme') === 'light' ? 'neutral' : 'dark';
  try { mermaid.initialize({ startOnLoad: false, theme, themeVariables: { fontSize: '13px' } }); _mermaidInit = true; } catch (_) {}
}

/* ---------- 테마 (다크/라이트 토글) ---------- */
function applyThemeLabel() {
  const light = document.documentElement.getAttribute('data-theme') === 'light';
  const t = $('#themeToggle'); if (!t) return;
  const ic = t.querySelector('.ti-icon'), lb = t.querySelector('.ti-label');
  if (ic) ic.textContent = light ? '☀️' : '🌙';
  if (lb) lb.textContent = light ? '라이트' : '다크';
}
function toggleTheme() {
  const light = document.documentElement.getAttribute('data-theme') === 'light';
  if (light) document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', 'light');
  try { localStorage.setItem('semi-theme', light ? 'dark' : 'light'); } catch (_) {}
  applyThemeLabel();
  _mermaidInit = false;                 // 새 테마로 다이어그램 재초기화
  if (MODULES[_currentId] && MODULES[_currentId].type === 'chapter') router();
}

/* ---------- 사이드바 ---------- */
function buildSidebar() {
  const nav = $('#nav');
  nav.innerHTML = '';
  MANIFEST.sections.forEach((sec) => {
    const box = el(`<div class="nav-section"><span class="sec-label">${esc(sec.label)}</span>${sec.hint ? `<span class="sec-hint">${esc(sec.hint)}</span>` : ''}</div>`);
    sec.modules.forEach((m) => {
      const planned = m.status === 'planned';
      const item = el(`<a class="nav-item${planned ? ' planned' : ''}" href="#/${m.id}" data-id="${m.id}">
        ${m.level ? `<span class="lvl">${esc(m.level)}</span>` : ''}
        <span class="nav-lbl">${esc(m.label)}</span>
        ${planned ? '<span class="badge-soon">예정</span>' : ''}
      </a>`);
      box.appendChild(item);
    });
    nav.appendChild(box);
  });
}

function setActive(id) {
  _currentId = id;
  document.querySelectorAll('.nav-item').forEach((n) => n.classList.toggle('active', n.dataset.id === id));
  $('#sidebar').classList.remove('show');
  $('#main').scrollTop = 0; window.scrollTo(0, 0);
}

/* ---------- 라우터 ---------- */
async function router() {
  const id = (location.hash.replace(/^#\/?/, '') || MANIFEST.home || '').trim();
  const m = MODULES[id] || MODULES[MANIFEST.home];
  if (!m) { $('#content').innerHTML = '<div class="planned-page">모듈을 찾을 수 없음</div>'; return; }
  setActive(m.id);
  const box = $('#content');
  box.innerHTML = '<div class="loading">불러오는 중…</div>';
  try {
    if (m.status === 'planned') return renderPlanned(m, box);
    if (m.type === 'chapter') return await renderChapter(m, box);
    const data = await fetchJSON(CONTENT + m.src);
    if (m.render === 'bottleneck') return renderBottleneck(data, box);
    if (m.render === 'players') return renderPlayers(data, box);
    if (m.type === 'cards') return renderCards(data, box);
    if (m.type === 'timeline') return renderTimeline(data, box);
    box.innerHTML = `<pre>${esc(JSON.stringify(data, null, 2))}</pre>`;
  } catch (e) {
    console.error('[semi] render fail:', m.id, e);
    box.innerHTML = `<div class="planned-page">로드 실패: ${esc(m.src || m.id)}<br><small>${esc(e.message)}</small></div>`;
  }
}

function pageHead(title, sub, thesis) {
  return `<div class="page-head"><h1>${esc(title)}</h1>${sub ? `<p class="sub">${esc(sub)}</p>` : ''}${thesis ? `<div class="thesis">${esc(thesis)}</div>` : ''}</div>`;
}

/* ---------- 병목 지도 ---------- */
function renderBottleneck(d, box) {
  const walls = d.walls.map((w) => `
    <div class="wall${w.spine ? ' spine' : ''}" data-wall="${w.id}">
      <div class="wall-top">
        <h3>${esc(w.name)}</h3><span class="ko">${esc(w.ko || '')}</span>
        <span class="role ${w.role === 'wall' ? 'wall-role' : ''}">${w.role === 'wall' ? '병목 벽' : '기준'}</span>
      </div>
      <div class="one-liner">${esc(w.one_liner)}</div>
      <p class="why">${esc(w.why_wall)}</p>
      <div class="metrics">${(w.metrics || []).map((x) => `<span>${esc(x)}</span>`).join('')}</div>
      <ul class="tech-list">${(w.tech || []).map((t) => `<li><strong>${esc(t.name)}</strong><span class="tnote">${esc(t.note)}</span><span class="tplayers">${(t.players || []).join(' · ')}</span></li>`).join('')}</ul>
      ${w.cross ? `<div class="cross">${esc(w.cross)}</div>` : ''}
    </div>`).join('');
  box.innerHTML = pageHead(d.title, d.subtitle, d.thesis) +
    (d.focus_note ? `<div class="focus-note">▸ ${esc(d.focus_note)}</div>` : '') +
    `<div class="wall-grid">${walls}</div>`;
}

/* ---------- 플레이어 지도 ---------- */
function renderPlayers(d, box) {
  const cats = d.categories.map((c) => `
    <div class="pcat">
      <h3>${esc(c.name)} ${c.wall ? `<span class="wtag">${esc(c.wall)}</span>` : ''}</h3>
      <div class="player-grid">${c.players.map((p) => `
        <div class="player" data-stance="${esc(p.stance)}">
          <div class="pname">${esc(p.name)} ${p.country ? `<span class="flag">${esc(p.country)}</span>` : ''}</div>
          <div class="pwhat">${esc(p.what)}</div>
          <div class="pwalls">${(p.walls || []).map((w) => `<i>${esc(w)}</i>`).join('')}</div>
        </div>`).join('')}</div>
    </div>`).join('');
  box.innerHTML = pageHead(d.title, null, d.thesis) + cats;
}

/* ---------- 인사이트 카드 ---------- */
const KIND_LABEL = { thesis: '핵심 논지', 'why-now': '왜 지금', 'cross-link': '연결 고리', 'hype-watch': '거품 주의' };
/* esc 후 **굵게**만 허용 (안전한 인라인 강조) */
function mdLite(s) { return esc(s).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>'); }

/* 무의존 인라인 SVG 도식 — 이름으로 참조 (content JSON은 "figure":"name") */
const FIGURES = {
  'standards-war': () => `<figure class="fig">
    <svg viewBox="0 0 420 150" role="img" aria-label="개방 진영 대 독자 NVLink 구도">
      <rect class="f-card s-open" x="8" y="14" width="184" height="122" rx="10" stroke-width="1.5"/>
      <text class="f-open" x="100" y="34" text-anchor="middle" font-size="13" font-weight="700">개방 진영</text>
      <g font-size="10.5" text-anchor="middle">
        <rect class="chip" x="24" y="46" width="72" height="22" rx="6"/><text class="f-txt" x="60" y="61">CXL</text>
        <rect class="chip" x="104" y="46" width="72" height="22" rx="6"/><text class="f-txt" x="140" y="61">UALink</text>
        <rect class="chip" x="24" y="74" width="72" height="22" rx="6"/><text class="f-txt" x="60" y="89">UEC</text>
        <rect class="chip" x="104" y="74" width="72" height="22" rx="6"/><text class="f-txt" x="140" y="89">UCIe</text>
      </g>
      <text class="f-faint" x="100" y="118" text-anchor="middle" font-size="10">다벤더 · 커스텀 실리콘</text>
      <rect class="f-card s-prop" x="228" y="14" width="184" height="122" rx="10" stroke-width="1.5"/>
      <text class="f-prop" x="320" y="34" text-anchor="middle" font-size="13" font-weight="700">독자 · NVIDIA</text>
      <rect x="252" y="52" width="136" height="26" rx="6" style="fill:color-mix(in srgb,var(--prop) 15%,var(--bg-card));stroke:color-mix(in srgb,var(--prop) 45%,transparent)"/>
      <text class="f-txt" x="320" y="69" text-anchor="middle" font-size="11">NVLink / NVSwitch</text>
      <text class="f-faint" x="320" y="100" text-anchor="middle" font-size="10">수직 통합 해자</text>
      <text class="f-faint" x="320" y="118" text-anchor="middle" font-size="10">Fusion = 부분 개방</text>
      <line class="f-dash" x1="194" y1="75" x2="226" y2="75" stroke-width="1.5"/>
      <text class="f-dim" x="210" y="69" text-anchor="middle" font-size="11" font-weight="700">vs</text>
    </svg>
    <figcaption>메모리는 CXL, GPU 스케일업은 UALink — 개방 진영이 층별로 대응</figcaption>
  </figure>`,

  'cxl-pooling': () => `<figure class="fig">
    <svg viewBox="0 0 420 172" role="img" aria-label="스트랜디드 메모리를 CXL 풀로 회수">
      ${[8, 151, 294].map((x, i) => `
        <rect class="f-card" x="${x}" y="12" width="118" height="60" rx="8" stroke-width="1"/>
        <text class="f-dim" x="${x + 59}" y="30" text-anchor="middle" font-size="10.5">${['서버 A', 'GPU 노드', '서버 C'][i]}</text>
        <rect x="${x + 12}" y="44" width="94" height="14" rx="3" style="fill:var(--bg-card);stroke:var(--line)"/>
        <rect class="f-mem" x="${x + 12}" y="44" width="${[46, 66, 34][i]}" height="14" rx="3"/>
        <text class="f-faint" x="${x + 59}" y="68" text-anchor="middle" font-size="8.5">${['남는 용량', '거의 포화', '남는 용량'][i]}</text>
        <line class="f-line" x1="${x + 59}" y1="72" x2="${x + 59}" y2="104" stroke-width="1.2" marker-end=""/>
        <path class="f-dim" d="M${x + 55} 100 L${x + 59} 108 L${x + 63} 100 Z"/>`).join('')}
      <rect x="8" y="110" width="404" height="48" rx="10" style="fill:color-mix(in srgb,var(--accent) 14%,var(--bg-card));stroke:color-mix(in srgb,var(--accent) 45%,transparent)" stroke-width="1.5"/>
      <text class="f-acc" x="210" y="132" text-anchor="middle" font-size="12.5" font-weight="700">CXL 메모리 풀 (공유 · 티어)</text>
      <text class="f-dim" x="210" y="149" text-anchor="middle" font-size="10">스트랜디드 DRAM 회수 → 필요한 노드에 배분</text>
    </svg>
    <figcaption>박스마다 갇힌 DRAM을 한 풀로 — CXL의 1차 승부처</figcaption>
  </figure>`,

  'serdes-floor': () => `<figure class="fig">
    <svg viewBox="0 0 420 158" role="img" aria-label="공통 바닥 SerDes 위 세 갈래">
      ${[[18, 'CXL PHY', '메모리·인터커넥트'], [160, 'UCIe D2D', '칩렛 다이간'], [302, 'Co-pkg Optics', '광 I/O']].map(([x, t, s]) => `
        <rect x="${x}" y="12" width="100" height="66" rx="8" style="fill:color-mix(in srgb,var(--accent) 12%,var(--bg-card));stroke:color-mix(in srgb,var(--accent) 40%,transparent)" stroke-width="1.2"/>
        <text class="f-txt" x="${x + 50}" y="42" text-anchor="middle" font-size="11.5" font-weight="600">${t}</text>
        <text class="f-faint" x="${x + 50}" y="60" text-anchor="middle" font-size="9">${s}</text>
        <line class="f-line" x1="${x + 50}" y1="78" x2="${x + 50}" y2="98" stroke-width="1.2"/>`).join('')}
      <rect class="f-acc" x="8" y="100" width="404" height="46" rx="10" opacity="0.9"/>
      <text class="f-on" x="210" y="122" text-anchor="middle" font-size="13" font-weight="700">SerDes / Signal Integrity</text>
      <text class="f-on" x="210" y="139" text-anchor="middle" font-size="10" opacity="0.85">모든 고속 인터커넥트의 공통 바닥 — 한 곳 깊이 = 전이 레버리지</text>
    </svg>
    <figcaption>Nick의 20년 RTL/SI 직관이 그대로 깊이로 전환되는 층</figcaption>
  </figure>`
};

function renderCards(d, box) {
  const cards = d.cards.map((c) => {
    const pts = (c.points || []).map((p) => `<li>${mdLite(p)}</li>`).join('');
    const fig = (c.figure && FIGURES[c.figure]) ? FIGURES[c.figure]() : '';
    const src = c.source
      ? `출처: ${c.source.url ? `<a href="${esc(c.source.url)}" target="_blank" rel="noopener">${esc(c.source.label)}</a>` : esc(c.source.label)}${c.source.tier ? ` · ${esc(c.source.tier)}` : ''}${c.date ? ` · ${esc(c.date)}` : ''}`
      : '';
    return `
    <div class="icard" data-k="${esc(c.kind)}">
      <div class="icard-head">
        <span class="ktag">${esc(KIND_LABEL[c.kind] || c.kind)}</span>
        ${c.wall ? `<span class="wtag">${esc(c.wall)}</span>` : ''}
      </div>
      <h3>${esc(c.title)}</h3>
      ${c.hook ? `<p class="ihook">${mdLite(c.hook)}</p>` : ''}
      ${fig ? `<div class="ifig">${fig}</div>` : ''}
      ${pts ? `<ul class="ipoints">${pts}</ul>` : (c.body ? `<ul class="ipoints"><li>${mdLite(c.body)}</li></ul>` : '')}
      ${(c.players && c.players.length) ? `<div class="iplayers">${c.players.map((p) => `<span>${esc(p)}</span>`).join('')}</div>` : ''}
      ${(c.links && c.links.length) ? `<div class="ilinks">${c.links.map((l) => `<a href="${esc(l.href)}">${esc(l.label)} →</a>`).join('')}</div>` : ''}
      ${src ? `<div class="isrc">${src}</div>` : ''}
    </div>`;
  }).join('');
  box.innerHTML = pageHead(d.title, d.subtitle) + `<div class="card-grid">${cards}</div>`;
}

/* ---------- 타임라인 ---------- */
function renderTimeline(d, box) {
  const ev = [...d.events].sort((a, b) => String(a.year).localeCompare(String(b.year)));
  const rows = ev.map((e) => `
    <div class="tl-event" data-wall="${esc(e.wall || '')}">
      <div class="tl-year">${esc(e.year)}</div>
      <div class="tl-label">${esc(e.label)}</div>
      <div class="tl-note">${esc(e.note || '')}</div>
      ${e.source ? `<div class="tl-src">${e.source.url ? `<a href="${esc(e.source.url)}" target="_blank" rel="noopener">${esc(e.source.label)}</a>` : esc(e.source.label)} · ${esc(e.source.tier || '')}</div>` : ''}
    </div>`).join('');
  box.innerHTML = pageHead(d.title, d.subtitle) + `<div class="timeline">${rows}</div>`;
}

/* ---------- 챕터 (마크다운) ---------- */
async function renderChapter(m, box) {
  const raw = await fetchText(CONTENT + m.src);
  const ready = await waitFor(() => typeof marked !== 'undefined');
  if (!ready) { box.innerHTML = `<div class="planned-page">마크다운 렌더러(marked CDN)를 불러오지 못했습니다.<br><small>네트워크 확인 후 새로고침</small></div>`; return; }
  const { html, checks } = renderMarkdown(raw);
  box.innerHTML = `<article class="chapter">${html}</article>`;
  // 체크포인트 배선
  box.querySelectorAll('.checkpoint').forEach((cp) => {
    const btn = cp.querySelector('.cp-reveal');
    if (btn) btn.addEventListener('click', () => cp.classList.add('open'));
  });
  // mermaid: 다이어그램이 있을 때만 on-demand 로드 (실패해도 본문은 유지)
  try {
    const nodes = box.querySelectorAll('.mermaid');
    if (nodes.length) {
      await loadScript('lib/mermaid.min.js');
      initMermaid();
      await mermaid.run({ nodes });
    }
  } catch (e) { /* 다이어그램 실패는 본문을 막지 않음 */ }
}

/* :::callout:::, ```check, ```mermaid 전처리 후 marked */
function renderMarkdown(src) {
  const checks = [];
  // 1) check 블록 추출
  src = src.replace(/```check\s*\n([\s\S]*?)```/g, (_, body) => {
    const q = (body.match(/Q:\s*([\s\S]*?)(?:\nA:|$)/) || [])[1] || '';
    const a = (body.match(/\nA:\s*([\s\S]*?)(?:\nH:|$)/) || [])[1] || '';
    const h = (body.match(/\nH:\s*([\s\S]*?)$/) || [])[1] || '';
    const i = checks.length; checks.push(true);
    return `\n<div class="checkpoint" data-cp="${i}">
      <div class="cp-q">${esc(q.trim())}</div>
      <button class="cp-reveal">답 보기</button>
      <div class="cp-a">${esc(a.trim())}${h.trim() ? `<div class="cp-hint">힌트: ${esc(h.trim())}</div>` : ''}</div>
    </div>\n`;
  });
  // 2) callout 블록  :::type ... :::
  src = src.replace(/:::(tldr|gotcha|analogy|note)\s*\n([\s\S]*?):::/g, (_, type, body) =>
    `\n<div class="callout callout-${type}">\n\n${body.trim()}\n\n</div>\n`);
  // 3) mermaid fenced -> div.mermaid (marked 전에)
  src = src.replace(/```mermaid\s*\n([\s\S]*?)```/g, (_, code) =>
    `\n<div class="mermaid">${esc(code.trim())}</div>\n`);
  // 4) marked
  marked.setOptions({ breaks: false, gfm: true });
  const html = marked.parse(src);
  return { html, checks };
}

function renderPlanned(m, box) {
  box.innerHTML = pageHead(m.label, m._section ? m._section.label : '') +
    `<div class="planned-page"><div class="big">◔</div><p><strong>${esc(m.level || '')} 예정</strong></p>
     <p>이 단계는 아직 골격입니다. P1 원칙 — <em>Nick이 이해·증류한 만큼</em> 채워집니다.<br>
     콘텐츠가 준비되면 manifest에서 <code>status:"planned"</code>를 제거하고 <code>src</code>를 연결합니다.</p></div>`;
}

/* ---------- 전역 클릭 (모바일 사이드바 · 테마 토글) ---------- */
document.addEventListener('click', (e) => {
  if (e.target.id === 'navToggle') $('#sidebar').classList.toggle('show');
  if (e.target.closest && e.target.closest('#themeToggle')) toggleTheme();
});

boot();
