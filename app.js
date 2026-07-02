/* semi-lab — 무빌드 바닐라 hub 로더 (manifest 구동 · 해시 라우팅) */
'use strict';

const CONTENT = 'content/';
let MANIFEST = null;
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
  try { mermaid.initialize({ startOnLoad: false, theme: 'dark', themeVariables: { fontSize: '13px' } }); _mermaidInit = true; } catch (_) {}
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
function renderCards(d, box) {
  const cards = d.cards.map((c) => `
    <div class="icard">
      <span class="ktag ${c.kind === 'thesis' ? 'thesis' : ''}" data-k="${esc(c.kind)}">${esc(c.kind)}</span>
      <h3>${esc(c.title)}</h3>
      <div class="ibody">${esc(c.body)}</div>
      ${(c.players && c.players.length) ? `<div class="iplayers">${c.players.map((p) => `<span>${esc(p)}</span>`).join('')}</div>` : ''}
      ${(c.links && c.links.length) ? `<div class="ilinks">${c.links.map((l) => `<a href="${esc(l.href)}">${esc(l.label)} →</a>`).join('')}</div>` : ''}
      <div class="isrc">출처: ${c.source && c.source.url ? `<a href="${esc(c.source.url)}" target="_blank" rel="noopener">${esc(c.source.label)}</a>` : esc(c.source ? c.source.label : '—')} · ${esc(c.source ? c.source.tier : '')} · ${esc(c.date || '')}</div>
    </div>`).join('');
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

/* ---------- 모바일 토글 ---------- */
document.addEventListener('click', (e) => { if (e.target.id === 'navToggle') $('#sidebar').classList.toggle('show'); });

boot();
