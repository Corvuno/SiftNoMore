// A long list of pieces of known heights, of which only those in view are in the page.
// A piece is {h, key, cls, html()}; `html` is asked for when the piece comes into view.
'use strict';

function vlist(scroller) {
  const spacer = document.createElement('div');
  spacer.className = 'spacer';
  scroller.replaceChildren(spacer);
  let pieces = [];
  let tops = [0];
  let frame = 0;

  // The first piece that reaches below `y`.
  const at = (y) => {
    let lo = 0, hi = pieces.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (tops[mid + 1] <= y) lo = mid + 1; else hi = mid;
    }
    return lo;
  };
  const draw = () => {
    frame = 0;
    const top = scroller.scrollTop;
    const height = scroller.clientHeight || 600;
    let html = '';
    for (let i = at(Math.max(0, top - 240)); i < pieces.length && tops[i] < top + height + 240; i++) {
      const p = pieces[i];
      html += `<div class="pc ${p.cls || ''}" data-p="${i}" style="top:${tops[i]}px;height:${p.h}px">${p.html ? p.html() : ''}</div>`;
    }
    spacer.innerHTML = html;
  };
  scroller.onscroll = () => { if (!frame) frame = requestAnimationFrame(draw); };

  return {
    set(list) {
      pieces = list;
      tops = new Array(list.length + 1);
      tops[0] = 0;
      for (let i = 0; i < list.length; i++) tops[i + 1] = tops[i] + list[i].h;
      spacer.style.height = tops[list.length] + 'px';
      draw();
    },
    draw,
    piece: (i) => pieces[i],
    get pieces() { return pieces; },
    reveal(i, middle) {
      const top = tops[i], h = pieces[i].h, view = scroller.clientHeight;
      if (middle) scroller.scrollTop = top - (view - h) / 2;
      else if (top < scroller.scrollTop) scroller.scrollTop = top;
      else if (top + h > scroller.scrollTop + view) scroller.scrollTop = top + h - view;
      draw();
    },
  };
}
