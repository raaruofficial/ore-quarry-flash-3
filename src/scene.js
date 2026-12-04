import * as THREE from 'three';
import { createParticles } from './particles.js';

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}

function liveryColor(seed) {
  const r = mulberry32(seed);
  return new THREE.Color().setHSL(r(), 0.65, 0.55);
}

const tileX = [];
const tileZ = [];
for (let i = 0; i < 25; i++) {
  tileX[i] = ((i % 5) - 2) * 2.1;
  tileZ[i] = (Math.floor(i / 5) - 2) * 2.1;
}

export function createScene(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 300);

  let renderScale = 1;
  const clock = new THREE.Clock();
  let running = false;
  let raf = 0;
  let t = 0;

  function applySize() {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2) * renderScale);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  applySize();
  window.addEventListener('resize', () => applySize());

  const hemi = new THREE.HemisphereLight(0xffe0b3, 0x3a2a1a, 0.75);
  scene.add(hemi);

  const dir = new THREE.DirectionalLight(0xffd9a0, 1.25);
  dir.position.set(8, 12, 6);
  scene.add(dir);

  function addTerrace(size, top, color) {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(size, 0.5, size),
      new THREE.MeshLambertMaterial({ color })
    );
    mesh.position.y = top - 0.25;
    scene.add(mesh);
  }

  addTerrace(17, -0.55, 0x4a3a28);
  addTerrace(14.5, -0.35, 0x584631);
  addTerrace(12, -0.15, 0x66553c);

  const tileDeployed = new Array(25).fill(0);
  const tileShown = new Array(25).fill(0);
  const tileVel = new Array(25).fill(0);
  const tileLastCount = new Array(25).fill(-1);
  let tileDirty = true;
  let closed = false;
  let winningTile = -1;

  const tilesMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1.8, 0.3, 1.8),
    new THREE.MeshLambertMaterial({ color: 0xffffff }),
    25
  );
  tilesMesh.frustumCulled = false;
  scene.add(tilesMesh);

  const dummy = new THREE.Object3D();
  for (let i = 0; i < 25; i++) {
    dummy.position.set(tileX[i], 0, tileZ[i]);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    tilesMesh.setMatrixAt(i, dummy.matrix);
  }
  tilesMesh.instanceMatrix.needsUpdate = true;

  const stallsBase = new THREE.Color(0x8a6f4d);
  for (let i = 0; i < 25; i++) tilesMesh.setColorAt(i, stallsBase);
  if (tilesMesh.instanceColor) tilesMesh.instanceColor.needsUpdate = true;

  const stacksMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.52, 0.16, 0.52),
    new THREE.MeshBasicMaterial({ color: 0xffffff }),
    5500
  );
  stacksMesh.frustumCulled = false;
  scene.add(stacksMesh);

  function rebuildStack(tile, count) {
    const base = tile * 220;
    let idx = 0;
    const levels = Math.ceil(count / 9);
    for (let level = 0; level < levels; level++) {
      for (let cell = 0; cell < 9 && idx < count; cell++) {
        const ix = cell % 3;
        const iz = Math.floor(cell / 3);
        dummy.position.set(
          tileX[tile] + (ix - 1) * 0.55,
          0.24 + level * 0.17,
          tileZ[tile] + (iz - 1) * 0.55
        );
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        stacksMesh.setMatrixAt(base + idx, dummy.matrix);
        const c = new THREE.Color(0xffb454);
        const r = mulberry32((tile + 1) * 10007 + idx);
        c.offsetHSL(0, 0, (r() - 0.5) * 0.12);
        stacksMesh.setColorAt(base + idx, c);
        idx++;
      }
    }
    for (let i = idx; i < 220; i++) {
      dummy.position.set(tileX[tile], -10, tileZ[tile]);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(0, 0, 0);
      dummy.updateMatrix();
      stacksMesh.setMatrixAt(base + i, dummy.matrix);
    }
    stacksMesh.instanceMatrix.needsUpdate = true;
    if (stacksMesh.instanceColor) stacksMesh.instanceColor.needsUpdate = true;
  }

  for (let i = 0; i < 25; i++) {
    rebuildStack(i, 0);
    tileLastCount[i] = 0;
  }

  const charactersGroup = new THREE.Group();
  scene.add(charactersGroup);
  const charList = [];
  let minersMap = new Map();

  const matCache = new Map();
  function getMat(hex) {
    if (!matCache.has(hex)) matCache.set(hex, new THREE.MeshLambertMaterial({ color: hex }));
    return matCache.get(hex);
  }
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xfff2b0 });

  const legGeo = new THREE.BoxGeometry(0.13, 0.28, 0.13);
  const torsoGeo = new THREE.BoxGeometry(0.44, 0.4, 0.26);
  const armGeo = new THREE.BoxGeometry(0.1, 0.34, 0.1);
  const headGeo = new THREE.BoxGeometry(0.24, 0.24, 0.24);
  const brimGeo = new THREE.BoxGeometry(0.34, 0.1, 0.34);
  const domeGeo = new THREE.CylinderGeometry(0.15, 0.17, 0.12, 10);
  const lampGeo = new THREE.SphereGeometry(0.045, 8, 8);
  const handleGeo = new THREE.BoxGeometry(0.05, 0.5, 0.05);
  const pickHeadGeo = new THREE.BoxGeometry(0.3, 0.05, 0.05);

  function ensureCharacter(ev) {
    if (charList.length >= 64) return;
    const tile = ev.tile;
    if (tile == null || tile < 0 || tile > 24) return;
    const record = minersMap.get(ev.miner);
    const miner = record || { id: ev.miner, livery_seed: Math.abs(hashString(ev.miner)) };
    for (let i = 0; i < charList.length; i++) {
      const ud = charList[i].userData;
      if (ud.miner && ud.miner.id === miner.id && ud.tile === tile) return;
    }
    const seed = typeof miner.livery_seed === 'number'
      ? miner.livery_seed
      : Math.abs(hashString(miner.id));
    const livery = liveryColor(seed);
    const liveryDark = livery.clone().offsetHSL(0, 0, -0.12);
    const liveryLight = livery.clone().offsetHSL(0, 0, 0.15);

    const group = new THREE.Group();
    group.userData.miner = miner;
    group.userData.tile = tile;

    const legMat = getMat(0x2e2a26);
    const legL = new THREE.Mesh(legGeo, legMat);
    legL.position.set(-0.09, 0.14, 0);
    group.add(legL);
    const legR = new THREE.Mesh(legGeo, legMat);
    legR.position.set(0.09, 0.14, 0);
    group.add(legR);

    const torso = new THREE.Mesh(torsoGeo, getMat(livery.getHex()));
    torso.position.y = 0.48;
    group.add(torso);

    const armMat = getMat(liveryDark.getHex());
    const armL = new THREE.Mesh(armGeo, armMat);
    armL.position.set(-0.28, 0.48, 0);
    group.add(armL);
    const armR = new THREE.Mesh(armGeo, armMat);
    armR.position.set(0.28, 0.48, 0);
    group.add(armR);

    const head = new THREE.Mesh(headGeo, getMat(0xd9a066));
    head.position.y = 0.8;
    group.add(head);

    const helmetMat = getMat(liveryLight.getHex());
    const brim = new THREE.Mesh(brimGeo, helmetMat);
    brim.position.y = 0.95;
    group.add(brim);
    const dome = new THREE.Mesh(domeGeo, helmetMat);
    dome.position.y = 1.0;
    group.add(dome);

    const lamp = new THREE.Mesh(lampGeo, lampMat);
    lamp.position.set(0, 0.95, 0.18);
    group.add(lamp);

    const pivot = new THREE.Group();
    pivot.position.set(0.3, 0.62, 0);
    group.add(pivot);
    const handle = new THREE.Mesh(handleGeo, getMat(0x7a5230));
    handle.position.y = -0.2;
    pivot.add(handle);
    const pickHead = new THREE.Mesh(pickHeadGeo, getMat(0x9aa0a6));
    pickHead.position.y = -0.42;
    pivot.add(pickHead);
    group.userData.pivot = pivot;

    const h = (hashString(miner.id) >>> 0) % 1000;
    const angle = (h / 1000) * Math.PI * 2;
    const rimX = Math.cos(angle) * 13;
    const rimZ = Math.sin(angle) * 13;
    const targetX = tileX[tile] + (rimX - tileX[tile]) * 0.3;
    const targetZ = tileZ[tile] + (rimZ - tileZ[tile]) * 0.3;

    group.position.set(rimX, -0.55, rimZ);
    group.rotation.y = Math.atan2(tileX[tile] - targetX, tileZ[tile] - targetZ);
    group.userData.startX = rimX;
    group.userData.startY = -0.55;
    group.userData.startZ = rimZ;
    group.userData.targetX = targetX;
    group.userData.targetY = 0.15;
    group.userData.targetZ = targetZ;
    group.userData.arrivalStart = t;
    group.userData.phase = Math.abs(seed) % 6.28;

    charList.push(group);
    charactersGroup.add(group);
  }

  const ghostGroup = new THREE.Group();
  ghostGroup.visible = false;
  scene.add(ghostGroup);
  const ghostMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.6, 0.16, 0.6),
    new THREE.MeshBasicMaterial({
      color: 0x35e0c8,
      transparent: true,
      opacity: 0.35,
      depthWrite: false
    }),
    1000
  );
  ghostMesh.frustumCulled = false;
  ghostGroup.add(ghostMesh);

  let ghostData = null;

  function rebuildGhost() {
    for (let tile = 0; tile < 25; tile++) {
      const base = tile * 40;
      const s = ghostData ? ghostData[tile] : null;
      const n = typeof s === 'number'
        ? Math.max(0, Math.min(40, Math.round((s - 9500) / 90)))
        : 0;
      let idx = 0;
      const levels = Math.ceil(n / 9);
      for (let level = 0; level < levels; level++) {
        for (let cell = 0; cell < 9 && idx < n; cell++) {
          const ix = cell % 3;
          const iz = Math.floor(cell / 3);
          dummy.position.set(
            tileX[tile] + (ix - 1) * 0.55,
            0.24 + level * 0.17,
            tileZ[tile] + (iz - 1) * 0.55
          );
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          ghostMesh.setMatrixAt(base + idx, dummy.matrix);
          idx++;
        }
      }
      for (let i = idx; i < 40; i++) {
        dummy.position.set(tileX[tile], -10, tileZ[tile]);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(0, 0, 0);
        dummy.updateMatrix();
        ghostMesh.setMatrixAt(base + i, dummy.matrix);
      }
    }
    ghostMesh.instanceMatrix.needsUpdate = true;
  }

  function setGhost(scoresOrNull) {
    ghostData = scoresOrNull;
    if (!scoresOrNull) {
      ghostGroup.visible = false;
      return;
    }
    rebuildGhost();
    ghostGroup.visible = true;
  }

  const ringMesh = new THREE.Mesh(
    new THREE.RingGeometry(0.9, 1.0, 48),
    new THREE.MeshBasicMaterial({
      color: 0xbdf3ff,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false
    })
  );
  ringMesh.rotation.x = -Math.PI / 2;
  ringMesh.position.y = 0.32;
  ringMesh.visible = false;
  scene.add(ringMesh);

  let ringActive = false;
  let ringStart = 0;
  let shake = 0;
  let punchStart = -1;

  const fx = createParticles(scene);
  fx.setCountScale(1);
  const pendingBursts = [];

  let currentMode = 'present';

  function setMode(mode) {
    mode = mode || 'present';
    currentMode = mode;
    if (mode === 'replay') {
      scene.background = new THREE.Color(0x0d1218);
      scene.fog = new THREE.Fog(0x0d1218, 30, 70);
      hemi.color.set(0xbcd3e6);
      hemi.groundColor.set(0x1c2733);
      hemi.intensity = 0.6;
      dir.color.set(0xcfe4ff);
      dir.intensity = 1.0;
    } else {
      scene.background = new THREE.Color(0x14100c);
      scene.fog = new THREE.Fog(0x14100c, 30, 70);
      hemi.color.set(0xffe0b3);
      hemi.groundColor.set(0x3a2a1a);
      hemi.intensity = 0.75;
      dir.color.set(0xffd9a0);
      dir.intensity = 1.25;
    }
  }

  function updateTileColors() {
    let maxD = 0;
    for (let i = 0; i < 25; i++) if (tileDeployed[i] > maxD) maxD = tileDeployed[i];
    const base = new THREE.Color(0x8a6f4d);
    const warm = new THREE.Color(0xc79a5b);
    const gold = new THREE.Color(0xffd76a);
    const ash = new THREE.Color(0x3a3a3c);
    for (let i = 0; i < 25; i++) {
      let col;
      if (closed) {
        if (i === winningTile) col = base.clone().lerp(gold, 0.7);
        else col = ash.clone();
      } else {
        col = base.clone();
        if (maxD > 0) col.lerp(warm, tileDeployed[i] / maxD);
      }
      tilesMesh.setColorAt(i, col);
    }
    if (tilesMesh.instanceColor) tilesMesh.instanceColor.needsUpdate = true;
    tileDirty = false;
  }

  function updateStacks(dt) {
    for (let i = 0; i < 25; i++) {
      const target = Math.min(220, Math.ceil(tileDeployed[i] / 2500000));
      if (target === 0 && tileShown[i] < 0.001) {
        tileShown[i] = 0;
        tileVel[i] = 0;
      } else {
        const acc = (target - tileShown[i]) * 90;
        tileVel[i] += acc * dt;
        tileVel[i] *= Math.exp(-8 * dt);
        tileShown[i] += tileVel[i] * dt;
        if (tileShown[i] < 0) tileShown[i] = 0;
        if (tileShown[i] > 220) tileShown[i] = 220;
      }
      const r = Math.round(tileShown[i]);
      if (r !== tileLastCount[i]) {
        rebuildStack(i, r);
        tileLastCount[i] = r;
      }
    }
  }

  function updateCharacters() {
    for (let i = 0; i < charList.length; i++) {
      const c = charList[i];
      const ud = c.userData;
      const p = Math.min(1, (t - ud.arrivalStart) / 0.7);
      const e = 1 - Math.pow(1 - p, 3);
      c.position.x = ud.startX + (ud.targetX - ud.startX) * e;
      c.position.z = ud.startZ + (ud.targetZ - ud.startZ) * e;
      c.position.y = ud.startY + (ud.targetY - ud.startY) * e +
        Math.sin(t * 2 + ud.phase) * 0.03 * e;
      if (ud.pivot) ud.pivot.rotation.x = Math.sin(t * 2.6 + ud.phase) * 0.45;
    }
  }

  function processBursts() {
    for (let i = pendingBursts.length - 1; i >= 0; i--) {
      const b = pendingBursts[i];
      if (t >= b.at) {
        fx.spawnBurst(
          tileX[b.tile],
          b.y != null ? b.y : 1.0,
          tileZ[b.tile],
          b.color,
          b.count,
          b.speed,
          b.up,
          b.life
        );
        pendingBursts.splice(i, 1);
      }
    }
  }

  let az = 0.7;
  let pol = 0.95;
  let rad = 17;
  let azT = 0.7;
  let polT = 0.95;
  let radT = 17;

  let dragging = false;
  let lastX = 0;
  let lastY = 0;

  canvas.addEventListener('pointerdown', (e) => {
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
  });
  window.addEventListener('pointerup', () => {
    dragging = false;
  });
  window.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    azT -= dx * 0.005;
    polT = Math.max(0.25, Math.min(1.35, polT + dy * 0.005));
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    radT = Math.max(9, Math.min(30, radT + e.deltaY * 0.01));
  }, { passive: false });

  function updateCamera(dt) {
    if (currentMode === 'ambient') azT += dt * 0.05;
    const k = Math.min(1, 6 * dt);
    az += (azT - az) * k;
    pol += (polT - pol) * k;
    rad += (radT - rad) * k;

    const sway = (currentMode === 'present' || currentMode === 'ambient')
      ? Math.sin(t * 0.15) * 0.02
      : 0;
    const azRender = az + sway;

    let factor = 1;
    if (punchStart >= 0) {
      const el = t - punchStart;
      if (el < 2) factor = 1 - 0.25 * Math.sin((el / 2) * Math.PI);
    }
    const r = rad * factor;
    const sp = Math.sin(pol);
    let px = r * sp * Math.sin(azRender);
    let py = r * Math.cos(pol);
    let pz = r * sp * Math.cos(azRender);

    if (shake > 0) {
      px += (Math.random() - 0.5) * 0.3 * shake;
      py += (Math.random() - 0.5) * 0.3 * shake;
      shake = Math.max(0, shake - dt);
    }

    camera.position.set(px, py, pz);
    camera.lookAt(0, 0.4, 0);
  }

  function onPickInternal(e) {
    if (!onPickCb) return;
    const rect = canvas.getBoundingClientRect();
    const mx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const my = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera({ x: mx, y: my }, camera);
    const tileHits = raycaster.intersectObject(tilesMesh);
    if (tileHits.length > 0) {
      onPickCb({ type: 'tile', tile: tileHits[0].instanceId });
      return;
    }
    const charHits = raycaster.intersectObjects(charactersGroup.children, true);
    if (charHits.length > 0) {
      let obj = charHits[0].object;
      while (obj && !obj.userData.miner) obj = obj.parent;
      if (obj && obj.userData.miner) {
        onPickCb({ type: 'miner', miner: obj.userData.miner, tile: obj.userData.tile });
      }
    }
  }

  const raycaster = new THREE.Raycaster();
  let onPickCb = null;
  canvas.addEventListener('click', onPickInternal);

  function setMiners(minersArray) {
    minersMap = new Map(minersArray.map((m) => [m.id, m]));
  }

  function applyEvent(ev) {
    if (!ev || !ev.kind) return;
    if (ev.kind === 'round_open') {
      if (ev.miners) setMiners(ev.miners);
      tileDeployed.fill(0);
      tileShown.fill(0);
      tileVel.fill(0);
      tileLastCount.fill(-1);
      while (charactersGroup.children.length > 0) {
        charactersGroup.remove(charactersGroup.children[0]);
      }
      charList.length = 0;
      setGhost(null);
      closed = false;
      winningTile = -1;
      tileDirty = true;
      fx.clear();
      pendingBursts.length = 0;
      ringActive = false;
      ringMesh.visible = false;
      shake = 0;
      punchStart = -1;
    } else if (ev.kind === 'deploy') {
      if (typeof ev.tile === 'number' && ev.tile >= 0 && ev.tile < 25) {
        tileDeployed[ev.tile] += ev.amount_lamports || 0;
        ensureCharacter(ev);
        tileDirty = true;
      }
    } else if (ev.kind === 'round_close') {
      closed = true;
      winningTile = ev.winning_tile;
      tileDirty = true;
      if (winningTile >= 0 && winningTile < 25) {
        const delays = [0, 0.15, 0.3];
        const counts = [250, 200, 150];
        for (let i = 0; i < 3; i++) {
          pendingBursts.push({
            at: t + delays[i],
            tile: winningTile,
            y: 0.8,
            color: 0xffcf5e,
            count: counts[i],
            speed: 5,
            up: 6,
            life: 1.2
          });
        }
      }
    } else if (ev.kind === 'motherlode') {
      if (typeof ev.tile === 'number' && ev.tile >= 0 && ev.tile < 25) {
        const tile = ev.tile;
        for (let i = 0; i < 10; i++) {
          pendingBursts.push({
            at: t + i * 0.12,
            tile,
            y: 1.2,
            color: i % 2 === 0 ? 0xbdf3ff : 0xffffff,
            count: 220,
            speed: 4,
            up: 11,
            life: 1.6
          });
        }
        ringMesh.position.set(tileX[tile], 0.32, tileZ[tile]);
        ringStart = t;
        ringActive = true;
        ringMesh.visible = true;
        ringMesh.material.opacity = 0.85;
        ringMesh.scale.set(1, 1, 1);
        shake = 0.9;
        punchStart = t;
      }
    }
  }

  const dtHistory = [];
  let frameCount = 0;

  function frame() {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(clock.getDelta(), 0.05);
    t += dt;

    updateStacks(dt);
    updateCharacters();
    processBursts();

    if (ringActive) {
      const p = (t - ringStart) / 1.1;
      if (p >= 1) {
        ringActive = false;
        ringMesh.visible = false;
      } else {
        const s = 1 + p * 8;
        ringMesh.scale.set(s, s, 1);
        ringMesh.material.opacity = 0.85 * (1 - p);
      }
    }

    if (tileDirty) updateTileColors();
    updateCamera(dt);
    fx.update(dt);
    renderer.render(scene, camera);

    dtHistory.push(dt);
    if (dtHistory.length > 60) dtHistory.shift();
    frameCount++;
    if (frameCount % 90 === 0 && dtHistory.length > 0) {
      let sum = 0;
      for (let i = 0; i < dtHistory.length; i++) sum += dtHistory[i];
      const avg = sum / dtHistory.length;
      if (avg > 0.019 && renderScale > 0.6) {
        renderScale = Math.max(0.6, renderScale - 0.15);
        applySize();
        fx.setCountScale(renderScale);
      } else if (avg < 0.0135 && renderScale < 1) {
        renderScale = Math.min(1, renderScale + 0.15);
        applySize();
        fx.setCountScale(renderScale);
      }
    }
  }

  function start() {
    if (running) return;
    running = true;
    clock.start();
    raf = requestAnimationFrame(frame);
  }

  function stop() {
    running = false;
    cancelAnimationFrame(raf);
  }

  function resize() {
    applySize();
  }

  function onPick(fn) {
    onPickCb = fn;
  }

  setMode('present');
  updateTileColors();

  return {
    setMiners,
    applyEvent,
    setGhost,
    setMode,
    onPick,
    start,
    stop,
    resize
  };
}
