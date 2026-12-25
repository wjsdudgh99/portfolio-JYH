// 프로젝트 문서 md 해석 공용 — doc.html(프로젝트 상세 문서) · project.html(슬라이드)가 common.js 다음에 싣습니다.
//   하는 일: marked 12.0.2(gfm, PF.mdHtml — 한국어 굵은 글씨 보완 포함) → 비활성 <template> → 상대경로(그림·영상) → 제목 slug(PF.slugger) → 제목의 조상 목록 → 원문 블록 찾기
//   <template>에 넣는 이유: 그 안의 내용은 비활성이라 문서 속 이미지(GIF 수십 MB)를 받지 않음(PF.headingsOf와 같은 방식)
//   원문 블록 참조 규칙은 .claude/skills/portfolio-build/schema.md 「슬라이드」: 절 경로(sectionPath) → 그 절 범위(다음 제목 전까지) → kind별 n번째, 지문(fp) 대조
//   이 파일은 글을 만들지 않습니다. 원문 블록을 찾아 그대로 돌려줄 뿐입니다.
(() => {
  const isRelative = (u) => u && !/^([a-z][a-z0-9+.-]*:|#|\/)/i.test(u);
  const decode = (u) => { try { return decodeURI(u); } catch (_) { return u; } };

  // md → { frag, headings: [{ el, level, text, id, parents }] }. 상대경로는 src/<폴더>/… 로 바꾸고 원래 값은 data-md-src에 둠
  function parse(md, id) {
    // CDN이 막혀 marked를 받지 못했으면 이유를 말하고 멈춤(부르는 쪽이 안내 화면으로 바꿈)
    if (!window.marked) throw new Error('Markdown 해석 라이브러리(marked)를 불러오지 못했습니다 — 네트워크에서 cdn.jsdelivr.net에 연결되는지 확인해 주세요');
    const tpl = document.createElement('template');
    tpl.innerHTML = PF.mdHtml(md);
    const frag = tpl.content;
    frag.querySelectorAll('img[src], video[src], source[src]').forEach((el) => {
      const s = el.getAttribute('src');
      if (isRelative(s)) { el.dataset.mdSrc = s; el.setAttribute('src', PF.srcPath(id, decode(s))); }
    });
    frag.querySelectorAll('video[poster]').forEach((el) => { const s = el.getAttribute('poster'); if (isRelative(s)) el.setAttribute('poster', PF.srcPath(id, decode(s))); });
    // 제목 앵커(GitHub 규칙). 링크 분류·각주가 섞이기 전의 원문 제목 글자로 계산(첫 H1 포함 같은 순서)
    const slug = PF.slugger();
    const stack = [];
    const headings = [...frag.querySelectorAll('h1, h2, h3, h4, h5, h6')].map((el) => {
      const text = el.textContent.trim();
      const h = { el, level: +el.tagName[1], text, id: slug(text) };
      el.id = h.id;
      while (stack.length && stack[stack.length - 1].level >= h.level) stack.pop();
      h.parents = stack.slice();
      stack.push(h);
      return h;
    });
    return { frag, headings, md, index: null };
  }

  // 제목마다 그 절 범위(다음 제목 전까지, 수준 무관)의 블록 목록. 표 안 이미지는 표째로만
  function index(P) {
    if (P.index) return P.index;
    const map = new Map();
    const bucket = () => ({ mermaid: [], code: [], table: [], image: [] });
    let cur = bucket();
    map.set(null, cur);
    const byEl = new Map(P.headings.map((h) => [h.el, h]));
    const w = document.createTreeWalker(P.frag, NodeFilter.SHOW_ELEMENT);
    for (let el = w.nextNode(); el; el = w.nextNode()) {
      if (byEl.has(el)) { cur = bucket(); map.set(byEl.get(el), cur); continue; }
      if (el.tagName === 'PRE') {
        const code = el.querySelector(':scope > code');
        if (code && /\blanguage-mermaid\b/.test(code.className)) cur.mermaid.push(el); else cur.code.push(el);
      } else if (el.tagName === 'TABLE') cur.table.push(el);
      else if (el.tagName === 'IMG' && !el.closest('table')) cur.image.push(el);
    }
    return (P.index = map);
  }

  // 절 경로 → 일치하는 제목 목록(정확히 일치가 있으면 그것만, 없으면 앞부분 일치). 앞 칸들은 조상에 순서대로 있어야 함
  const tier = (t, want) => (t === want ? 2 : t && want && (t.startsWith(want) || want.startsWith(t)) ? 1 : 0);
  function findSection(P, path) {
    const list = (Array.isArray(path) ? path : [path]).map(PF.normTitle).filter(Boolean);
    if (!list.length) return [];
    const last = list[list.length - 1], anc = list.slice(0, -1);
    let cands = P.headings.map((h) => [h, tier(PF.normTitle(h.text), last)]).filter(([, t]) => t);
    const best = Math.max(0, ...cands.map(([, t]) => t));
    cands = cands.filter(([, t]) => t === best).map(([h]) => h);
    return cands.filter((h) => {
      let i = 0;
      for (const a of h.parents) if (i < anc.length && tier(PF.normTitle(a.text), anc[i])) i++;
      return i === anc.length;
    });
  }

  // 지문: code·mermaid = 첫 번째 비어 있지 않은 줄(60자), table = 머리 칸 글자를 |로
  //   60자로 자른 자리가 빈칸이면 그 빈칸도 뗌 — 데이터에 끝 빈칸이 있든 없든 같은 지문으로 봄(deck-edits.py의 cut60과 같은 규칙)
  const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const cut60 = (s) => squash(s).slice(0, 60).trimEnd();
  function fpOf(el, kind) {
    if (kind === 'table') { const row = el.querySelector('tr'); return row ? squash([...row.children].map((c) => squash(c.textContent)).join('|')) : ''; }
    const line = (el.textContent || '').split('\n').map((x) => x.trim()).find((x) => x && !(kind === 'mermaid' && x.startsWith('%%'))) || '';   // mermaid는 %%{init…}%% 지시 줄을 건너뜀
    return cut60(line);
  }
  const fpSame = (a, b, kind) => (kind === 'table' ? squash(a) === squash(b) : cut60(a) === cut60(b));
  const normSrc = (s) => decode(String(s || '')).replace(/^\.\//, '');

  // 원문 블록 하나 찾기. ref = { kind, n?, src?, fp?, sectionPath? }, path = 장면의 sectionPath
  //   → { status: 'ok'|'missing'|'ambiguous'|'changed', el?, heading?, detail }
  function pick(P, ref, path) {
    const where = ref.sectionPath && ref.sectionPath.length ? ref.sectionPath : path;
    const hs = findSection(P, where);
    const label = (Array.isArray(where) ? where : [where]).filter(Boolean).join(' › ');
    if (hs.length === 0) return { status: 'missing', detail: `절 "${label}"` };
    if (hs.length > 1) return { status: 'ambiguous', detail: `절 "${label}" ${hs.length}곳` };
    const h = hs[0], b = index(P).get(h);
    const kind = ref.kind;
    if (!b || !b[kind]) return { status: 'missing', heading: h, detail: `${kind} 종류 없음` };
    let list = b[kind];
    if (kind === 'image') {
      list = list.filter((i) => normSrc(i.dataset.mdSrc || i.getAttribute('src')) === normSrc(ref.src));
      if (list.length > 1 && !ref.n) return { status: 'ambiguous', heading: h, detail: `이미지 ${ref.src} ${list.length}곳` };
    }
    const el = list[(ref.n || 1) - 1];
    if (!el) return { status: 'missing', heading: h, detail: `${label}의 ${kind}${kind === 'image' ? ' ' + ref.src : ' ' + (ref.n || 1) + '번째'}` };
    if (ref.fp && kind !== 'image' && !fpSame(fpOf(el, kind), ref.fp, kind)) return { status: 'changed', el, heading: h, detail: `${label}의 ${kind} ${ref.n || 1}번째: "${fpOf(el, kind)}"` };
    return { status: 'ok', el, heading: h };
  }

  // 그 절 범위의 첫 그림(이미지 → mermaid → 코드 순) — 예전 데이터 자동 구성용
  function firstVisual(P, h) {
    const b = index(P).get(h);
    if (!b) return null;
    if (b.image[0]) return { kind: 'image', el: b.image[0], src: b.image[0].dataset.mdSrc || b.image[0].getAttribute('src') };
    if (b.mermaid[0]) return { kind: 'mermaid', el: b.mermaid[0], n: 1 };
    if (b.code[0]) return { kind: 'code', el: b.code[0], n: 1 };
    return null;
  }

  // 문서 안 링크 → 이 사이트에서 열리는 주소와 여는 방법(결정 F10). doc.html과 슬라이드에 옮겨 온 표가 같은 규칙을 씀
  //   메일: 그대로 · 바깥 주소: 새 탭 · 다른 프로젝트의 문서(../<폴더>/*.md): 그 상세 문서를 새 탭 · 그 밖의 상대 파일: 원문 파일을 새 탭
  //   같은 문서의 절(#절, <이 문서>.md#절): 상세 문서에서는 같은 탭 이동, 슬라이드(outside)에서는 상세 문서의 그 절을 새 탭
  function classifyLink(a, { id, doc, outside = false }) {
    const h = a.getAttribute('href') || '';
    if (/^mailto:/i.test(h)) return;
    const toSelf = (frag) => {
      if (!outside) return a.setAttribute('href', frag || '#top');
      a.setAttribute('href', PF.docUrl(id) + frag);
      PF.markNewTab(a);
    };
    if (h.startsWith('#')) { if (outside) toSelf(h); return; }
    if (h.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(h)) return PF.markNewTab(a);
    if (!h) return;
    const [, raw, query, frag] = /^([^?#]*)(\?[^#]*)?(#.*)?$/s.exec(h).map((x) => x || '');
    // 칸마다 따로 풀어야 파일 이름 속 %23(#)·%3F(?)도 원래 글자로 돌아감(srcPath가 다시 감쌈)
    const path = raw.split('/').map((x) => { try { return decodeURIComponent(x); } catch { return x; } }).join('/').replace(/^\.\//, '');
    if (!path || path === doc) return toSelf(frag);
    const other = /^\.\.\/(?!\.\.?\/)([^/]+)\/[^/]+\.md$/i.exec(path);
    a.setAttribute('href', other ? PF.docUrl(other[1]) + frag : PF.srcPath(id, path) + query + frag);
    PF.markNewTab(a);
  }

  // Mermaid 초기화(상세 문서·발표 덱 공용) — ELK 레이아웃(@mermaid-js/layout-elk 0.1.7, mermaid 11.4.1과 같은 날 배포)을 등록하고 기본 레이아웃으로 씀.
  //   ELK는 flowchart·stateDiagram에 적용되고(sequenceDiagram 등은 원래 방식), 받지 못하면 기본(dagre) 레이아웃으로 그림.
  //   다이어그램 하나만 dagre로 되돌리려면 원문 mermaid 첫 줄 앞에 %%{init: {"layout": "dagre"}}%% 를 넣음.
  const ELK_URL = 'https://cdn.jsdelivr.net/npm/@mermaid-js/layout-elk@0.1.7/dist/mermaid-layout-elk.esm.min.mjs';
  let elkReady = null;                                                 // 한 번만 받음 → true(쓸 수 있음) | false
  function loadElk() {
    elkReady ??= Promise.race([
      (window.mermaid?.registerLayoutLoaders ? import(ELK_URL) : Promise.reject(new Error('registerLayoutLoaders 없음')))
        .then(async ({ default: layouts }) => {
          await Promise.all(layouts.map((l) => l.loader()));            // 실제 배치 코드(따로 나뉜 파일)까지 받아 봄
          mermaid.registerLayoutLoaders(layouts);
          return true;
        }).catch((err) => { console.warn('[mermaid] ELK 레이아웃을 불러오지 못해 기본 레이아웃으로 그립니다:', err?.message || err); return false; }),
      new Promise((r) => setTimeout(r, 8000, false)),                   // 8초 안에 못 받으면 기본 레이아웃으로
    ]);
    return elkReady;
  }
  // 받지 못했을 때 원문이 직접 적은 layout: elk를 기본 배치로 바꿈 — 그대로 두면 오류로 그려지지 않는 그림이 있음. 설정이 적히는 곳만 보고 그림 속 글자는 건드리지 않음
  const ELK = /(["']?)\b(layout|defaultRenderer)\1(\s*:\s*)(["']?)elk(?:\.\w+)?\4/g;
  const CONFIG = /%%\{[\s\S]*?\}%%|^\s*---[ \t]*\n[\s\S]*?\n[ \t]*---/g;   // 설정이 적히는 곳(지시 줄·머리글)만 봄 — 그림 속 글자의 'layout: elk'는 건드리지 않음
  const withoutElk = (text) => text.replace(CONFIG, (c) => c.replace(ELK, (m, q, key, colon, v) => `${q}${key}${q}${colon}${v}${key === 'layout' ? 'dagre' : 'dagre-wrapper'}${v}`));
  let baseOpts = {};
  const mmdConfig = (elk, extra) => ({ startOnLoad: false, theme: 'default', securityLevel: 'loose', fontFamily: 'Pretendard, sans-serif', ...(elk ? { layout: 'elk' } : {}), ...baseOpts, ...extra });
  // 맨 먼저 부르는 기본 설정(Mermaid가 페이지 load 때 스스로 그리지 않게). ELK는 initMermaid에서
  function mermaidInit() { window.mermaid?.initialize(mmdConfig(false)); }
  // → 'ok'(ELK로 배치) | 'fallback'(받지 못해 기본 배치)
  async function initMermaid(opts = {}) {
    const elk = await loadElk();
    baseOpts = opts;
    mermaid.initialize(mmdConfig(elk));
    return elk ? 'ok' : 'fallback';
  }

  // 다이어그램 하나에만 ELK 설정 주기 — 원문 mermaid 첫 줄 앞에 %%{init: {"elk": {"cycleBreakingStrategy": "MODEL_ORDER"}}}%%
  //   (MODEL_ORDER = 되돌아가는 화살표가 있어도 적은 순서대로 위→아래로 놓음). mermaid 11.4.1은 지시 줄의 elk 설정을 ELK에 넘기지 않으므로,
  //   그 다이어그램을 그리는 동안만 전체 설정에 넣었다가 되돌림. 지문(fpOf)은 %% 줄을 건너뛰므로 슬라이드 참조는 그대로.
  function elkOf(text) {
    const m = /%%\{\s*init\s*:\s*([\s\S]*?)\}%%/.exec(String(text || ''));
    if (!m) return null;
    try { const o = JSON.parse(m[1]); return o && o.elk && typeof o.elk === 'object' ? o.elk : null; } catch { return null; }
  }
  async function withElk(text, fn) {
    const opts = elkOf(text);
    if (!opts) return fn();
    const elk = await loadElk();
    if (!elk) return fn();
    mermaid.initialize(mmdConfig(true, { elk: opts }));
    try { return await fn(); } finally { mermaid.initialize(mmdConfig(true)); }
  }

  function svgLinks(root) {                                            // Mermaid click 링크도 바깥 주소는 새 탭
    root.querySelectorAll('a[href], a[*|href]').forEach((a) => {
      const h = a.getAttribute('href') || a.getAttribute('xlink:href') || '';
      if (/^https?:/i.test(h)) { a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener'); }
    });
  }

  // 클래스 다이어그램의 노트(note for …) 글자색: Mermaid가 바탕만 테마의 노트 색으로 칠하고 글자는 일반 상자 색을 써서
  //   neutral 테마(진한 회색 바탕)에서 읽히지 않음 → 바탕 밝기를 보고 흰색·검은색 중 잘 보이는 쪽으로. 문서에 붙은 svg에만 씀(계산된 색을 읽음)
  function noteInk(svg) {
    if (!/^class/.test(svg.getAttribute('aria-roledescription') || '')) return;
    svg.querySelectorAll('g.node[id]').forEach((g) => {
      if (!/(^|-)note\d+$/.test(g.id)) return;
      const box = g.querySelector('.label-container path, .label-container rect, .label-container polygon, rect.label-container, polygon.label-container');
      const rgb = box && getComputedStyle(box).fill.match(/^rgba?\(([\d.]+), ?([\d.]+), ?([\d.]+)/);
      if (!rgb) return;
      const [r, gr, b] = rgb.slice(1).map((v) => { const c = v / 255; return c <= .03928 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; });
      const ink = .2126 * r + .7152 * gr + .0722 * b < .179 ? '#fff' : '#111';   // .179: 흰색·검은색의 명암비가 같아지는 밝기
      g.querySelectorAll('.nodeLabel, .nodeLabel p, text').forEach((t) => { t.style.setProperty('color', ink, 'important'); t.style.setProperty('fill', ink, 'important'); });
    });
  }

  PF.md = { mermaidInit, initMermaid, elkOf, withElk, withoutElk, svgLinks, noteInk, parse, index, findSection, pick, fpOf, firstVisual, classifyLink, isRelative, decode };
})();
