(function () {
  const { render, TYPE_LABEL, esc } = window.FGCard;
  const $ = (id) => document.getElementById(id);

  const CLASSES = ['Saber', 'Archer', 'Lancer', 'Rider', 'Caster', 'Assassin', 'Berserker', 'Shielder', 'Ruler', 'Avenger', 'Moon Cancer', 'Alter Ego', 'Foreigner', 'Pretender'];
  const COLORS = ['buster', 'arts', 'quick', 'colorless', 'arts-buster'];
  const MAX_SIDE = 1600; // uploads larger than this are scaled down before sending

  let cards = [];
  let current = null;   // working copy of the selected card
  let saved = '';       // JSON of the card as last saved, to detect unsaved edits
  let status = { keyRequired: false };
  let gallery = false;

  const byId = (id) => cards.find((c) => c.id === id);
  const isDirty = () => current && JSON.stringify(current) !== saved;

  // ---------- API ----------
  function key() { return localStorage.getItem('fgEditorKey') || ''; }
  async function api(method, url, body, headers = {}) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const h = { ...headers };
      if (key()) h['x-editor-key'] = key();
      if (body && !(body instanceof Blob)) h['Content-Type'] = 'application/json';
      const res = await fetch(url, { method, headers: h, body: body instanceof Blob ? body : body ? JSON.stringify(body) : undefined });
      if (res.status === 401 && attempt === 0) {
        const k = prompt('Enter the editor key (set as EDITOR_KEY on the server):');
        if (!k) throw new Error('Editor key required');
        localStorage.setItem('fgEditorKey', k);
        continue;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || res.statusText);
      return data;
    }
  }

  function toast(msg, err) {
    const t = $('toast');
    t.textContent = msg;
    t.className = 'toast' + (err ? ' err' : '');
    t.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => (t.hidden = true), 2600);
  }

  // ---------- List ----------
  function filtered() {
    const q = $('search').value.trim().toLowerCase();
    const type = $('filterType').value, color = $('filterColor').value, art = $('filterArt').value;
    return cards.filter((c) =>
      (!type || c.type === type) &&
      (!color || c.color === color || (color !== 'colorless' && (c.color || '').includes(color))) &&
      (!art || (art === 'has') === !!(c.image && c.image.version)) &&
      (!q || JSON.stringify([c.name, c.text, c.npName, c.npEffect, c.keywords, c.class]).toLowerCase().includes(q)));
  }

  function thumb(c) {
    return c.image && c.image.version
      ? `<img src="/api/images/${encodeURIComponent(c.id)}?v=${c.image.version}" alt="">`
      : esc((c.name || '?')[0]);
  }

  function renderList() {
    const list = filtered();
    const withArt = cards.filter((c) => c.image && c.image.version).length;
    $('artCount').textContent = `${withArt}/${cards.length} with art`;

    if (gallery) {
      $('galleryView').innerHTML = list.map((c) => render(c, { lookup: byId })).join('') ||
        '<p class="muted">No cards match.</p>';
      return;
    }
    let html = '', lastType = null;
    for (const c of list) {
      if (c.type !== lastType) {
        lastType = c.type;
        html += `<h4>${esc(TYPE_LABEL[c.type] || c.type)}s</h4>`;
      }
      const sub = c.type === 'servant' ? `${c.class} · ${'★'.repeat(c.rarity || 0)}` : (c.cost ? `Cost ${c.cost}` : '');
      html += `<div class="item ${current && current.id === c.id ? 'active' : ''}" data-id="${esc(c.id)}">
        <div class="thumb">${thumb(c)}</div>
        <div class="meta"><div class="nm"><span class="dot ${esc(c.color)}"></span>${esc(c.name)}</div><div class="sub">${esc(sub)}</div></div>
      </div>`;
    }
    $('cardList').innerHTML = html || '<p class="muted" style="padding:14px">No cards match.</p>';
  }

  // ---------- Selection ----------
  function select(id) {
    if (isDirty() && !confirm('You have unsaved changes on this card. Discard them?')) return;
    const c = byId(id);
    if (!c) return;
    current = JSON.parse(JSON.stringify(c));
    saved = JSON.stringify(current);
    history.replaceState(null, '', '#' + encodeURIComponent(id));
    renderList();
    renderPreview();
    renderForm();
    document.querySelector('.item.active')?.scrollIntoView({ block: 'nearest' });
  }

  function renderPreview() {
    $('previewCard').innerHTML = current ? render(current, { lookup: byId }) : '<p class="muted">Pick a card on the left.</p>';
  }

  // ---------- Form ----------
  const input = (label, field, opts = {}) => {
    const v = current[field] ?? '';
    const attrs = `data-field="${field}" ${opts.number ? 'data-number="1"' : ''}`;
    let control;
    if (opts.options) {
      control = `<select ${attrs}>${opts.options.map((o) => {
        const [val, text] = Array.isArray(o) ? o : [o, o];
        return `<option value="${esc(val)}" ${String(v) === String(val) ? 'selected' : ''}>${esc(text)}</option>`;
      }).join('')}</select>`;
    } else if (opts.area) {
      control = `<textarea ${attrs} rows="${opts.rows || 3}">${esc(v)}</textarea>`;
    } else {
      control = `<input ${attrs} type="${opts.number ? 'number' : 'text'}" value="${esc(v)}" ${opts.placeholder ? `placeholder="${esc(opts.placeholder)}"` : ''}>`;
    }
    return `<div class="field"><label>${esc(label)}</label>${control}</div>`;
  };

  function renderForm() {
    const p = $('formPanel');
    if (!current) { p.innerHTML = ''; return; }
    const c = current;
    const servants = cards.filter((x) => x.type === 'servant').map((x) => [x.id, x.name]);
    const img = c.image || {};
    let h = `<h3>${esc(c.name || 'New card')}</h3>`;

    h += `<h5>Art</h5>
      <div class="imgbtns">
        <button class="ghost" id="uploadBtn">${img.version ? 'Replace art' : 'Upload art'}</button>
        ${img.version ? '<button class="danger" id="removeImg">Remove art</button>' : ''}
      </div>`;
    if (img.version) {
      h += `<div style="margin-top:10px">
        ${slider('Zoom', 'zoom', img.zoom ?? 1, 1, 3, 0.01)}
        ${slider('Left/right', 'x', img.x ?? 50, 0, 100, 1)}
        ${slider('Up/down', 'y', img.y ?? 50, 0, 100, 1)}
        <button class="ghost" id="resetCrop" style="margin-top:4px">Reset framing</button>
      </div>`;
    }

    h += `<h5>Card</h5>`;
    h += input('Name', 'name');
    h += `<div class="row">${input('Type', 'type', { options: Object.entries(TYPE_LABEL) })}${input('Color', 'color', { options: COLORS })}${input('Cost', 'cost', { placeholder: '2{B}' })}</div>`;

    if (c.type === 'servant') {
      h += `<div class="row">${input('Class', 'class', { options: CLASSES })}${input('Rarity ★', 'rarity', { number: true })}${input('ATK', 'atk', { number: true })}${input('HP', 'hp', { number: true })}</div>`;
      h += input('Keywords', 'keywords', { placeholder: 'Riding, Evade' });
      h += input('Skills / rules text', 'text', { area: true, rows: 3 });
      h += `<h5>Noble Phantasm</h5>`;
      h += `<div class="row" style="grid-template-columns:1fr 90px">${input('NP name', 'npName')}${input('Charges', 'npCharges', { number: true })}</div>`;
      h += input('NP effect', 'npEffect', { area: true, rows: 3 });
      const bond = cards.find((x) => x.type === 'bond_ce' && x.servant === c.id);
      h += `<h5>Bond CE</h5>${bond ? `<button class="ghost" data-goto="${esc(bond.id)}">Open ${esc(bond.name)} →</button>` : '<p class="muted">None yet. Create a Bond CE card and link it to this Servant.</p>'}`;
    } else if (c.type === 'bond_ce') {
      h += input('Servant', 'servant', { options: [['', '— pick —'], ...servants] });
      h += input('Effect text', 'text', { area: true, rows: 4 });
      if (c.servant) h += `<button class="ghost" data-goto="${esc(c.servant)}">Open Servant →</button>`;
    } else if (c.type === 'mystic_code') {
      h += input('Deck theme', 'theme');
      h += input('Rules text', 'text', { area: true, rows: 2 });
      h += `<h5>Skills</h5>`;
      (c.skills || []).forEach((s, i) => {
        h += `<div class="skillrow">
          <div class="row" style="grid-template-columns:1fr 80px">
            <div class="field"><label>Skill ${i + 1}</label><input data-skill="${i}" data-key="name" value="${esc(s.name)}"></div>
            <div class="field"><label>Cooldown</label><input type="number" data-skill="${i}" data-key="cooldown" value="${esc(s.cooldown)}"></div>
          </div>
          <div class="field"><label>Effect</label><textarea data-skill="${i}" data-key="effect" rows="2">${esc(s.effect)}</textarea></div>
        </div>`;
      });
    } else {
      h += input('Rules text', 'text', { area: true, rows: 5 });
    }

    h += `<div class="savebar">
      <button id="saveBtn">Save</button>
      <button class="ghost" id="revertBtn">Revert</button>
      <button class="danger" id="deleteBtn" style="margin-left:auto">Delete card</button>
      <span class="dirty" id="dirtyFlag"></span>
    </div>`;
    p.innerHTML = h;
    updateDirty();
  }

  function slider(label, key, val, min, max, step) {
    return `<div class="slider"><span>${label}</span>
      <input type="range" data-crop="${key}" min="${min}" max="${max}" step="${step}" value="${val}">
      <output>${key === 'zoom' ? Number(val).toFixed(2) + '×' : Math.round(val) + '%'}</output></div>`;
  }

  function updateDirty() {
    const f = $('dirtyFlag');
    if (f) f.textContent = isDirty() ? 'Unsaved changes' : '';
  }

  // Live edits
  $('formPanel').addEventListener('input', (e) => {
    const t = e.target;
    if (!current) return;
    if (t.dataset.field) {
      current[t.dataset.field] = t.dataset.number ? (t.value === '' ? '' : Number(t.value)) : t.value;
      if (t.dataset.field === 'type') return renderForm(), renderPreview();
    } else if (t.dataset.skill !== undefined) {
      const s = current.skills[Number(t.dataset.skill)];
      s[t.dataset.key] = t.dataset.key === 'cooldown' ? Number(t.value) : t.value;
    } else if (t.dataset.crop) {
      current.image[t.dataset.crop] = Number(t.value);
      t.nextElementSibling.textContent = t.dataset.crop === 'zoom' ? Number(t.value).toFixed(2) + '×' : Math.round(t.value) + '%';
    }
    renderPreview();
    updateDirty();
  });

  $('formPanel').addEventListener('click', async (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.goto) return select(t.dataset.goto);
    if (t.id === 'uploadBtn') return $('fileInput').click();
    if (t.id === 'saveBtn') return save();
    if (t.id === 'revertBtn') { current = JSON.parse(saved); renderForm(); renderPreview(); return; }
    if (t.id === 'resetCrop') { Object.assign(current.image, { x: 50, y: 50, zoom: 1 }); renderForm(); renderPreview(); return; }
    if (t.id === 'removeImg') {
      if (!confirm('Remove this card\'s art?')) return;
      try { setCard(await api('DELETE', `/api/cards/${encodeURIComponent(current.id)}/image`)); toast('Art removed'); }
      catch (err) { toast(err.message, true); }
    }
    if (t.id === 'deleteBtn') {
      if (!confirm(`Delete “${current.name}”? This can't be undone.`)) return;
      try {
        await api('DELETE', `/api/cards/${encodeURIComponent(current.id)}`);
        cards = cards.filter((c) => c.id !== current.id);
        current = null; saved = '';
        renderList(); renderPreview(); renderForm();
        toast('Card deleted');
      } catch (err) { toast(err.message, true); }
    }
  });

  async function save() {
    try {
      const out = await api('PUT', `/api/cards/${encodeURIComponent(current.id)}`, current);
      setCard(out);
      toast('Saved');
    } catch (err) { toast(err.message, true); }
  }

  // Replace a card in the list with the server's copy and make it the clean working copy.
  function setCard(card) {
    const i = cards.findIndex((c) => c.id === card.id);
    if (i >= 0) cards[i] = card; else cards.push(card);
    current = JSON.parse(JSON.stringify(card));
    saved = JSON.stringify(current);
    renderList(); renderPreview(); renderForm();
  }

  // ---------- Images ----------
  async function shrink(file) {
    if (file.type === 'image/gif' || file.type === 'image/svg+xml') return file;
    const bmp = await createImageBitmap(file).catch(() => null);
    if (!bmp || Math.max(bmp.width, bmp.height) <= MAX_SIDE) return file;
    const scale = MAX_SIDE / Math.max(bmp.width, bmp.height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const type = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
    return new Promise((r) => canvas.toBlob((b) => r(b || file), type, 0.9));
  }

  async function upload(file) {
    if (!current) return toast('Pick a card first', true);
    if (!file || !file.type.startsWith('image/')) return toast('That file isn\'t an image', true);
    if (isDirty()) await save(); // keep text edits before the server rewrites the card
    toast('Uploading…');
    try {
      const blob = await shrink(file);
      const out = await api('POST', `/api/cards/${encodeURIComponent(current.id)}/image`, blob, { 'Content-Type': blob.type || file.type });
      setCard(out);
      toast('Art uploaded — adjust the framing, then Save');
    } catch (err) { toast(err.message, true); }
  }

  $('fileInput').addEventListener('change', (e) => { upload(e.target.files[0]); e.target.value = ''; });
  const pv = document.querySelector('.preview');
  pv.addEventListener('dragover', (e) => { e.preventDefault(); pv.classList.add('dragover'); });
  pv.addEventListener('dragleave', () => pv.classList.remove('dragover'));
  pv.addEventListener('drop', (e) => { e.preventDefault(); pv.classList.remove('dragover'); upload(e.dataTransfer.files[0]); });
  window.addEventListener('paste', (e) => {
    const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith('image/'));
    if (item && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) upload(item.getAsFile());
  });

  // Drag the art inside the preview to reposition it.
  let drag = null;
  pv.addEventListener('pointerdown', (e) => {
    if (!current?.image?.version || !e.target.closest('.fg-art')) return;
    const box = e.target.closest('.fg-art').getBoundingClientRect();
    drag = { sx: e.clientX, sy: e.clientY, x: current.image.x ?? 50, y: current.image.y ?? 50, w: box.width, h: box.height };
    pv.setPointerCapture(e.pointerId);
  });
  pv.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const z = current.image.zoom || 1;
    current.image.x = Math.max(0, Math.min(100, drag.x - ((e.clientX - drag.sx) / drag.w) * 100 / z));
    current.image.y = Math.max(0, Math.min(100, drag.y - ((e.clientY - drag.sy) / drag.h) * 100 / z));
    renderPreview();
    updateDirty();
  });
  pv.addEventListener('pointerup', () => { if (drag) { drag = null; renderForm(); } });
  pv.addEventListener('wheel', (e) => {
    if (!current?.image?.version || !e.target.closest('.fg-art')) return;
    e.preventDefault();
    current.image.zoom = Math.max(1, Math.min(3, (current.image.zoom || 1) - e.deltaY * 0.001));
    renderPreview(); renderForm();
  }, { passive: false });

  // ---------- Top bar ----------
  ['search', 'filterType', 'filterColor', 'filterArt'].forEach((id) => $(id).addEventListener('input', renderList));
  $('cardList').addEventListener('click', (e) => { const it = e.target.closest('.item'); if (it) select(it.dataset.id); });
  $('galleryView').addEventListener('click', (e) => {
    const c = e.target.closest('.fg-card');
    if (c) { toggleView(false); select(c.dataset.id); }
  });
  function toggleView(on) {
    gallery = on;
    $('galleryView').hidden = !on;
    $('editorView').hidden = on;
    $('viewToggle').textContent = on ? 'Editor view' : 'Gallery view';
    renderList();
  }
  $('viewToggle').addEventListener('click', () => toggleView(!gallery));

  $('newCard').addEventListener('click', async () => {
    const name = prompt('Card name:');
    if (!name) return;
    const type = $('filterType').value || 'servant';
    const base = { name, type, color: 'colorless', cost: '', text: '' };
    if (type === 'servant') Object.assign(base, { class: 'Saber', rarity: 3, atk: 3, hp: 3, keywords: '', npName: '', npCharges: 3, npEffect: '', color: 'buster' });
    if (type === 'mystic_code') Object.assign(base, { theme: '', skills: [1, 2, 3].map(() => ({ name: '', cooldown: 3, effect: '' })) });
    try {
      const card = await api('POST', '/api/cards', base);
      cards.push(card);
      saved = ''; current = null;
      select(card.id);
      toast('Card created');
    } catch (err) { toast(err.message, true); }
  });

  window.addEventListener('beforeunload', (e) => { if (isDirty()) { e.preventDefault(); e.returnValue = ''; } });
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); if (current) save(); }
  });

  // ---------- Start ----------
  (async function init() {
    try {
      status = await (await fetch('/api/status')).json();
      cards = await (await fetch('/api/cards')).json();
    } catch (err) { return toast('Could not load cards: ' + err.message, true); }
    renderList();
    const fromHash = decodeURIComponent(location.hash.slice(1));
    select(byId(fromHash) ? fromHash : cards[0]?.id);
  })();
})();
