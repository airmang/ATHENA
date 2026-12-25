// 배율을 잠깐 1로 두고 재는 일은 모두 이것으로 한다. 재는 동안 문서가 짧아져 굴린 자리를 잃으므로, 끝나면 보던 곳으로 돌아온다. measure가 새 배율을 돌려주면 그 배율로 바꾼다.
export function measured(document, measure) {
  const {style} = document.body, box = document.scrollingElement, was = Number(style.zoom) || 1, at = box.scrollTop
  style.zoom = 1
  const next = measure() || was
  style.zoom = next; style.setProperty('--zoom', next) // 시트 이름 줄(sheets.py)이 창 폭에 맞추는 데 쓴다
  box.scrollTop = at * next / was
}
// 종이 폭을 창에 맞춘다. grown은 창에 맞춘 크기에서 손으로 더 키운 배율이다. 종이가 없는 문서면 거짓.
export function scale(document, grown = 1) {
  const paper = document?.querySelector('.hwpx-preview-page, .paper:not([hidden])')
  if (!paper) return false
  const sheet = paper.dataset.page // 엑셀은 글자가 작아지지 않게 조금만 줄이고 나머지는 옆으로 밀어 본다
  document.body.style.padding = '12px'
  measured(document, () => Math.min(sheet ? 1 : 1.25, Math.max(sheet ? 0.8 : 0.3, (document.documentElement.clientWidth - 28) / paper.offsetWidth)) * grown)
  return true
}
export function step(grown, way) { return Math.min(3, Math.max(0.5, Math.round(grown * (way > 0 ? 1.2 : 1 / 1.2) * 100) / 100)) }
// python-hwpx-automation 8.3.3 미리보기의 배치 보정 코드를 그대로 옮긴 것. 문서 안 스크립트는 막고 이것만 돌린다.
export function fit(document) {
  // A cell line is the engine's line: where this browser's glyphs run wider than the cell,
  // the line is narrowed to its room (to three fifths at most) instead of breaking anew.
  function narrow(item, room, need) {
    if (room > 0 && need > room + 1) {
      const scale = Math.max(room / need, 0.6);
      item.style.transformOrigin = 'left center';
      item.style.transform = 'scaleX(' + scale.toFixed(4) + ')';
      item.dataset.fitted = scale.toFixed(3);
    }
  }
  // A line cut at its tabs keeps each piece at the engine's place: a piece is narrowed to its own room,
  // up to the next piece (the last, to the line's right edge).
  document.querySelectorAll('.hwpx-engine-cell-line[data-text-start]').forEach(line => {
    if (!line.dataset.tabs) {
      narrow(line, line.clientWidth, line.scrollWidth);
      return;
    }
    const pieces = [...line.querySelectorAll(':scope > .hwpx-tab-frame > .hwpx-tab-piece')];
    const right = line.getBoundingClientRect().left + line.clientWidth;
    pieces.forEach((piece, at) => {
      const box = piece.getBoundingClientRect();
      const end = at + 1 < pieces.length ? pieces[at + 1].getBoundingClientRect().left : right;
      narrow(piece, end - box.left, Math.max(box.width, piece.scrollWidth));
    });
  });
  // A flow page keeps its paper's height. What its approximate flow stacks past the body's foot
  // (in each column) moves, in order, into the overflow band under the page box, which shows it.
  // What stands on the paper (headers, footers, objects over or under the text) stays.
  function inFlow(item) {
    const position = getComputedStyle(item).position;
    return position !== 'absolute' && position !== 'fixed';
  }
  // The rows of a table (alone, or the one table a line holds) below the foot, moved into a copy of
  // the table (and of the line holding it); null when no row above the foot stays.
  function splitRows(item, foot) {
    const table = item.tagName === 'TABLE' ? item : item.querySelector(':scope > table');
    if (!table || (item !== table && item.querySelectorAll(':scope > table').length !== 1)) return null;
    const rows = [...table.rows].filter(row => row.parentElement.closest('table') === table);
    const at = rows.findIndex(row => row.getBoundingClientRect().bottom > foot);
    if (at <= 0) return null;
    const rest = table.cloneNode(false);
    table.querySelectorAll(':scope > colgroup').forEach(group => rest.appendChild(group.cloneNode(true)));
    const part = document.createElement('tbody');
    rows.slice(at).forEach(row => part.appendChild(row));
    rest.appendChild(part);
    rest.dataset.continued = '1';
    if (item === table) return rest;
    const holder = item.cloneNode(false);
    holder.appendChild(rest);
    return holder;
  }
  function spill(page) {
    const body = page.querySelector(':scope > .hwpx-engine-flow');
    const band = page.querySelector(':scope > .hwpx-engine-spill');
    if (!body || !band) return;
    const foot = body.getBoundingClientRect().top + parseFloat(getComputedStyle(body).minHeight) + 0.5;
    const into = band.querySelector('.hwpx-engine-spill-flow');
    const copies = new Map();
    function copy(holder) {
      if (holder === body) return into;
      if (!copies.has(holder)) {
        const row = holder.parentElement;
        if (!copies.has(row)) {
          const rowCopy = row.cloneNode(false);
          into.appendChild(rowCopy);
          copies.set(row, rowCopy);
        }
        const holderCopy = holder.cloneNode(false);
        copies.get(row).appendChild(holderCopy);
        copies.set(holder, holderCopy);
      }
      return copies.get(holder);
    }
    const room = parseFloat(getComputedStyle(body).minHeight);
    const holders = body.querySelectorAll(':scope > .hwpx-engine-column-area > .hwpx-engine-column');
    let moved = 0, shows = 0;
    const drawn = 'img, svg, table, math, [style*="border"], .hwpx-placed-object';
    const shown = item => (item.textContent.trim() || item.matches(drawn) || item.querySelector(drawn)) ? 1 : 0;
    for (const holder of (holders.length ? holders : [body])) {
      const items = [...holder.children].filter(inFlow);
      let first = items.findIndex(item => item.getBoundingClientRect().bottom > foot);
      if (first < 0) continue;
      const target = copy(holder);
      const across = items[first];
      if (across.getBoundingClientRect().top < foot) {
        // Across the foot: a table keeps the rows above it and moves the rest; anything else
        // taller than half the body stays whole (the page box grows), a shorter one moves.
        const rest = splitRows(across, foot);
        if (rest) {
          target.appendChild(rest);
          moved += 1;
          shows += 1;
          first += 1;
        } else if (across.getBoundingClientRect().height > room / 2) {
          first += 1;
        }
      }
      items.slice(first).forEach(item => { target.appendChild(item); moved += 1; shows += shown(item); });
    }
    if (moved && !shows) {
      // Only lines showing nothing ran past the foot (empty paragraphs): the band stays hidden.
      moved = 0;
    }
    if (moved) {
      // The band runs on from the page: the page's fill is behind it too (light text on it stays legible).
      const fill = page.querySelector(':scope > .hwpx-page-fill');
      if (fill && !band.querySelector(':scope > .hwpx-page-fill')) band.prepend(fill.cloneNode(true));
      band.hidden = false;
      const base = parseFloat(page.dataset.flowMargin || getComputedStyle(page).marginBottom) || 0;
      page.dataset.flowMargin = String(base);
      page.style.marginBottom = (base + band.getBoundingClientRect().height) + 'px';
    }
    const spilled = !band.hidden;
    page.dataset.flowOverflow = String(spilled);
    page.dataset.flowSpilled = String(Number(page.dataset.flowSpilled || 0) + moved);
    page.dataset.flowHeight = Math.ceil(page.getBoundingClientRect().height + (spilled ? band.getBoundingClientRect().height : 0));
    page.querySelector('.hwpx-engine-overflow').hidden = !spilled;
  }
  // A table over or under the text stands at an approximate place on its page; what of it runs past
  // the paper's foot is not hidden under the next page: the page box grows (its fill with it), marked.
  function hang(page) {
    const canvas = page.querySelector(':scope > .hwpx-engine-canvas');
    if (!canvas) return;
    const paper = parseFloat(canvas.dataset.paperHeight || getComputedStyle(canvas).height);
    canvas.dataset.paperHeight = String(paper);
    const top = canvas.getBoundingClientRect().top;
    let below = 0;
    canvas.querySelectorAll('.hwpx-floating-table').forEach(table => {
      below = Math.max(below, table.getBoundingClientRect().bottom - top - paper);
    });
    page.dataset.floatOverflow = String(below > 0.5);
    canvas.style.height = (paper + Math.max(0, below)) + 'px';
  }
  const pages = [...document.querySelectorAll('.hwpx-engine-flow-page')];
  const hung = [...document.querySelectorAll('.hwpx-engine-page')].filter(page => page.querySelector('.hwpx-floating-table'));
  // 여기는 옮긴 것과 다르다: 창에 맞춰 키운 채로 재면 쪽에 맞는 내용까지 넘친 것으로 보므로, 재는 동안은 원래 크기로 둔다.
  // 넘칠 수 있는 쪽이 없으면 재지 않고, 글꼴을 기다리는 중이 아니면 한 번만 잰다. 잴 때마다 문서 전체의 자리를 두 번 새로 잡는다.
  if (!pages.length && !hung.length) return;
  const all = () => measured(document, () => { pages.forEach(spill); hung.forEach(hang); });
  all();
  if (document.fonts?.status === 'loading') document.fonts.ready.then(all);
}
