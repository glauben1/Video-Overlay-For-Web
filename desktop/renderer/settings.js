(() => {
  'use strict';
  const api = window.settingsApi;
  const $ = (s) => document.querySelector(s);
  const inputs = [...document.querySelectorAll('[data-key]')];
  let state = null;
  let displayKey = '';

  // ---- user input -> main process (applies instantly on every change) ----
  for (const el of inputs) {
    const key = el.dataset.key;
    const evt = el.type === 'checkbox' ? 'change' : 'input';
    el.addEventListener(evt, () => {
      let v;
      if (el.type === 'checkbox') v = el.checked;
      else if (el.type === 'range') v = Number(el.value) / (Number(el.dataset.scale) || 1);
      else {
        if (el.value.trim() === '') return; // user is mid-edit
        v = Number(el.value);
        if (!Number.isFinite(v)) return;
      }
      api.patch({ [key]: v });
    });
    // When leaving a field, show the value the app actually applied (clamped / aspect-locked).
    el.addEventListener('blur', () => state && render(state));
  }

  $('#fitBtn').addEventListener('click', () => api.fitVideo());
  $('#moveBtn').addEventListener('click', () => api.moveToDisplay(Number($('#displaySel').value)));
  $('#closeBtn').addEventListener('click', () => api.close());
  $('#quitBtn').addEventListener('click', () => api.quit());

  let resetTimer = null;
  $('#resetBtn').addEventListener('click', (e) => {
    const b = e.currentTarget;
    if (!b.classList.contains('confirm')) {
      b.classList.add('confirm');
      b.textContent = 'Click again to reset';
      resetTimer = setTimeout(() => { b.classList.remove('confirm'); b.textContent = 'Reset settings'; }, 3000);
      return;
    }
    clearTimeout(resetTimer);
    b.classList.remove('confirm');
    b.textContent = 'Reset settings';
    api.reset();
  });

  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') api.close(); });

  // ---- main process -> UI ----
  function chip(el, text, cls) {
    el.textContent = text;
    el.className = 'chip' + (cls ? ' ' + cls : '');
  }

  function render(st) {
    state = st;
    const s = st.settings;

    for (const el of inputs) {
      const v = s[el.dataset.key];
      if (el.type === 'checkbox') el.checked = !!v;
      else if (el === document.activeElement) continue; // don't fight the user's typing
      else if (el.type === 'range') el.value = String(Math.round(v * (Number(el.dataset.scale) || 1)));
      else el.value = String(Math.round(v));
    }
    $('#opacityVal').textContent = Math.round(s.opacity * 100) + '%';
    $('#volumeVal').textContent = Math.round(s.volume * 100) + '%';
    $('#ambientIntensityVal').textContent = Math.round(s.ambientIntensity * 100) + '%';
    $('#ambientSizeVal').textContent = Math.round(s.ambientSize * 100) + '%';
    for (const id of ['#rowAmbI', '#rowAmbS']) {
      $(id).classList.toggle('off', !s.ambient);
      $(id).querySelector('input').disabled = !s.ambient;
    }
    $('#rowClick').classList.toggle('on', s.clickThrough);

    const { sourceConnected, streaming, videoAspect } = st.status;
    if (streaming) chip($('#chipChrome'), 'Chrome: connected', 'ok');
    else if (sourceConnected) chip($('#chipChrome'), 'Chrome: connecting', 'warn');
    else chip($('#chipChrome'), 'Chrome: not connected');
    chip($('#chipStream'), streaming ? 'Video playing' : 'No video', streaming ? 'ok' : '');
    $('#fitBtn').disabled = !videoAspect;

    const key = JSON.stringify(st.displays.map((d) => [d.id, d.label]));
    if (key !== displayKey) {
      displayKey = key;
      const sel = $('#displaySel');
      sel.textContent = '';
      for (const d of st.displays) {
        const o = document.createElement('option');
        o.value = String(d.id);
        o.textContent = d.label;
        sel.appendChild(o);
      }
    }

    const errs = $('#errors');
    const msgs = [...st.errors];
    if (st.saveError) msgs.push('Settings could not be saved: ' + st.saveError);
    errs.hidden = msgs.length === 0;
    errs.textContent = '';
    for (const m of msgs) {
      const p = document.createElement('p');
      p.textContent = m;
      errs.appendChild(p);
    }

    const ul = $('#hotkeys');
    ul.textContent = '';
    for (const h of st.hotkeys) {
      const li = document.createElement('li');
      if (!h.ok) li.className = 'bad';
      const k = document.createElement('kbd');
      k.textContent = h.accelerator.replace('Control', 'Ctrl');
      const t = document.createElement('span');
      t.textContent = h.label + (h.ok ? '' : ' (unavailable)');
      li.append(k, t);
      ul.appendChild(li);
    }
  }

  api.onState(render);
  api.getState().then((st) => st && render(st));
})();
