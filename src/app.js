(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const all = (selector) => [...document.querySelectorAll(selector)];
  const radians = Math.PI / 180;
  const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));
  const mix = (a, b, w) => a + (b - a) * w;
  const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const touch = matchMedia('(pointer: coarse)').matches;
  const canvas = $('sky');
  const pointers = new Map();
  const icons = {
    orbit:
      '<circle cx="12" cy="12" r="3"/><ellipse cx="12" cy="12" rx="11" ry="6" transform="rotate(-40 12 12)"/><circle cx="20.5" cy="6" r="1.5" fill="currentColor"/>',
    camera:
      'M3 6h4l2-3h6l2 3h4q1 0 1 2v10q0 2-2 2H4q-2 0-2-2V8q0-2 1-2ZM16.5 13a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0Z',
    expand: 'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
    shrink: 'M9 3v6H3m12-6v6h6m0 6h-6v6m-6 0v-6H3',
    plus: 'M4 12h16M12 4v16',
    minus: 'M4 12h16',
    prev: 'm15 5-7 7 7 7',
    next: 'm9 5 7 7-7 7',
    arrow: 'M3 12h18m-7-7 7 7-7 7',
    back: 'M21 12H3m7-7-7 7 7 7',
    moon: 'M20.5 14A9 9 0 0 1 10 3.5a8.8 8.8 0 1 0 10.5 10.5Z',
    sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM12 1v2m0 18v2M1 12h2m18 0h2M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2',
    close: 'M5 5l14 14M5 19 19 5',
    locate: 'M4 12a8 8 0 1 1 16 0 8 8 0 1 1-16 0ZM12 1v5m0 12v5M1 12h5m12 0h5M11 12h2',
    pause: 'M8 5v14M16 5v14',
    start: 'M6 4v16l13-8Z',
    save: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
    reset: 'M4 6v6h6M4 12a8 8 0 1 1 3 6',
    hide: 'M2 12Q12-2 22 12 12 26 2 12ZM16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0Z',
  };
  const icon = (key) =>
    '<svg aria-hidden="true" viewBox="0 0 24 24">' +
    (icons[key].startsWith('<') ? icons[key] : '<path d="' + icons[key] + '"/>') +
    '</svg>';
  all('[data-icon]').forEach((el) => el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon)));

  let lang = 0;
  try {
    lang = Number(localStorage.getItem('tidal-language')) === 1 ? 1 : 0;
  } catch {}
  const text = (key) => copy[key][lang];
  const slideFromURL = () =>
    worlds.findIndex((w) => location.hash.slice(1).toLowerCase() === w.name.toLowerCase());
  let index = Math.max(0, slideFromURL());
  let site = 0,
    page = 'overview',
    phase = 0,
    audio = false;
  let renderer,
    lastFrame,
    pixels,
    timer = 0,
    elapsed = 0,
    travel = null;
  let hoverAt = -1,
    shownHint = false;
  let auto = false,
    paused = reduced,
    customView = false,
    dragging = false,
    lastPinch = 0;
  const view = { world: index, t: 0, zoom: 1, phase: 0, transit: 0, mx: 0, my: 0 };
  const target = { mx: 0, my: 0, zoom: 1 };
  const thumbnails = [];
  const bars = all('#meter i');
  const count = (n) => String(n).padStart(2, '0');

  function toast(msg) {
    const b = $('toast');
    b.textContent = msg;
    b.getAnimations().forEach((a) => a.cancel());
    b.animate(
      [{ opacity: 0 }, { opacity: 1, offset: 0.1 }, { opacity: 1, offset: 0.78 }, { opacity: 0 }],
      { duration: 2200 },
    );
  }
  function label(button, key) {
    button.title = text(key);
    button.setAttribute('aria-label', text(key));
  }
  function translate() {
    document.documentElement.lang = lang ? 'en' : 'zh-CN';
    $('lang').textContent = lang ? '中' : 'EN';
    $('guide').textContent = text(touch ? 'pinch' : 'drag');
    all('[data-copy]').forEach((el) => (el.textContent = text(el.dataset.copy)));
    all('[data-label]').forEach((el) => label(el, el.dataset.label));
    const rows = lang
      ? [
          ['Rotate / zoom', 'Drag / wheel or pinch'],
          ['Planets', '← →  ·  1 – 5'],
          ['Phase / photo mode', 'L  ·  P'],
          ['Pause motion / tour', 'Space  ·  A'],
          ['Sound / fullscreen', 'S  ·  F'],
          ['Map / back', 'M  ·  Esc'],
        ]
      : [
          ['旋转 / 缩放', '拖动 / 滚轮或双指缩放'],
          ['切换星球', '← →  ·  1 – 5'],
          ['背光 / 摄影', 'L  ·  P'],
          ['暂停动态 / 巡航', '空格  ·  A'],
          ['声音 / 全屏', 'S  ·  F'],
          ['星图 / 返回', 'M  ·  Esc'],
        ];
    $('shortcuts').innerHTML = rows
      .map(([k, v]) => '<div><dt>' + k + '</dt><dd>' + v + '</dd></div>')
      .join('');
    updateLabels();
    updateWorld();
  }
  function updateLabels() {
    $('sound-label').textContent = text(audio ? 'soundOn' : 'soundOff');
    $('sound').setAttribute('aria-pressed', audio);
    $('cruise').setAttribute('aria-pressed', auto);
    $('cruise').querySelector('span').textContent = text(auto ? 'stop' : 'tour');
    $('play').setAttribute('d', auto ? 'M15 14h2v10h-2zM21 14h2v10h-2z' : 'M16 13.5 24 19l-8 5.5Z');
    $('freeze').innerHTML = icon(paused ? 'start' : 'pause');
    label($('freeze'), paused ? 'resume' : 'freeze');
    for (const el of [$('phase'), $('studio-light')]) {
      el.innerHTML = icon(phase ? 'sun' : 'moon');
      el.setAttribute('aria-pressed', !!phase);
    }
  }
  function updateWorld() {
    const w = worlds[index];
    document.title = w.name + ' — Tidal Archive';
    document.documentElement.style.setProperty('--accent', w.accent);
    $('kind').textContent = w.kind[lang];
    $('name').textContent = w.name;
    $('intro').textContent = w.intro[lang];
    $('num').textContent = count(index + 1);
    all('.thumb').forEach((b) => b.setAttribute('aria-current', Number(b.dataset.id) === index));
    if (page === 'record') showPage();
  }
  function populateNav() {
    const orbit = $('orbit-map');
    orbit.innerHTML = '<div class="sun"></div>';
    // Fixed points in the system diagram keep labels separated at small widths.
    const positions = [
      [64, 43],
      [30, 69],
      [74, 73],
      [23, 21],
      [91, 24],
    ];
    worlds.forEach((w, i) => {
      const oval = document.createElement('i');
      oval.className = 'orbit';
      const [x, y] = positions[i];
      const width = 2 * Math.hypot(x - 50, y - 50);
      oval.style.setProperty('--w', width + '%');
      oval.style.setProperty('--h', width + '%');
      orbit.prepend(oval);
      for (const host of [orbit, $('rail')]) {
        const b = document.createElement('button');
        b.className = 'thumb';
        b.dataset.id = i;
        b.innerHTML = '<img alt="" draggable="false"><span>' + w.name + '</span>';
        b.firstChild.src = thumbnails[i];
        if (host === orbit) {
          b.style.left = x + '%';
          b.style.top = y + '%';
        }
        b.onclick = () => {
          if ($('sheet').open) $('sheet').close();
          stopTour();
          navigate(i);
        };
        host.append(b);
      }
    });
  }

  function showPanel(which) {
    stopTour();
    $('about').hidden = which !== 'about';
    $('map').hidden = which !== 'map';
    $('sheet').setAttribute('aria-label', text(which === 'map' ? 'mapTitle' : 'title'));
    $('sheet').showModal();
    Sound.cue('mark');
  }
  function showPage() {
    const w = worlds[index],
      s = w.sites[site];
    $('record-label').textContent = w.name + '　/　' + (lang ? 'FIELD NOTES' : '观测手记');
    $('site').textContent = s[2 + lang];
    $('reading').textContent = s[4 + lang];
    $('coordinates').textContent =
      Math.abs(s[1]).toFixed(1) +
      '° ' +
      (s[1] >= 0 ? 'N' : 'S') +
      '　' +
      Math.abs(s[0]).toFixed(1) +
      '° ' +
      (s[0] >= 0 ? 'E' : 'W');
    $('page').textContent = count(site + 1) + ' / ' + count(w.sites.length);
    $('pins').replaceChildren();
    w.sites.forEach((point, i) => {
      const pin = document.createElement('button');
      pin.className = 'pin' + (site === i ? ' selected' : '');
      pin.title = point[2 + lang];
      pin.setAttribute('aria-label', pin.title);
      pin.onclick = () => focus(i);
      $('pins').appendChild(pin);
    });
  }
  function screen(next) {
    page = next;
    document.body.classList.toggle('in-record', page === 'record');
    $('studio').hidden = page !== 'studio';
    $('ui').hidden = page === 'studio';
    $('pins').hidden = $('record').hidden = page !== 'record';
    $('overview').hidden = page !== 'overview';
    if (page !== 'overview') stopTour();
    if (page === 'record' && travel) {
      travel = null;
      view.transit = 0;
    }
  }
  function focus(i) {
    const w = worlds[index];
    site = (i + w.sites.length) % w.sites.length;
    const point = w.sites[site];
    screen('record');
    showPage();
    target.spin = point[0] * radians;
    target.latitude = point[1] * radians;
    target.zoom = index === 3 ? 1.45 : 1.23;
    customView = true;
    Sound.cue('mark');
  }
  function home(initial = false) {
    const w = worlds[index];
    Object.assign(target, { zoom: 1, tilt: w.tilt, spin: w.spin, latitude: w.latitude });
    if (initial) Object.assign(view, target);
    phase = 0;
    customView = false;
    updateLabels();
  }
  function overview() {
    screen('overview');
    home();
    Sound.cue('close');
  }
  function studio() {
    travel = null;
    view.transit = 0;
    if (page === 'studio') {
      overview();
      return;
    }
    screen('studio');
    customView = true;
    target.zoom = 1;
    updateLabels();
    toast(text(touch ? 'pinch' : 'drag'));
  }
  function toggleClean() {
    $('studio').hidden = !$('studio').hidden;
    if ($('studio').hidden) toast(text('restore'));
  }

  function switchNow(i) {
    index = view.world = i;
    view.t = 0;
    home(true);
    updateWorld();
    Sound.world(i);
    try {
      history.replaceState(null, '', '#' + worlds[i].name.toLowerCase());
    } catch {}
  }
  function navigate(i) {
    i = (i + worlds.length) % worlds.length;
    screen('overview');
    timer = 0;
    if (i === index || reduced) {
      travel = null;
      view.transit = 0;
      switchNow(i);
      return;
    }
    travel = { to: i, at: 0, changed: false };
    Sound.cue('jump');
    $('warp').animate([{ opacity: 0 }, { opacity: 0.18 }, { opacity: 0 }], { duration: 850 });
  }
  function turn(step) {
    stopTour();
    if (page === 'record') focus(site + step);
    else navigate((travel?.to ?? index) + step);
  }
  function stopTour() {
    if (!auto) return;
    auto = false;
    timer = 0;
    $('progress').style.strokeDashoffset = '1';
    updateLabels();
  }
  function toggleTour() {
    if (auto) {
      stopTour();
      return;
    }
    if (page !== 'overview') overview();
    auto = true;
    timer = 0;
    paused = false;
    customView = false;
    updateLabels();
  }
  function togglePhase() {
    phase = 1 - phase;
    updateLabels();
    Sound.cue('mark');
  }
  function toggleAudio() {
    audio = !audio;
    Sound.enable(audio);
    updateLabels();
    if (!audio) bars.forEach((b) => (b.style.transform = ''));
  }
  function freeze() {
    stopTour();
    paused = !paused;
    updateLabels();
    if (page !== 'studio') toast(text(paused ? 'resume' : 'freeze') + '  ·  Space');
  }
  function zoom(factor) {
    target.zoom = clamp(target.zoom * factor, 0.59, page === 'overview' ? 1.6 : 3.3);
    stopTour();
  }
  async function fullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      $('expand').hidden = true;
    }
  }

  // The same camera drives the live canvas, the points of interest, and exports.
  function layout(width, height) {
    const portrait = width <= height;
    const gas = view.world === 3;
    const clean = page === 'studio';
    const x = clean || portrait ? 0.5 : page === 'record' ? 0.695 : 0.654;
    const y = clean ? 0.5 : portrait ? 0.311 : 0.458;
    let r;
    if (clean) {
      r = Math.min(height * 0.389, width * (gas ? 0.196 : 0.39));
    } else if (portrait) {
      r = Math.min(height * 0.203, width * (gas ? 0.205 : 0.385));
      if (gas) r = Math.min(height * 0.185, width * 0.207);
    } else {
      r = gas ? Math.min(height * 0.254, width * 0.138) : Math.min(height * 0.365, width * 0.236);
    }
    return { x, y, radius: r * view.zoom };
  }
  function placePins() {
    const { width, height } = canvas;
    worlds[index].sites.forEach(([lon, lat], i) => {
      const pin = $('pins').children[i];
      const a = lon * radians - view.spin,
        b = lat * radians;
      const x = Math.cos(b) * Math.sin(a),
        y = Math.sin(b),
        z = Math.cos(b) * Math.cos(a);
      const v = y * Math.cos(view.latitude) - z * Math.sin(view.latitude);
      const depth = y * Math.sin(view.latitude) + z * Math.cos(view.latitude);
      const u = x * Math.cos(view.tilt) - v * Math.sin(view.tilt);
      const w = x * Math.sin(view.tilt) + v * Math.cos(view.tilt);
      const left = view.x + (u * view.radius) / width,
        top = view.y - (w * view.radius) / height;
      pin.hidden =
        depth < 0.075 ||
        left < 0.03 ||
        left > 0.96 ||
        top < 0.12 ||
        top > 0.9 ||
        (width <= height ? top > 0.51 : left < 0.42);
      pin.style.left = left * 100 + '%';
      pin.style.top = top * 100 + '%';
    });
  }
  function resize() {
    pixels = Math.min(devicePixelRatio || 1, 2, 2400 / innerWidth, 1536 / innerHeight);
    canvas.width = Math.round(innerWidth * pixels);
    canvas.height = Math.round(innerHeight * pixels);
  }
  function exportFrame() {
    const w = canvas.width,
      h = canvas.height;
    const scale = Math.min(3840, renderer.maxSize) / Math.max(w, h);
    const fileName = 'Tidal-Archive-' + worlds[index].name + '.png';
    try {
      $('save').disabled = true;
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
      renderer.draw({ ...view, ...layout(canvas.width, canvas.height) });
      canvas.toBlob((blob) => {
        $('save').disabled = false;
        if (!blob) {
          toast(text('failed'));
          return;
        }
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = fileName;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
        toast(text('saved'));
      }, 'image/png');
      Sound.cue('photo');
    } catch {
      $('save').disabled = false;
      toast(text('failed'));
    } finally {
      resize();
      renderer.draw({ ...view, ...layout(canvas.width, canvas.height) });
    }
  }

  function tick(now) {
    const dt = Math.min(0.08, (now - (lastFrame ?? now)) * 0.001);
    lastFrame = now;
    elapsed += dt;
    if (auto && !travel) {
      timer += dt;
      $('progress').style.strokeDashoffset = 1 - timer / 12;
      if (timer >= 12) navigate(index + 1);
    }
    if (!paused && !$('sheet').open) {
      view.t += dt;
      if (!customView && !pointers.size) {
        target.spin += dt * (auto ? 0.047 : 0.015);
        if (auto) target.latitude = worlds[index].latitude + 0.21 * Math.sin(timer * 0.41);
      }
    }
    const weight = reduced ? 1 : 1 - Math.exp(-dt * (dragging ? 29 : 6.9));
    view.spin += angle(target.spin - view.spin) * weight;
    for (const k of ['latitude', 'zoom', 'tilt', 'mx', 'my']) view[k] = mix(view[k], target[k], weight);
    view.phase = mix(view.phase, phase, weight * 0.7);
    if (travel) {
      travel.at += dt / 0.86;
      if (travel.at >= 0.5 && !travel.changed) {
        travel.changed = true;
        switchNow(travel.to);
      }
      view.transit = Math.sin(Math.min(travel.at, 1) * Math.PI) ** 2;
      if (travel.at >= 1) {
        travel = null;
        view.transit = 0;
      }
    }
    const camera = layout(canvas.width, canvas.height);
    if (view.radius && !travel) {
      view.x = mix(view.x, camera.x, weight);
      view.y = mix(view.y, camera.y, weight);
    } else {
      view.x = camera.x;
      view.y = camera.y;
    }
    view.radius = camera.radius;
    view.radius *= 1 - 0.37 * view.transit;
    if (page === 'record') placePins();
    const hint = $('guide');
    const hover = hoverAt >= 0 && elapsed - hoverAt > 0.48 && elapsed - hoverAt < 3.7;
    if (hover && !shownHint && !auto && !customView && !travel && view.zoom < 1.04) {
      hint.style.left = view.x * 100 + '%';
      hint.style.top = (view.y + view.radius / canvas.height + 0.018) * 100 + '%';
      hint.classList.add('visible');
    } else hint.classList.remove('visible');
    renderer.draw(view);
    const range = page === 'overview' ? 1.6 : 3.3;
    $('notch').style.top = 100 * (1 - (view.zoom - 0.59) / (range - 0.59)) + '%';
    if (audio) {
      const level = Sound.level();
      bars.forEach(
        (b, i) =>
          (b.style.transform =
            'scaleY(' + (0.18 + level * 0.8 * Math.abs(Math.sin(elapsed * 4 + i * 2.44))) + ')'),
      );
    }
    requestAnimationFrame(tick);
  }

  function pinchWidth() {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  }
  function connect() {
    $('expand').hidden = !document.fullscreenEnabled;
    $('expand').onclick = fullscreen;
    document.addEventListener('fullscreenchange', () => {
      $('expand').innerHTML = icon(document.fullscreenElement ? 'shrink' : 'expand');
    });
    $('lang').onclick = () => {
      lang = 1 - lang;
      try {
        localStorage.setItem('tidal-language', String(lang));
      } catch {}
      translate();
    };
    $('sound').onclick = toggleAudio;
    $('atlas').onclick = () => showPanel('map');
    $('brand').onclick = () => showPanel('about');
    $('close').onclick = () => $('sheet').close();
    $('sheet').onclick = (e) => {
      if (e.target === $('sheet')) $('sheet').close();
    };
    $('sheet').onclose = () => Sound.cue('close');
    $('photo').onclick = studio;
    $('clean').onclick = toggleClean;
    $('freeze').onclick = freeze;
    $('save').onclick = exportFrame;
    $('reset').onclick = () => {
      home();
      customView = true;
    };
    $('exit').onclick = overview;
    $('phase').onclick = $('studio-light').onclick = togglePhase;
    $('prev').onclick = () => turn(-1);
    $('next').onclick = () => turn(1);
    $('cruise').onclick = toggleTour;
    $('explore').onclick = () => focus(0);
    $('back').onclick = overview;
    $('prev-site').onclick = () => focus(site - 1);
    $('next-site').onclick = () => focus(site + 1);
    $('locate').onclick = () => focus(site);
    for (const b of all('[data-step]')) b.onclick = () => zoom(1.22 ** Number(b.dataset.step));

    window.addEventListener('keydown', (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.repeat) return;
      if ($('sheet').open) {
        if (e.code === 'KeyM') $('sheet').close();
        return;
      }
      if (e.code === 'Space' && e.target.tagName === 'BUTTON' && e.target.matches(':focus-visible'))
        return;
      if (e.code === 'Escape') {
        if (page === 'studio' && $('studio').hidden) $('studio').hidden = false;
        else if (page !== 'overview') overview();
        else stopTour();
        return;
      }
      const actions = {
        ArrowLeft: () => turn(-1),
        ArrowRight: () => turn(1),
        KeyM: () => showPanel('map'),
        KeyP: studio,
        KeyL: togglePhase,
        KeyF: fullscreen,
        KeyS: toggleAudio,
        KeyA: toggleTour,
        Space: freeze,
        Equal: () => zoom(1.2),
        Minus: () => zoom(1 / 1.2),
        KeyH: () => {
          if (page !== 'studio') studio();
          toggleClean();
        },
        KeyR: () => (page === 'record' ? focus(site) : home()),
      };
      if (actions[e.code]) {
        e.preventDefault();
        actions[e.code]();
      }
      if (/^Digit[1-5]$/.test(e.code)) {
        stopTour();
        navigate(Number(e.code.slice(-1)) - 1);
      }
    });
    canvas.onpointerdown = (e) => {
      if (e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) lastPinch = pinchWidth();
      dragging = pointers.size > 1;
    };
    canvas.onpointermove = (e) => {
      if (!reduced && !paused) {
        target.mx = e.clientX / innerWidth - 0.5;
        target.my = e.clientY / innerHeight - 0.5;
      }
      if (!touch && !shownHint) {
        const dx = e.clientX / innerWidth - view.x,
          dy = e.clientY / innerHeight - view.y;
        const over = Math.hypot(dx * canvas.width, dy * canvas.height) < view.radius;
        if (over && hoverAt < 0) hoverAt = elapsed;
        if (!over) hoverAt = -1;
      }
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      const dx = e.clientX - prev.x,
        dy = e.clientY - prev.y;
      if (!dragging && Math.hypot(dx, dy) < 2) return;
      dragging = shownHint = true;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size >= 2) {
        const w = pinchWidth();
        if (w && lastPinch) zoom(w / lastPinch);
        lastPinch = w;
      } else {
        stopTour();
        const scale = pixels / Math.max(40, view.radius);
        target.spin -= dx * scale;
        target.latitude = clamp(target.latitude + dy * scale, -1.45, 1.45);
        customView = true;
      }
    };
    canvas.onpointerup = (e) => {
      if (!dragging && page === 'studio' && $('studio').hidden) $('studio').hidden = false;
      pointers.delete(e.pointerId);
      if (!pointers.size) dragging = false;
    };
    canvas.onpointercancel = canvas.onlostpointercapture = (e) => {
      pointers.delete(e.pointerId);
      if (!pointers.size) dragging = false;
    };
    canvas.onwheel = (e) => {
      e.preventDefault();
      zoom(Math.exp(-clamp(e.deltaY, -120, 120) * 0.0019));
    };
    canvas.ondblclick = () => {
      if (page === 'record') focus(site);
      else home();
    };
    window.addEventListener('resize', () => {
      resize();
      view.radius = 0;
    });
    window.addEventListener('hashchange', () => {
      const i = slideFromURL();
      if (i >= 0) {
        stopTour();
        navigate(i);
      }
    });
    canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => location.reload());
  }

  async function start() {
    renderer = await Space.create(canvas);
    // Render navigation portraits with the same shader, without the star field.
    canvas.width = canvas.height = 192;
    const tmp = document.createElement('canvas');
    tmp.width = tmp.height = 192;
    const c = tmp.getContext('2d');
    worlds.forEach((w, i) => {
      renderer.draw({ ...w, world: i, x: 0.5, y: 0.5, radius: i === 3 ? 40 : 69, preview: true });
      c.drawImage(canvas, 0, 0);
      c.globalCompositeOperation = 'destination-in';
      const mask = c.createRadialGradient(96, 96, 62, 96, 96, 98);
      mask.addColorStop(0, '#fff');
      mask.addColorStop(0.73, '#fff9');
      mask.addColorStop(1, '#fff0');
      c.fillStyle = mask;
      c.fillRect(0, 0, 192, 192);
      c.globalCompositeOperation = 'source-over';
      thumbnails.push(tmp.toDataURL());
    });
    resize();
    home(true);
    Sound.world(index);
    populateNav();
    translate();
    connect();
    tick(performance.now());
    $('ui').hidden = false;
    $('loading').style.opacity = 0;
    setTimeout(() => ($('loading').hidden = true), 450);
  }
  start().catch((error) => {
    console.error(error);
    $('loading').querySelector('.spinner').hidden = true;
    $('status').textContent = error.message.includes('WebGL')
      ? text('noGL')
      : lang
        ? 'Unable to load. Use a local web server or the standalone edition.'
        : '资源加载失败，请使用本地服务器或单文件离线版。';
  });
})();
