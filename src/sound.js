// Tidal Archive — an adaptive score for five worlds.
// Everything, including the stereo impulse response, is synthesized locally.
const Sound = (() => {
  'use strict';

  // Each voicing contains a bass note, four inner voices and a melodic color.
  // Pitches are MIDI numbers. Bar lengths are in seconds.
  const worlds = [
    {
      // Ocean: D major, rolling ninths and luminous plucked strings.
      bar: 7.2,
      tone: 'silk',
      register: 12,
      motif: 0,
      cutoff: 2400,
      air: [610, 1250, 0.049],
      chords: [
        [38, 45, 54, 57, 62, 64],
        [35, 42, 50, 54, 57, 62],
        [31, 43, 50, 54, 59, 62],
        [33, 45, 52, 57, 61, 64],
        [42, 49, 54, 57, 62, 66],
        [40, 47, 54, 55, 59, 62],
        [31, 43, 50, 55, 59, 62],
        [33, 45, 52, 57, 62, 64],
      ],
    },
    {
      // Fissures: low B pedal, close intervals and distant double pulses.
      bar: 6.6,
      tone: 'brass',
      register: 0,
      motif: 3,
      cutoff: 1080,
      air: [135, 355, 0.084],
      chords: [
        [35, 42, 47, 50, 54, 59],
        [35, 42, 48, 52, 55, 59],
        [31, 43, 47, 50, 54, 59],
        [30, 42, 49, 52, 59, 61],
        [35, 42, 47, 50, 54, 61],
        [38, 45, 50, 54, 59, 62],
        [40, 47, 50, 55, 59, 64],
        [36, 43, 48, 52, 55, 59],
      ],
    },
    {
      // Ice: A Lydian, weightless glass harmonics in the upper register.
      bar: 8.1,
      tone: 'veil',
      register: 12,
      motif: 4,
      cutoff: 3400,
      air: [1080, 2600, 0.026],
      chords: [
        [33, 45, 52, 56, 61, 63],
        [35, 42, 51, 54, 59, 66],
        [40, 47, 52, 56, 61, 66],
        [37, 44, 52, 59, 61, 64],
        [33, 45, 52, 56, 59, 64],
        [32, 44, 51, 54, 59, 63],
        [30, 42, 49, 52, 57, 61],
        [40, 47, 54, 56, 59, 64],
      ],
    },
    {
      // Rings: wide C-major chorales and a slow rising horn.
      bar: 9.4,
      tone: 'brass',
      register: 0,
      motif: 2,
      cutoff: 1840,
      air: [265, 730, 0.054],
      chords: [
        [36, 43, 52, 55, 60, 64],
        [33, 45, 52, 55, 60, 64],
        [29, 41, 48, 52, 57, 60],
        [31, 43, 50, 55, 59, 62],
        [40, 47, 52, 55, 60, 64],
        [29, 41, 48, 55, 57, 60],
        [38, 45, 50, 53, 57, 62],
        [31, 43, 50, 55, 60, 62],
      ],
    },
    {
      // Night sea: E minor, submerged vocal swells and tiny points of light.
      bar: 8.6,
      tone: 'veil',
      register: 12,
      motif: 1,
      cutoff: 1480,
      air: [405, 840, 0.044],
      chords: [
        [40, 47, 50, 55, 59, 62],
        [36, 43, 52, 55, 59, 64],
        [31, 43, 50, 54, 59, 62],
        [38, 45, 52, 54, 57, 62],
        [33, 45, 52, 55, 60, 64],
        [35, 42, 50, 54, 57, 62],
        [36, 43, 50, 52, 55, 59],
        [33, 45, 52, 55, 59, 64],
      ],
    },
  ];

  // The eleven melodic cells and eight chords run on different cycles.
  // A pair addresses a sixteenth-note position and an index in the voicing.
  const cells = [
    [
      [1, 3],
      [4, 4],
      [6, 5],
      [11, 2],
    ],
    [
      [2, 4],
      [8, 3],
      [10, 2],
    ],
    [
      [0, 1],
      [4, 2],
      [6, 3],
      [9, 4],
      [12, 5],
    ],
    [
      [3, 2],
      [6, 4],
      [12, 3],
    ],
    [
      [1, 5],
      [5, 3],
      [7, 4],
      [13, 2],
    ],
    [
      [5, 4],
      [11, 3],
    ],
    [
      [1, 2],
      [3, 3],
      [7, 5],
      [10, 4],
    ],
    [
      [2, 3],
      [7, 2],
      [9, 1],
      [14, 3],
    ],
    [
      [0, 4],
      [3, 5],
      [9, 3],
    ],
    [
      [4, 2],
      [6, 4],
      [10, 3],
      [13, 5],
    ],
    [[6, 3]],
  ];

  const pitch = (midi) => 440 * 2 ** ((midi - 69) / 12);
  const random = (a, b) => a + Math.random() * (b - a);
  let ctx, master, mix, meter, samples, space, echoes, noise, waves, ui;
  let selected = 0,
    enabled = false,
    scene = null,
    clock,
    sleep;
  let reading = 0,
    lastRead = -1;

  function gain(to, value = 1) {
    const node = ctx.createGain();
    node.gain.value = value;
    node.connect(to);
    return node;
  }

  function filter(to, type, frequency, q = 0.58) {
    const node = ctx.createBiquadFilter();
    node.type = type;
    node.frequency.value = frequency;
    node.Q.value = q;
    if (to) node.connect(to);
    return node;
  }

  function pan(to, x) {
    if (!ctx.createStereoPanner) return to;
    const node = ctx.createStereoPanner();
    node.pan.value = x;
    node.connect(to);
    return node;
  }

  // A silent predelay keeps the attack clear. The two tails are independent.
  function makeSpace() {
    const sr = ctx.sampleRate;
    const impulse = ctx.createBuffer(2, Math.floor(sr * 3.8), sr);
    const decay = Math.exp(-1.75 / sr);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      let amplitude = Math.sqrt(11 / sr);
      for (let k = Math.floor(sr * 0.046); k < data.length; k++) {
        data[k] = random(-1, 1) * amplitude;
        amplitude *= decay;
      }
      data[Math.floor(sr * (0.079 + ch * 0.013))] += 0.17;
    }
    const room = ctx.createConvolver();
    room.normalize = false;
    room.buffer = impulse;
    room.connect(filter(mix, 'lowpass', 4300));
    return filter(room, 'highpass', 135);
  }

  function makeEchoes() {
    const input = filter(null, 'lowpass', 2450);
    for (const side of [-1, 1]) {
      const delay = ctx.createDelay(2);
      delay.delayTime.value = side < 0 ? 0.54 : 0.81;
      input.connect(delay);
      delay.connect(gain(pan(mix, side * 0.78), 0.26));
      delay.connect(gain(delay, 0.29));
      delay.connect(gain(space, 0.19));
    }
    return input;
  }

  function wave(...partials) {
    const real = new Float32Array(partials.length + 1);
    return ctx.createPeriodicWave(real, Float32Array.of(0, ...partials));
  }

  function setup() {
    meter = ctx.createAnalyser();
    meter.fftSize = 512;
    samples = new Float32Array(meter.fftSize);
    meter.connect(ctx.destination);
    master = gain(meter, 0);
    mix = ctx.createDynamicsCompressor();
    mix.threshold.value = -13;
    mix.knee.value = 8;
    mix.ratio.value = 4;
    mix.attack.value = 0.009;
    mix.release.value = 0.33;
    mix.connect(master);
    space = makeSpace();
    echoes = makeEchoes();
    ui = gain(mix);
    ui.connect(gain(space, 0.39));
    waves = {
      silk: wave(1, 0.41, 0.24, 0.16, 0.086, 0.067, 0.03, 0.016),
      brass: wave(1, 0.63, 0.46, 0.23, 0.17, 0.09, 0.05, 0.036),
      veil: wave(1, 0.12, 0.21, 0.045, 0.051, 0.009),
      bass: wave(1, 0.36, 0.13, 0.058),
      harp: wave(1, 0.23, 0.09, 0.044, 0.056),
    };
    noise = ctx.createBuffer(1, 79597, 24000);
    const data = noise.getChannelData(0);
    for (let k = 0; k < data.length; k++) data[k] = random(-1, 1);
  }

  // All sources have an explicit lifetime. Keep future notes with their
  // scene so rapid navigation can retire them before their scheduled onset.
  function play(source, to, start, end, owner, offset = 0) {
    source.connect(to);
    if (owner) {
      owner.voices.add(source);
      source.onended = () => owner.voices.delete(source);
    }
    if (offset) source.start(start, offset);
    else source.start(start);
    source.stop(end);
    return source;
  }

  function tone(owner, to, timbre, hz, t, d) {
    const osc = ctx.createOscillator();
    if (timbre) osc.setPeriodicWave(waves[timbre]);
    osc.frequency.setValueAtTime(hz, t);
    return play(osc, to, t, t + d + 0.025, owner);
  }

  function swell(to, t, d, level, rise, sustain = false) {
    const node = gain(to, 0);
    const a = node.gain;
    a.setValueAtTime(0, t);
    a.linearRampToValueAtTime(level, t + rise);
    a.linearRampToValueAtTime(level * 0.69, t + d * 0.68);
    // The strings carry through the next chord's attack.
    if (sustain) a.linearRampToValueAtTime(level * 0.1, t + d * 0.93);
    a.exponentialRampToValueAtTime(0.00002, t + d);
    return node;
  }

  function wash(owner, to, t, d, from, toHz, level, attack) {
    const volume = swell(to, t, d, level, attack);
    const band = filter(volume, 'bandpass', from, 0.78);
    band.frequency.setValueAtTime(from, t);
    band.frequency.exponentialRampToValueAtTime(toHz, t + d);
    const source = ctx.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    source.playbackRate.value = random(0.76, 1.1);
    play(source, band, t, t + d, owner, random(0, 3));
  }

  function pluck(owner, to, t, midi, level, d, glass = false) {
    const node = gain(to, 0);
    const a = node.gain;
    a.setValueAtTime(0, t);
    a.linearRampToValueAtTime(level, t + Math.min(0.021, d * 0.08));
    a.exponentialRampToValueAtTime(level * 0.33, t + d * 0.23);
    a.exponentialRampToValueAtTime(0.00002, t + d);
    const f = pitch(midi);
    tone(owner, node, glass ? null : 'harp', f, t, d);
    const overtones = swell(node, t, d * 0.38, glass ? 0.23 : 0.14, 0.009);
    tone(owner, overtones, null, f * (glass ? 2.704 : 2.007), t, d * 0.38);
  }

  function strings(s, t, length, chord) {
    const { tone: timbre } = s.score;
    const bass = swell(s.pad, t, length * 1.19, 0.119, 1.07, true);
    tone(s, bass, 'bass', pitch(chord[0]), t, length * 1.19);
    for (let k = 1; k <= 4; k++) {
      const onset = t + random(0, 0.41);
      const duration = length * random(1.21, 1.42);
      const rise = random(1.21, 3.25);
      const volume = k === 1 ? 0.047 : 0.032;
      for (const side of [-1, 1]) {
        const bus = side < 0 ? s.left : s.right;
        const bow = swell(bus, onset, duration, volume, rise, true);
        const osc = tone(s, bow, timbre, pitch(chord[k]), onset, duration);
        const cents = side * random(2.1, 5.5);
        osc.detune.setValueAtTime(cents, onset);
        for (let j = 1; j < duration; j++) {
          osc.detune.linearRampToValueAtTime(cents + random(-3, 3), onset + j);
        }
      }
    }
  }

  function color(s, t, length, chord) {
    const [low, high, level] = s.score.air;
    wash(s, s.left, t, length * 1.33, low, high, level, length * 0.32);
    wash(s, s.right, t + 0.48, length, high, low, level, length * 0.48);

    if (s.id === 1) {
      for (const beat of [0, 1, 8]) {
        const at = t + (length * beat) / 16;
        const pulse = swell(s.pad, at, 0.74, beat === 1 ? 0.045 : 0.092, 0.053);
        const f = pitch(chord[0]);
        const sub = tone(s, pulse, 'bass', f * 1.53, at, 0.74);
        sub.frequency.exponentialRampToValueAtTime(f, at + 0.18);
      }
    } else if (s.id === 2) {
      const at = t + random(1.3, 3);
      const halo = swell(s.lead, at, 5, 0.027, 2.1);
      tone(s, halo, null, pitch(chord[4] + 12), at, 5);
    } else if (s.id === 3 || s.id === 4) {
      const at = t + length * 0.28;
      const horn = s.id === 3;
      const arc = swell(s.lead, at, 5.4, horn ? 0.083 : 0.054, 2.17);
      const line = tone(s, arc, horn ? 'brass' : 'veil', pitch(chord[3]), at, 5.4);
      line.detune.setValueAtTime(horn ? -36 : 68, at);
      line.detune.linearRampToValueAtTime(0, at + 1.44);
      line.detune.linearRampToValueAtTime(horn ? 0 : -120, at + 5.4);
    }
  }

  function bar(s) {
    const p = s.score;
    const t = s.next;
    const duration = p.bar * random(0.979, 1.023);
    const chord = p.chords[s.count % p.chords.length];
    const motif = cells[(s.count * 3 + p.motif) % cells.length];
    strings(s, t, duration, chord);
    color(s, t, duration, chord);
    for (const [beat, index] of motif) {
      const at = t + (beat * duration) / 16 + random(0, 0.071);
      const level = random(0.085, 0.129) * (s.id === 2 ? 0.79 : 1);
      const place = pan(s.lead, random(-0.52, 0.52));
      const midi = chord[index] + p.register;
      pluck(s, place, at, midi, level, random(2.7, 4.6), s.id === 2 || s.id === 4);
      if (s.id === 0 && index === 4) {
        pluck(s, place, at + 0.23, midi + 7, 0.029, 1.82, true);
      }
    }
    s.count++;
    s.next += duration;
  }

  function enter(now) {
    if (scene) {
      // Short visits fade sooner so scrubbing never builds a stack of pads.
      const release = Math.min(0.39, 0.06 + 0.28 * (now - scene.started));
      scene.bus.gain.setTargetAtTime(0, now, release);
      scene.send.gain.setTargetAtTime(0, now, release);
      for (const source of scene.voices) source.stop(now + release * 8);
    }
    const score = worlds[selected];
    const bus = gain(mix, 0);
    bus.gain.setTargetAtTime(1, now, 0.31);
    bus.connect(gain(space, 0.62));
    const pad = filter(bus, 'lowpass', score.cutoff);
    const lead = gain(bus);
    // Gate the echo send with the scene to suppress cancelled future notes.
    const send = gain(echoes, 0);
    send.gain.setTargetAtTime(1, now, 0.31);
    lead.connect(send);
    scene = {
      id: selected,
      score,
      bus,
      pad,
      lead,
      send,
      left: pan(pad, -0.64),
      right: pan(pad, 0.64),
      voices: new Set(),
      count: 0,
      started: now,
      next: now + 0.045,
    };
  }

  function schedule() {
    if (!enabled || document.hidden) return;
    const now = ctx.currentTime;
    if (!scene || scene.id !== selected) enter(now);
    if (scene.next < now) scene.next = now + 0.04;
    if (scene.next < now + 0.43) bar(scene);
  }

  // Suspend only after the fade. On return the audio clock picks up the
  // same phrase, even when the tab was in the background for a long time.
  function refresh() {
    if (!ctx) return;
    clearTimeout(sleep);
    clearInterval(clock);
    const audible = enabled && !document.hidden;
    master.gain.setTargetAtTime(audible ? 0.72 : 0, ctx.currentTime, 0.074);
    if (audible) {
      ctx.resume().catch(() => {});
      schedule();
      clock = setInterval(schedule, 125);
    } else {
      reading = 0;
      sleep = setTimeout(() => ctx.suspend().catch(() => {}), 640);
    }
  }

  function enable(on) {
    enabled = Boolean(on);
    if (enabled && !ctx) {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      try {
        ctx = new Audio({ latencyHint: 'interactive' });
        setup();
      } catch {
        if (ctx) ctx.close().catch(() => {});
        ctx = null;
        return;
      }
      document.addEventListener('visibilitychange', refresh);
    }
    refresh();
  }

  function world(index) {
    if (Number.isInteger(index) && worlds[index]) selected = index;
  }

  function cue(name) {
    if (!enabled || !ctx || document.hidden) return;
    const t = ctx.currentTime + 0.009;
    const root = worlds[selected].chords[0][0] + 24;
    if (name === 'jump') {
      wash(null, ui, t, 1.87, 170, 2140, 0.165, 0.64);
      const tail = swell(ui, t, 2.2, 0.091, 0.59);
      const glide = tone(null, tail, 'veil', pitch(root - 12), t, 2.2);
      glide.frequency.exponentialRampToValueAtTime(pitch(root), t + 1.45);
    } else if (name === 'mark') {
      pluck(null, ui, t, root + 7, 0.116, 1.1);
      pluck(null, ui, t + 0.104, root + 12, 0.101, 1.55, true);
    } else if (name === 'photo') {
      wash(null, ui, t, 0.074, 3300, 750, 0.19, 0.004);
      wash(null, ui, t + 0.081, 0.11, 1900, 430, 0.125, 0.008);
      pluck(null, ui, t + 0.06, root + 12, 0.067, 0.67, true);
    } else if (name === 'close') {
      pluck(null, ui, t, root + 7, 0.061, 0.34);
      pluck(null, ui, t + 0.072, root, 0.053, 0.42);
    }
  }

  function level() {
    if (!ctx || !enabled || ctx.state !== 'running' || document.hidden) return 0;
    const now = ctx.currentTime;
    if (now - lastRead < 1 / 45) return reading;
    lastRead = now;
    meter.getFloatTimeDomainData(samples);
    let power = 0;
    for (const value of samples) power += value * value;
    const rms = Math.sqrt(power / samples.length);
    const target = Math.min(1, rms * 5.2);
    reading += (target - reading) * (target > reading ? 0.48 : 0.19);
    return reading;
  }

  return Object.freeze({ enable, world, cue, level });
})();
