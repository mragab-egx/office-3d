/* مكتب الشغل — 3D office visualisation (three.js r160, no build step) */
(function () {
  'use strict';

  var TZ = 'Africa/Cairo';
  var q = function (s) { return document.querySelector(s); };
  var clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };

  var S = {
    data: null,
    stations: {},      // id -> station object
    emps: [],          // employee objects
    tasks: [],         // task objects
    shift: 'morning',
    preview: null,     // null = live, else shift id being previewed
    sel: null,         // {type:'emp'|'task', id}
    t0: performance.now()
  };

  /* ------------------------------------------------------------------ time */
  function cairoParts() {
    var p = new Intl.DateTimeFormat('en-GB', {
      timeZone: TZ, hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit'
    }).formatToParts(new Date());
    var g = function (k) { var f = p.filter(function (x) { return x.type === k; })[0]; return f ? Number(f.value) : 0; };
    return { h: g('hour'), m: g('minute'), s: g('second') };
  }
  function shiftOf(h) {
    if (h >= 6 && h < 14) return 'morning';
    if (h >= 14 && h < 22) return 'evening';
    return 'night';
  }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function fmt(ms) {
    if (!isFinite(ms)) return '—';
    if (ms < 0) ms = 0;
    var s = Math.floor(ms / 1000), d = Math.floor(s / 86400);
    var h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    if (d > 0) return d + ' يوم ' + (h ? h + ' س' : '');
    if (h > 0) return pad(h) + ':' + pad(m) + ':' + pad(sec);
    return pad(m) + ':' + pad(sec);
  }
  function fmtShort(ms) {
    if (!isFinite(ms)) return '—';
    if (ms < 0) ms = 0;
    var s = Math.floor(ms / 1000), d = Math.floor(s / 86400);
    var h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    if (d > 0) return d + 'ي';
    if (h > 0) return pad(h) + ':' + pad(m);
    return pad(m) + ':' + pad(sec);
  }
  function nextOccurrence(t, now) {
    var anchor = Date.parse(t.anchor);
    var period = t.repeat_minutes * 60000;
    if (!isFinite(anchor) || !period) return Infinity;
    if (now < anchor) return anchor;
    return anchor + Math.ceil((now - anchor) / period) * period;
  }

  /* -------------------------------------------------------------- renderer */
  var canvas = q('#c');
  var renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  if (THREE.SRGBColorSpace) renderer.outputColorSpace = THREE.SRGBColorSpace;

  var scene = new THREE.Scene();
  scene.background = new THREE.Color(0x070c14);
  scene.fog = new THREE.Fog(0x070c14, 34, 62);

  var camera = new THREE.PerspectiveCamera(46, window.innerWidth / window.innerHeight, 0.1, 200);

  var hemi = new THREE.HemisphereLight(0xa8c2ea, 0x1a2333, 1.05);
  scene.add(hemi);
  var sun = new THREE.DirectionalLight(0xffffff, 1.35);
  sun.position.set(9, 16, 10);
  scene.add(sun);
  var fill = new THREE.DirectionalLight(0x5a7fbf, 0.35);
  fill.position.set(-12, 8, -10);
  scene.add(fill);

  /* ------------------------------------------------------------------ orbit */
  var orb = {
    theta: 0.35, phi: 1.02, radius: 25.5,
    target: new THREE.Vector3(0, 1.1, -0.4),
    idle: 0, drag: false, moved: 0, lastX: 0, lastY: 0, pinch: 0
  };
  function applyCam() {
    var sp = Math.sin(orb.phi), cp = Math.cos(orb.phi);
    camera.position.set(
      orb.target.x + orb.radius * sp * Math.sin(orb.theta),
      orb.target.y + orb.radius * cp,
      orb.target.z + orb.radius * sp * Math.cos(orb.theta)
    );
    camera.lookAt(orb.target);
  }
  function fitCamera() {
    var narrow = window.innerWidth < 640;
    var vFov = camera.fov * Math.PI / 180;
    var halfH = narrow ? 7.2 : 8.0;
    var halfW = narrow ? 8.6 : 9.9;
    var rH = halfH / Math.tan(vFov / 2);
    var hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
    var rW = halfW / Math.tan(hFov / 2);
    orb.radius = clamp(Math.max(rH, rW) * (narrow ? 0.88 : 1.0), 16, narrow ? 40 : 46);
    orb.phi = narrow ? 0.88 : 1.02;
    orb.theta = narrow ? 0.10 : 0.35;
    applyCam();
  }

  var pointers = {};
  canvas.addEventListener('pointerdown', function (e) {
    canvas.setPointerCapture && canvas.setPointerCapture(e.pointerId);
    pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
    orb.drag = true; orb.moved = 0; orb.idle = 0;
    orb.lastX = e.clientX; orb.lastY = e.clientY;
  });
  canvas.addEventListener('pointermove', function (e) {
    if (!pointers[e.pointerId]) return;
    var ids = Object.keys(pointers);
    if (ids.length >= 2) {
      var pts = ids.map(function (k) { return pointers[k]; });
      var d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (orb.pinch) orb.radius = clamp(orb.radius - (d - orb.pinch) * 0.09, 12, 46);
      orb.pinch = d;
      pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      applyCam();
      return;
    }
    var dx = e.clientX - orb.lastX, dy = e.clientY - orb.lastY;
    orb.lastX = e.clientX; orb.lastY = e.clientY;
    orb.moved += Math.abs(dx) + Math.abs(dy);
    if (orb.moved > 3) {
      orb.theta -= dx * 0.006;
      orb.phi = clamp(orb.phi - dy * 0.005, 0.28, 1.42);
      applyCam();
    }
    pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
  });
  function endPointer(e) {
    delete pointers[e.pointerId];
    if (Object.keys(pointers).length < 2) orb.pinch = 0;
    if (Object.keys(pointers).length === 0) {
      orb.drag = false;
      if (orb.moved < 8) pick(e.clientX, e.clientY);
    }
  }
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', function (e) { delete pointers[e.pointerId]; orb.drag = false; orb.pinch = 0; });
  canvas.addEventListener('wheel', function (e) {
    e.preventDefault();
    orb.radius = clamp(orb.radius + e.deltaY * 0.02, 12, 46);
    applyCam(); orb.idle = 0;
  }, { passive: false });

  /* ------------------------------------------------------------- textures */
  function texCanvas(w, h) {
    var cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    var ctx = cv.getContext('2d');
    var tex = new THREE.CanvasTexture(cv);
    if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    return { cv: cv, ctx: ctx, tex: tex };
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  var FONT = 'system-ui, "Segoe UI", Tahoma, Arial, sans-serif';

  /* ---------------------------------------------------------------- floor */
  var floorMat = new THREE.MeshStandardMaterial({ color: 0x121d2d, roughness: 0.92, metalness: 0.05 });
  var floor = new THREE.Mesh(new THREE.PlaneGeometry(70, 60), floorMat);
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);

  var grid = new THREE.GridHelper(64, 32, 0x1d3452, 0x152740);
  grid.position.y = 0.012;
  grid.material.transparent = true;
  grid.material.opacity = 0.55;
  scene.add(grid);

  var halo = new THREE.Mesh(
    new THREE.CircleGeometry(11.5, 48),
    new THREE.MeshBasicMaterial({ color: 0x1b3355, transparent: true, opacity: 0.30 })
  );
  halo.rotation.x = -Math.PI / 2;
  halo.position.set(0, 0.006, -0.6);
  scene.add(halo);

  /* door + handoff table */
  var door = new THREE.Group();
  var doorFrame = new THREE.Mesh(
    new THREE.BoxGeometry(3.4, 2.9, 0.18),
    new THREE.MeshStandardMaterial({ color: 0x16243a, roughness: 0.8 })
  );
  doorFrame.position.y = 1.45;
  door.add(doorFrame);
  var doorGlow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.9, 2.5),
    new THREE.MeshBasicMaterial({ color: 0x2b4a72, transparent: true, opacity: 0.6 })
  );
  doorGlow.position.set(0, 1.4, -0.11);
  door.add(doorGlow);
  door.position.set(0, 0, 10.6);
  door.rotation.y = Math.PI;
  scene.add(door);

  var handoff = new THREE.Group();
  var tableTop = new THREE.Mesh(
    new THREE.CylinderGeometry(2.1, 2.1, 0.14, 32),
    new THREE.MeshStandardMaterial({ color: 0x1a2c46, roughness: 0.55, metalness: 0.25 })
  );
  tableTop.position.y = 0.78;
  handoff.add(tableTop);
  var tableLeg = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.42, 0.78, 16),
    new THREE.MeshStandardMaterial({ color: 0x14243a, roughness: 0.7 })
  );
  tableLeg.position.y = 0.39;
  handoff.add(tableLeg);
  var ringGlow = new THREE.Mesh(
    new THREE.RingGeometry(2.15, 2.45, 40),
    new THREE.MeshBasicMaterial({ color: 0x3fb6f0, transparent: true, opacity: 0.32, side: THREE.DoubleSide })
  );
  ringGlow.rotation.x = -Math.PI / 2;
  ringGlow.position.y = 0.03;
  handoff.add(ringGlow);
  handoff.position.set(0, 0, -0.4);
  scene.add(handoff);

  var handoffLabel = texCanvas(512, 96);
  (function () {
    var c = handoffLabel.ctx;
    c.clearRect(0, 0, 512, 96);
    c.font = '600 34px ' + FONT;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillStyle = '#9fc4ea';
    c.fillText('المراجعة والتسليم', 256, 48);
    handoffLabel.tex.needsUpdate = true;
  })();
  var handoffSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: handoffLabel.tex, transparent: true, depthWrite: false }));
  handoffSprite.scale.set(4.2, 0.8, 1);
  handoffSprite.position.set(0, 1.35, -0.4);
  scene.add(handoffSprite);

  /* --------------------------------------------------------------- builders */
  var hitMat = new THREE.MeshBasicMaterial({ visible: false });

  function buildStation(st) {
    var g = new THREE.Group();
    var col = new THREE.Color(st.color);
    var wood = new THREE.MeshStandardMaterial({ color: 0x1a2b42, roughness: 0.62, metalness: 0.22 });
    var dark = new THREE.MeshStandardMaterial({ color: 0x0b131f, roughness: 0.5, metalness: 0.35 });
    var accent = new THREE.MeshStandardMaterial({
      color: col, roughness: 0.35, metalness: 0.1, emissive: col, emissiveIntensity: 0.35
    });

    var top = new THREE.Mesh(new THREE.BoxGeometry(3.1, 0.13, 1.5), wood);
    top.position.y = 0.79; g.add(top);
    var edge = new THREE.Mesh(new THREE.BoxGeometry(3.12, 0.035, 1.52), accent);
    edge.position.y = 0.71; g.add(edge);

    [[-1.35, -0.6], [1.35, -0.6], [-1.35, 0.6], [1.35, 0.6]].forEach(function (p) {
      var leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.72, 0.1), dark);
      leg.position.set(p[0], 0.36, p[1]); g.add(leg);
    });

    var mon = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.74, 0.07), dark);
    mon.position.set(0, 1.22, -0.28); mon.rotation.x = 0.1; g.add(mon);
    var scr = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.6),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.5 }));
    scr.position.set(0, 1.22, -0.245); scr.rotation.x = 0.1; scr.rotation.y = Math.PI; g.add(scr);
    var stand = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.24, 0.08), dark);
    stand.position.set(0, 0.96, -0.28); g.add(stand);

    var chairSeat = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.1, 0.66), dark);
    chairSeat.position.set(0, 0.5, -1.15); g.add(chairSeat);
    var chairBack = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.62, 0.09), dark);
    chairBack.position.set(0, 0.82, -1.45); g.add(chairBack);
    var chairPole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.48, 8), dark);
    chairPole.position.set(0, 0.26, -1.15); g.add(chairPole);

    var pad = new THREE.Mesh(new THREE.CircleGeometry(2.0, 32),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.09 }));
    pad.rotation.x = -Math.PI / 2; pad.position.y = 0.02; g.add(pad);
    var padRing = new THREE.Mesh(new THREE.RingGeometry(1.96, 2.06, 36),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.22, side: THREE.DoubleSide }));
    padRing.rotation.x = -Math.PI / 2; padRing.position.y = 0.025; g.add(padRing);

    var hit = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.7, 1.6, 10), hitMat);
    hit.position.y = 0.8;
    hit.userData = { kind: 'station', id: st.id };
    g.add(hit);

    g.position.set(st.pos[0], 0, st.pos[1]);
    g.lookAt(0, 0, -0.4);
    g.updateMatrixWorld(true);

    var seatLocal = new THREE.Vector3(0, 0, -1.5);
    var seat = g.localToWorld(seatLocal.clone());
    var slots = [
      [0, 1.85], [0, 2.95]
    ].map(function (p) { return g.localToWorld(new THREE.Vector3(p[0], p[1], 0.15)); });

    var lbl = texCanvas(640, 160);
    var c = lbl.ctx;
    c.clearRect(0, 0, 640, 160);
    roundRect(c, 8, 24, 624, 112, 26);
    c.fillStyle = 'rgba(9,16,27,0.88)'; c.fill();
    c.strokeStyle = st.color; c.lineWidth = 3; c.stroke();
    c.font = '600 46px ' + FONT;
    c.textAlign = 'right'; c.textBaseline = 'middle';
    c.fillStyle = '#eaf2ff';
    c.fillText(st.name, 600, 82);
    roundRect(c, 26, 58, 52, 44, 12);
    c.fillStyle = st.color; c.fill();
    c.fillStyle = 'rgba(255,255,255,0.92)';
    c.beginPath(); c.arc(52, 80, 11, 0, Math.PI * 2); c.fill();
    lbl.tex.needsUpdate = true;
    var sign = new THREE.Sprite(new THREE.SpriteMaterial({ map: lbl.tex, transparent: true, depthWrite: false }));
    sign.scale.set(3.7, 0.93, 1);
    sign.position.set(0, 4.75, 0);
    g.add(sign);

    scene.add(g);
    return { id: st.id, name: st.name, icon: st.icon, color: st.color, group: g, seat: seat, slots: slots, cards: [], pulse: 0 };
  }

  function buildAvatar(emp) {
    var g = new THREE.Group();
    var col = new THREE.Color(emp.color);
    var bodyMat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.6, metalness: 0.08 });
    var skinMat = new THREE.MeshStandardMaterial({ color: 0xe3bd93, roughness: 0.8 });
    var hairMat = new THREE.MeshStandardMaterial({ color: 0x15161c, roughness: 0.9 });

    var body = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.6, 4, 14), bodyMat);
    body.position.y = 0.98; g.add(body);
    var torso = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.34, 0.5, 14),
      new THREE.MeshStandardMaterial({ color: col, roughness: 0.55, emissive: col, emissiveIntensity: 0.18 }));
    torso.position.y = 1.0; g.add(torso);
    var head = new THREE.Mesh(new THREE.SphereGeometry(0.23, 20, 16), skinMat);
    head.position.y = 1.72; g.add(head);
    var hair = new THREE.Mesh(new THREE.SphereGeometry(0.215, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.58), hairMat);
    hair.position.y = 1.73; g.add(hair);
    var badge = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.035, 8, 20),
      new THREE.MeshBasicMaterial({ color: col }));
    badge.rotation.x = -Math.PI / 2; badge.position.y = 0.62; g.add(badge);
    var blob = new THREE.Mesh(new THREE.CircleGeometry(0.4, 18),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3 }));
    blob.rotation.x = -Math.PI / 2; blob.position.y = 0.02; g.add(blob);

    var nm = texCanvas(320, 80);
    var c = nm.ctx;
    c.clearRect(0, 0, 320, 80);
    roundRect(c, 4, 10, 312, 60, 20);
    c.fillStyle = 'rgba(9,16,27,0.82)'; c.fill();
    c.strokeStyle = emp.color; c.lineWidth = 2.5; c.stroke();
    c.font = '600 34px ' + FONT;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillStyle = '#eaf2ff';
    c.fillText(emp.name, 160, 41);
    nm.tex.needsUpdate = true;
    var tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: nm.tex, transparent: true, depthWrite: false }));
    tag.scale.set(1.55, 0.39, 1);
    tag.position.set(0, 2.26, 0);
    g.add(tag);

    var hit = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.58, 2.3, 10), hitMat);
    hit.position.y = 1.12;
    hit.userData = { kind: 'emp', id: emp.id };
    g.add(hit);

    g.position.set(0, 0, 10.2);
    g.visible = false;
    scene.add(g);
    return g;
  }

  var CARD_W = 512, CARD_H = 288;
  function buildCard(task) {
    var t = texCanvas(CARD_W, CARD_H);
    var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t.tex, transparent: true, depthWrite: false }));
    sp.scale.set(1.95, 1.09, 1);
    sp.userData = { kind: 'task', id: task.id, cv: t };
    sp.visible = false;
    scene.add(sp);
    return sp;
  }

  var STATUS_COL = { running: '#34d399', waiting: '#fbbf24', done: '#7c8ba1', overdue: '#f87171', moving: '#34d399' };
  var STATUS_AR = { running: 'شغالة', waiting: 'مستنية', done: 'خلصت', overdue: 'متأخرة', moving: 'بتتنقل' };

  function drawCard(task) {
    var cv = task.card.userData.cv, c = cv.ctx;
    var col = STATUS_COL[task.status] || '#7c8ba1';
    var rem = taskRemaining(task);
    c.clearRect(0, 0, CARD_W, CARD_H);
    roundRect(c, 6, 6, CARD_W - 12, CARD_H - 12, 26);
    c.fillStyle = 'rgba(8,15,26,0.93)'; c.fill();
    c.strokeStyle = col; c.lineWidth = 4; c.stroke();
    c.fillStyle = col;
    roundRect(c, CARD_W - 18, 6, 12, CARD_H - 12, 6); c.fill();

    c.direction = 'rtl';
    c.textAlign = 'right'; c.textBaseline = 'top';
    c.fillStyle = '#dce8f8';
    c.font = '600 30px ' + FONT;
    var title = task.title.length > 30 ? task.title.slice(0, 29) + '…' : task.title;
    c.fillText(title, CARD_W - 34, 26);

    c.textAlign = 'left';
    c.font = '600 26px ' + FONT;
    c.fillStyle = col;
    var label = task.status === 'waiting' ? 'مستنية' : (task.status === 'done' ? 'خلصت' : (task.status === 'overdue' ? 'متأخرة' : fmtShort(rem)));
    c.fillText(label, 30, 26);

    c.textAlign = 'right';
    c.font = '400 24px ' + FONT;
    c.fillStyle = '#8ea4c2';
    var emp = S.emps.filter(function (e) { return e.id === task.employee; })[0];
    c.fillText((emp ? emp.name : '') + ' · ' + (S.stations[task.station] ? S.stations[task.station].name : ''), CARD_W - 34, 74);

    if (task.status === 'running' || task.status === 'moving' || task.status === 'overdue') {
      c.textAlign = 'center';
      c.font = '700 78px ' + FONT;
      c.fillStyle = task.status === 'overdue' ? '#f87171' : '#eaf2ff';
      c.fillText(task.status === 'overdue' ? '+' + fmtShort(-rem) : fmt(rem), CARD_W / 2, 118);
      var total = task.total || 0;
      if (total > 0) {
        var pct = clamp(1 - rem / total, 0, 1);
        roundRect(c, 40, CARD_H - 56, CARD_W - 80, 14, 7);
        c.fillStyle = 'rgba(255,255,255,0.08)'; c.fill();
        roundRect(c, CARD_W - 40 - (CARD_W - 80) * pct, CARD_H - 56, (CARD_W - 80) * pct, 14, 7);
        c.fillStyle = col; c.fill();
      }
    } else {
      c.textAlign = 'center';
      c.font = '700 62px ' + FONT;
      c.fillStyle = col;
      c.fillText(task.status === 'waiting' ? '⏸' : '✓', CARD_W / 2, 130);
      c.font = '400 22px ' + FONT;
      c.fillStyle = '#8ea4c2';
      var why = task.status === 'waiting' ? 'بانتظار شرط' : 'اتسلّمت';
      c.fillText(why, CARD_W / 2, CARD_H - 66);
    }
    cv.tex.needsUpdate = true;
    task.cardText = label;
  }

  /* ------------------------------------------------------------------ state */
  var empById = {};
  function seatOf(emp) {
    var st = S.stations[emp.activeStation] || S.stations[emp.home];
    return st ? st.seat.clone() : new THREE.Vector3(0, 0, 8);
  }
  function taskRemaining(t) {
    if (t.status === 'done') return 0;
    if (t.status === 'waiting') return Infinity;
    if (!t.cycleEnd) return Infinity;
    return t.cycleEnd - Date.now();
  }
  function statusOf(t) {
    if (t.status === 'running' && !t.repeat_minutes && t.cycleEnd < Date.now()) return 'overdue';
    return t.status;
  }

  /* ------------------------------------------------------------------- data */
  function build(data) {
    S.data = data;
    data.stations.forEach(function (st) { S.stations[st.id] = buildStation(st); });
    data.employees.forEach(function (e) {
      var emp = {
        id: e.id, name: e.name, role: e.role, shift: e.shift, color: e.color, home: e.station,
        obj: buildAvatar(e), state: 'off', pos: new THREE.Vector3(0, 0, 10.2),
        target: new THREE.Vector3(0, 0, 10.2), activeStation: e.station, dwell: 6, rot: 0
      };
      empById[emp.id] = emp;
      S.emps.push(emp);
    });
    data.tasks.forEach(function (raw) {
      var t = {};
      for (var k in raw) t[k] = raw[k];
      t.card = buildCard(t);
      t.resting = t.station;
      if (t.status === 'running') {
        if (t.repeat_minutes) {
          t.cycleEnd = nextOccurrence(t, Date.now());
          t.total = t.repeat_minutes * 60000;
        } else if (t.deadline) {
          t.cycleEnd = Date.parse(t.deadline);
          t.total = Math.max(60000, t.cycleEnd - Date.now());
        } else { t.cycleEnd = Infinity; }
      }
      if (t.status === 'done') t.resting = t.next_station || t.station;
      S.tasks.push(t);
    });
    S.tasks.forEach(drawCard);
    layoutCards();
    applyShift(shiftOf(cairoParts().h), true);
    updateTop();
    var l = q('#loader');
    l.classList.add('gone');
    setTimeout(function () { l.style.display = 'none'; }, 600);
    setTimeout(function () { q('#hint').classList.add('hide'); }, 9000);
    setInterval(tick, 1000);
    tick();
  }

  function showErr(err) {
    var e = q('#err');
    e.style.display = 'block';
    e.textContent = 'مش قادر أقرا ملف المهام (tasks.json): ' + (err && err.message ? err.message : err) +
      ' — لو بتفتح الملف من الجهاز، شغّل سيرفر محلي.';
    var p = q('#loader p');
    if (p) p.textContent = 'المكتب ما فتحش';
    var sp = document.querySelector('.spin');
    if (sp) sp.style.display = 'none';
  }

  /* ------------------------------------------------------------------ shifts */
  function applyShift(sid, instant) {
    S.shift = sid;
    var sh = (S.data.shifts || []).filter(function (s) { return s.id === sid; })[0] || { name: sid, from: '', to: '', color: '#3fb6f0', sky: '#2b4a72' };
    var night = sid === 'night', eve = sid === 'evening';
    hemi.intensity = night ? 0.6 : (eve ? 0.9 : 1.05);
    sun.intensity = night ? 0.55 : (eve ? 1.1 : 1.35);
    sun.color.set(night ? 0x6d86c8 : (eve ? 0xffb27a : 0xffffff));
    scene.background.set(night ? 0x05080f : (eve ? 0x0b0a14 : 0x070c14));
    scene.fog.color.copy(scene.background);
    floorMat.color.set(night ? 0x0a1119 : 0x0e1725);
    doorGlow.material.color.set(sh.sky);
    S.emps.forEach(function (emp) {
      var on = emp.shift === sid;
      if (on && emp.state === 'off') {
        emp.obj.visible = true;
        emp.obj.position.set(0, 0, 10.2);
        emp.pos.set(0, 0, 10.2);
        emp.activeStation = emp.home;
        emp.target.copy(seatOf(emp));
        emp.state = instant ? 'on' : 'entering';
        if (instant) { emp.pos.copy(emp.target); emp.obj.position.copy(emp.pos); }
      } else if (!on && emp.state !== 'off') {
        if (instant) { emp.state = 'off'; emp.obj.visible = false; }
        else { emp.state = 'leaving'; emp.target.set(0, 0, 10.4); }
      }
    });
    updateTop();
  }

  function updateTop() {
    var sh = (S.data.shifts || []).filter(function (s) { return s.id === S.shift; })[0] || {};
    q('#shiftname').textContent = (sh.name || '') + (S.preview ? ' (معاينة)' : '');
    q('#shifthours').textContent = (sh.from || '') + '–' + (sh.to || '');
    q('#shiftdot').style.background = sh.color || '#3fb0f0';
    q('#shiftdot').style.color = sh.color || '#3fb0f0';
    q('#shiftbtn').classList.toggle('on', !!S.preview);
    var on = S.emps.filter(function (e) { return e.state !== 'off'; }).length;
    q('#subtitle').textContent = on + ' موظف في المكتب دلوقتي';
  }

  /* ------------------------------------------------------------- task motion */
  function completeTask(t, now) {
    var dest = S.stations[t.next_station] || S.stations[t.station];
    t.status = 'done';
    t.resting = dest.id;
    t.fly = { from: t.card.position.clone(), to: dest.slots[0].clone(), t0: now, dur: 1500 };
    if (t.repeat_minutes) { t.restartAt = now + 6500; t.nextCycle = nextOccurrence(t, now + 500); }
    var emp = empById[t.employee];
    if (emp && emp.state !== 'off') { emp.activeStation = dest.id; emp.target.copy(seatOf(emp)); emp.dwell = 7; }
    drawCard(t);
    layoutCards();
    updateTop();
  }

  function updateTasks(now) {
    S.tasks.forEach(function (t) {
      if (t.status === 'running') {
        if (t.repeat_minutes) {
          if (now >= t.cycleEnd) completeTask(t, now);
        } else if (t.cycleEnd < now) {
          t.status = 'overdue';
          drawCard(t); layoutCards();
        }
      }
      if (t.fly) {
        var k = clamp((now - t.fly.t0) / t.fly.dur, 0, 1);
        var e = k * k * (3 - 2 * k);
        t.card.position.lerpVectors(t.fly.from, t.fly.to, e);
        t.card.position.y += Math.sin(Math.PI * e) * 1.1;
        if (k >= 1) { t.fly = null; layoutCards(); }
      }
      if (t.restartAt && now >= t.restartAt) {
        t.restartAt = 0;
        t.status = 'running';
        t.cycleEnd = Date.now() + t.repeat_minutes * 60000;
        t.resting = t.station;
        t.total = t.repeat_minutes * 60000;
        drawCard(t); layoutCards();
      }
    });
  }

  function layoutCards() {
    var byStation = {};
    S.tasks.forEach(function (t) {
      var sid = t.fly ? null : (t.resting || t.station);
      if (!sid) return;
      (byStation[sid] = byStation[sid] || []).push(t);
    });
    Object.keys(byStation).forEach(function (sid) {
      var st = S.stations[sid];
      if (!st) return;
      var list = byStation[sid];
      var order = { running: 0, overdue: 0, waiting: 1, done: 2 };
      list.sort(function (a, b) {
        return (order[a.status] === undefined ? 9 : order[a.status]) - (order[b.status] === undefined ? 9 : order[b.status]);
      });
      list.forEach(function (t, i) {
        if (i >= st.slots.length) { t.card.visible = false; return; }
        t.card.visible = true;
        if (!t.fly) t.card.position.copy(st.slots[i]);
      });
    });
  }

  /* --------------------------------------------------------------- employees */
  function pickNextStation(emp) {
    var mine = S.tasks.filter(function (t) {
      return t.employee === emp.id && (t.status === 'running' || statusOf(t) === 'overdue');
    });
    if (!mine.length) { emp.activeStation = emp.home; emp.target.copy(seatOf(emp)); return; }
    mine.sort(function (a, b) { return taskRemaining(a) - taskRemaining(b); });
    var sts = [];
    mine.forEach(function (t) { if (sts.indexOf(t.station) < 0) sts.push(t.station); });
    emp.rot = (emp.rot + 1) % sts.length;
    emp.activeStation = sts[emp.rot];
    emp.target.copy(seatOf(emp));
  }

  function updateEmps(dt, now) {
    S.emps.forEach(function (emp) {
      if (emp.state === 'off') return;
      var dx = emp.target.x - emp.pos.x, dz = emp.target.z - emp.pos.z;
      var dist = Math.hypot(dx, dz);
      if (dist > 0.08) {
        var step = Math.min(dist, 2.6 * dt);
        emp.pos.x += (dx / dist) * step;
        emp.pos.z += (dz / dist) * step;
        emp.obj.position.set(emp.pos.x, Math.abs(Math.sin(now * 0.011)) * 0.05, emp.pos.z);
        emp.obj.rotation.y = Math.atan2(dx, dz);
        emp.dwell = Math.max(emp.dwell, 2.5);
      } else {
        emp.obj.position.set(emp.pos.x, 0, emp.pos.z);
        if (emp.state === 'entering') { emp.state = 'on'; updateTop(); }
        if (emp.state === 'leaving') { emp.state = 'off'; emp.obj.visible = false; updateTop(); return; }
        emp.dwell -= dt;
        if (emp.dwell <= 0) { pickNextStation(emp); emp.dwell = 16 + Math.random() * 12; }
      }
    });
  }

  /* ---------------------------------------------------------------------- ui */
  function esc(s) {
    return String(s === undefined || s === null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function shiftName(id) {
    var sh = (S.data.shifts || []).filter(function (s) { return s.id === id; })[0];
    return sh ? sh.name : id;
  }
  function statusLabel(t) {
    var st = statusOf(t);
    return STATUS_AR[st] || st;
  }
  function pill(t) {
    var st = statusOf(t);
    return '<span class="pill p-' + (st === 'running' ? 'run' : st === 'waiting' ? 'wait' : st === 'done' ? 'done' : 'hot') + '">' + statusLabel(t) + '</span>';
  }

  function openPanel(html) {
    q('#pbody').innerHTML = html;
    q('#panel').classList.add('open');
    q('#sheet').classList.remove('open');
  }
  function closePanel() {
    q('#panel').classList.remove('open');
    S.sel = null;
    S.emps.forEach(function (e) { e.obj.scale.setScalar(1); });
  }

  function selectEmp(id) {
    var emp = empById[id];
    if (!emp) return;
    S.sel = { type: 'emp', id: id };
    S.emps.forEach(function (e) { e.obj.scale.setScalar(e.id === id ? 1.07 : 1); });
    var mine = S.tasks.filter(function (t) { return t.employee === id; });
    var on = emp.state !== 'off';
    var rows = mine.map(function (t) {
      return '<li data-task="' + esc(t.id) + '"><span>' + esc(t.title) + '<br><em>' +
        esc(S.stations[t.station] ? S.stations[t.station].name : '') + '</em></span>' +
        '<span class="mono" style="white-space:nowrap">' + timerText(t) + '<br>' + pill(t) + '</span></li>';
    }).join('');
    openPanel(
      '<h3>' + esc(emp.name) + '</h3>' +
      '<div class="sub">' + esc(emp.role) + ' · وردية ' + esc(shiftName(emp.shift)) + '</div>' +
      '<div class="row"><span>الحالة</span><span>' + (on ? 'في المكتب' : 'مش في الوردية') + '</span></div>' +
      '<div class="row"><span>المحطة</span><span>' + esc(S.stations[emp.activeStation] ? S.stations[emp.activeStation].name : '—') + '</span></div>' +
      '<div class="row"><span>عدد المهام</span><span>' + mine.length + '</span></div>' +
      '<ul class="tlist">' + rows + '</ul>'
    );
  }

  function selectTask(id) {
    var t = S.tasks.filter(function (x) { return x.id === id; })[0];
    if (!t) return;
    S.sel = { type: 'task', id: id };
    var emp = empById[t.employee];
    var st = S.stations[t.station];
    var due = t.deadline ? new Date(t.deadline) : null;
    var dueTxt = due ? due.toLocaleString('ar-EG', { timeZone: TZ, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
    openPanel(
      '<h3>' + esc(t.title) + '</h3>' +
      '<div class="sub">' + esc(st ? st.name : '') + ' · ' + esc(emp ? emp.name : '') + '</div>' +
      '<div class="big" id="p-timer">' + timerText(t) + '</div>' +
      '<div class="row"><span>الحالة</span><span>' + pill(t) + '</span></div>' +
      '<div class="row"><span>الموعد</span><span>' + esc(dueTxt) + '</span></div>' +
      '<div class="row"><span>التكرار</span><span>' + (t.repeat_minutes ? ('كل ' + t.repeat_minutes + ' دقيقة') : 'مرة واحدة') + '</span></div>' +
      '<div class="row"><span>الأولوية</span><span>' + (t.priority === 'high' ? 'عالية' : t.priority === 'low' ? 'منخفضة' : 'متوسطة') + '</span></div>' +
      '<div class="details">' + esc(t.details || '') + '</div>' +
      '<div class="row" style="margin-top:8px"><span>بتتنقل لمحطة</span><span>' + esc(S.stations[t.next_station] ? S.stations[t.next_station].name : '—') + '</span></div>'
    );
  }

  function timerText(t) {
    var st = statusOf(t);
    if (st === 'waiting') return 'مستنية';
    if (st === 'done') return 'خلصت';
    var rem = taskRemaining(t);
    if (st === 'overdue') return 'متأخرة ' + fmt(-rem);
    return fmt(rem);
  }

  function renderSheet() {
    var groups = [
      ['running', 'شغالة'], ['overdue', 'متأخرة'], ['waiting', 'مستنية'], ['done', 'خلصت']
    ];
    var html = '';
    groups.forEach(function (g) {
      var list = S.tasks.filter(function (t) { return statusOf(t) === g[0]; });
      if (!list.length) return;
      html += '<div class="sgroup">' + g[1] + ' (' + list.length + ')</div>';
      list.forEach(function (t) {
        html += '<div class="item" data-task="' + esc(t.id) + '"><span class="ttl">' + esc(t.title) +
          '</span><span class="stn">' + esc(S.stations[t.station] ? S.stations[t.station].name : '') +
          '</span><span class="mono" style="font-size:11.5px">' + timerText(t) + '</span></div>';
      });
    });
    q('#sbody').innerHTML = html || '<div class="sgroup">مفيش مهام</div>';
  }

  document.addEventListener('click', function (e) {
    var el = e.target.closest ? e.target.closest('[data-task]') : null;
    if (el) { selectTask(el.getAttribute('data-task')); return; }
  });
  q('#pclose').addEventListener('click', closePanel);
  q('#sclose').addEventListener('click', function () { q('#sheet').classList.remove('open'); });
  q('#listbtn').addEventListener('click', function () {
    var s = q('#sheet');
    if (s.classList.contains('open')) { s.classList.remove('open'); return; }
    renderSheet();
    s.classList.add('open');
    q('#panel').classList.remove('open');
  });
  q('#shiftbtn').addEventListener('click', function () {
    var order = [null, 'morning', 'evening', 'night'];
    var i = order.indexOf(S.preview);
    S.preview = order[(i + 1) % order.length];
    applyShift(S.preview || shiftOf(cairoParts().h), false);
    updateTop();
  });

  /* -------------------------------------------------------------------- pick */
  var ray = new THREE.Raycaster();
  var ndc = new THREE.Vector2();
  function pick(cx, cy) {
    var r = canvas.getBoundingClientRect();
    ndc.x = ((cx - r.left) / r.width) * 2 - 1;
    ndc.y = -((cy - r.top) / r.height) * 2 + 1;
    ray.setFromCamera(ndc, camera);
    var objs = [];
    S.emps.forEach(function (e) { if (e.obj.visible) objs.push(e.obj); });
    S.tasks.forEach(function (t) { if (t.card.visible) objs.push(t.card); });
    var hits = ray.intersectObjects(objs, true);
    for (var i = 0; i < hits.length; i++) {
      var u = hits[i].object.userData;
      if (u && u.kind === 'emp') { selectEmp(u.id); return; }
      if (u && u.kind === 'task') { selectTask(u.id); return; }
    }
    closePanel();
  }

  /* -------------------------------------------------------------------- tick */
  function refreshCards() {
    S.tasks.forEach(function (t) {
      var st = statusOf(t);
      if (st !== 'running' && st !== 'overdue') return;
      var lbl = st === 'overdue' ? '+' + fmtShort(-taskRemaining(t)) : fmtShort(taskRemaining(t));
      if (lbl !== t.cardText) drawCard(t);
    });
  }

  function tick() {
    var p = cairoParts();
    q('#clock').textContent = pad(p.h) + ':' + pad(p.m) + ':' + pad(p.s);
    var live = shiftOf(p.h);
    if (S.preview === null && live !== S.shift) applyShift(live, false);
    var counts = { running: 0, waiting: 0, done: 0 };
    S.tasks.forEach(function (t) {
      var st = statusOf(t);
      if (st === 'running' || st === 'overdue') counts.running++;
      else if (st === 'waiting') counts.waiting++;
      else counts.done++;
    });
    q('#c-run').textContent = counts.running;
    q('#c-wait').textContent = counts.waiting;
    q('#c-done').textContent = counts.done;
    refreshCards();
    if (S.sel && S.sel.type === 'task') {
      var el = q('#p-timer');
      var t = S.tasks.filter(function (x) { return x.id === S.sel.id; })[0];
      if (el && t) el.textContent = timerText(t);
    }
    if (S.sel && S.sel.type === 'emp') {
      var items = document.querySelectorAll('#pbody .tlist li');
      for (var i = 0; i < items.length; i++) {
        var tt = S.tasks.filter(function (x) { return x.id === items[i].getAttribute('data-task'); })[0];
        if (tt) {
          var span = items[i].querySelector('.mono');
          if (span) span.innerHTML = timerText(tt) + '<br>' + pill(tt);
        }
      }
    }
    updateTop();
  }

  /* -------------------------------------------------------------------- loop */
  var last = performance.now();
  function frame(now) {
    var dt = Math.min(0.06, (now - last) / 1000);
    last = now;
    updateEmps(dt, now);
    updateTasks(now);
    if (!orb.drag && !S.sel) {
      orb.idle += dt;
      if (orb.idle > 9) { orb.theta += dt * 0.055; applyCam(); }
    }
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }

  window.addEventListener('resize', function () {
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  });

  fitCamera();
  requestAnimationFrame(frame);

  fetch('tasks.json', { cache: 'no-store' })
    .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .then(build)
    .catch(showErr);
})();
