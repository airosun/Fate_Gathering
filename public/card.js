// Shared card renderer: used by the editor now, and by the game later.
(function () {
  const TYPE_LABEL = {
    servant: 'Servant', bond_ce: 'Bond Craft Essence', ce: 'Craft Essence', command_code: 'Command Code',
    spell: 'Spell', bounded_field: 'Bounded Field', leyline: 'Leyline', mystic_code: 'Mystic Code',
  };
  const COLOR_LABEL = { buster: 'Buster', arts: 'Arts', quick: 'Quick', colorless: 'Colorless', 'arts-buster': 'Arts / Buster' };

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // "3{A/B}" -> pips. Numbers become a gray pip, {B}/{A}/{Q} colored pips, {A/B} a split pip.
  function costHTML(cost) {
    if (!cost && cost !== 0) return '';
    const parts = String(cost).match(/\{[^}]+\}|\d+/g) || [];
    return parts.map((p) => {
      if (/^\d+$/.test(p)) return `<span class="pip generic">${p}</span>`;
      const sym = p.slice(1, -1).toUpperCase();
      if (sym.includes('/')) {
        const [a, b] = sym.split('/');
        return `<span class="pip split pip-${a} pip2-${b}" title="${a} or ${b}">${a}/${b}</span>`;
      }
      return `<span class="pip pip-${sym}">${sym}</span>`;
    }).join('');
  }

  // Inline symbols inside rules text, e.g. "Exhaust: add {B}."
  function rulesText(text) {
    return esc(text)
      .replace(/\{([BAQ])\}/g, '<span class="pip mini pip-$1">$1</span>')
      .replace(/\n/g, '<br>');
  }

  // Art comes from the repo (image.src, e.g. /art/artoria.png) or an editor upload (image.version).
  function artSrc(card) {
    const img = card.image || {};
    if (img.src) return img.src;
    if (img.version) return `/api/images/${encodeURIComponent(card.id)}?v=${img.version}`;
    return null;
  }

  function artHTML(card) {
    const src = artSrc(card);
    if (src) {
      const { x = 50, y = 50, zoom = 1 } = card.image;
      return `<img class="art-img" draggable="false" src="${esc(src)}"
        style="object-position:${x}% ${y}%;transform:scale(${zoom});transform-origin:${x}% ${y}%" alt="">`;
    }
    const initials = (card.name || '?').split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
    return `<div class="art-empty"><span>${esc(initials)}</span><small>No art yet</small></div>`;
  }

  function typeLine(card) {
    let line = TYPE_LABEL[card.type] || card.type;
    if (card.type === 'servant') line += ` — ${card.class || ''}`;
    if (card.type === 'mystic_code' && card.theme) line += ` — ${card.theme}`;
    return line;
  }

  function bodyHTML(card, lookup) {
    let h = '';
    if (card.keywords) h += `<p class="kw">${esc(card.keywords)}</p>`;
    if (card.type === 'bond_ce' && card.servant && lookup) {
      const s = lookup(card.servant);
      if (s && !String(card.text || '').includes(s.name)) h += `<p class="kw">Bond CE of ${esc(s.name)}</p>`;
    }
    if (card.text) h += `<p>${rulesText(card.text)}</p>`;
    if (card.type === 'mystic_code' && Array.isArray(card.skills)) {
      h += card.skills.map((s) => `<p class="skill"><b>${esc(s.name)}</b> <span class="cd">CD ${esc(s.cooldown)}</span><br>${rulesText(s.effect)}</p>`).join('');
    }
    if (card.type === 'servant' && card.npName) {
      h += `<div class="np"><div class="np-head"><b>NP — ${esc(card.npName)}</b><span class="charges">${'◆'.repeat(Number(card.npCharges) || 0)}</span></div>${rulesText(card.npEffect)}</div>`;
    }
    return h;
  }

  function render(card, opts = {}) {
    const color = card.color || 'colorless';
    const stars = card.type === 'servant' ? '★'.repeat(Number(card.rarity) || 0) : '';
    return `
      <article class="fg-card c-${esc(color)} t-${esc(card.type)}" data-id="${esc(card.id)}">
        <div class="fg-inner">
          <header class="fg-head">
            <span class="fg-name">${esc(card.name)}</span>
            <span class="fg-cost">${costHTML(card.cost)}</span>
          </header>
          <div class="fg-art">${artHTML(card)}
            ${stars ? `<span class="fg-stars">${stars}</span>` : ''}
            ${card.type === 'servant' && card.class ? `<span class="fg-class">${esc(card.class)}</span>` : ''}
          </div>
          <div class="fg-type"><span>${esc(typeLine(card))}</span><span class="fg-color">${esc(COLOR_LABEL[color] || color)}</span></div>
          <div class="fg-body">${bodyHTML(card, opts.lookup)}</div>
          ${card.type === 'servant' ? `<div class="fg-stats"><span>ATK ${esc(card.atk)}</span><span>HP ${esc(card.hp)}</span></div>` : ''}
        </div>
      </article>`;
  }

  window.FGCard = { render, artSrc, TYPE_LABEL, COLOR_LABEL, esc };
})();
