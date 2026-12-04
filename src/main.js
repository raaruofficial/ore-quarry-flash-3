import { createScene } from './scene.js';
import { createRoundState, applyEvent, EventPlayer, loadFixtureRound, makeGhostOverlay, formatSol, formatOre } from './feed.js';

const $ = (id) => document.getElementById(id);
const fetchJson = (url) => fetch(url).then(r => r.json());
const scene = createScene($('pit'));

const BASE_URL = import.meta.env.BASE_URL;
const CYCLE = ['round-ordinary-1', 'round-ordinary-2', 'round-crowded', 'round-ordinary-3', 'round-motherlode'];
const CAPTIONS = {
  present: 'The mine, live now',
  replay: 'HAUNT — rounds past, replayed',
  ghost: 'NIGHTSHIFT — the model’s read, as ghosts',
  ambient: 'The mine, unwatched'
};

let mode = 'present';
let state = createRoundState();
let player = null;
let minersById = new Map();
let deployedMiners = new Set();
let lastTotalByMiner = new Map();
let roundCache = new Map();
let emitted = 0;
let totalEvents = 0;
let ghostApplied = false;
let cycleIdx = 0;
let scrubActive = false;
let bannerTimeout = null;

function normalizeMiners(data) {
  if (Array.isArray(data)) return data;
  return (data && data.miners) || [];
}

async function ensureMiners() {
  if (minersById.size) return;
  const data = await fetchJson(BASE_URL + 'fixtures/miners.json');
  const list = normalizeMiners(data);
  list.forEach(m => {
    if (m && m.id) minersById.set(m.id, m);
  });
  scene.setMiners(list);
}

function indexMiners(miners) {
  const list = normalizeMiners(miners);
  list.forEach(m => {
    if (m && m.id) minersById.set(m.id, m);
  });
  scene.setMiners(list);
}

async function loadRound(name) {
  player = null;
  let data = roundCache.get(name);
  if (!data) {
    data = await loadFixtureRound(fetchJson, name);
    roundCache.set(name, data);
  }
  const { events, miners } = data;
  indexMiners(miners);
  state = createRoundState();
  deployedMiners.clear();
  lastTotalByMiner.clear();
  scene.setGhost(null);
  ghostApplied = false;
  emitted = 0;
  totalEvents = events.length;
  hideBanner();
  updateFacts();
  player = new EventPlayer(events);
  player.setSpeed(parseFloat($('speed').value) || 1);
  player.onEvent(handleEvent);
  player.play();
  $('btn-play').textContent = 'Pause';
}

function handleEvent(ev) {
  applyEvent(state, ev);
  scene.applyEvent(ev);

  if (ev.kind === 'deploy') {
    deployedMiners.add(ev.miner);
    lastTotalByMiner.set(ev.miner, ev.miner_round_total_lamports);
  }

  emitted++;

  if (mode === 'ghost' && !ghostApplied && totalEvents > 0 && emitted * 2 >= totalEvents) {
    scene.setGhost(makeGhostOverlay(state, state.round || 1).tiles);
    ghostApplied = true;
  }

  if (ev.kind === 'round_close') {
    scene.setGhost(null);
    showBanner('Tile ' + ev.winning_tile + ' wins — ' + formatSol(ev.winning_tile_lamports) + ' SOL on the tile');
  }

  if (ev.kind === 'motherlode') {
    showBanner('MOTHERLODE — ' + formatOre(ev.amount_ore_atomic) + ' ORE on Tile ' + ev.tile);
  }

  if (ev.kind === 'round_open') {
    hideBanner();
  }

  updateFacts();
}

function showBanner(text) {
  const banner = $('banner');
  banner.textContent = text;
  banner.classList.add('show');
  if (bannerTimeout) clearTimeout(bannerTimeout);
  bannerTimeout = setTimeout(() => {
    banner.classList.remove('show');
  }, 4500);
}

function hideBanner() {
  $('banner').classList.remove('show');
}

function updateFacts() {
  $('fact-round').textContent = state.round ?? '—';
  $('fact-deployed').textContent = formatSol(state.total_deployed_lamports) + ' SOL';
  $('fact-miners').textContent = String(deployedMiners.size);
  $('fact-winner').textContent = state.closed ? 'Tile ' + state.winning_tile : '—';
  $('fact-motherlode').textContent = state.motherlode ? formatOre(state.motherlode.amount_ore_atomic) + ' ORE' : '—';

  $('tile-grid').innerHTML = state.tiles.map(t => (
    '<div class="trow' + (state.closed && state.winning_tile === t.tile ? ' win' : '') + '">' +
    '<span>T' + t.tile + '</span>' +
    '<span>' + formatSol(t.deployed_lamports) + ' SOL</span>' +
    '<span>' + t.miner_count + ' miners</span>' +
    '</div>'
  )).join('');
}

scene.onPick((hit) => {
  if (!hit) return;

  if (hit.miner != null) {
    const id = hit.miner;
    const m = minersById.get(id);
    if (!m) {
      $('detail-title').textContent = id;
      $('detail-body').textContent = 'Unknown miner';
    } else {
      $('detail-title').textContent = m.handle;
      $('detail-body').innerHTML = 'Rank #' + m.global_rank +
        '<br>Lifetime deployed: ' + formatSol(m.lifetime_deployed_lamports) + ' SOL' +
        '<br>Lifetime rewards: ' + formatOre(m.lifetime_rewards_ore_atomic) + ' ORE' +
        '<br>This round: ' + formatSol(lastTotalByMiner.get(id) || 0) + ' SOL';
    }
    return;
  }

  if (hit.tile != null) {
    const t = state.tiles.find(x => x.tile === hit.tile) || { deployed_lamports: 0, miner_count: 0 };
    const share = state.total_deployed_lamports > 0
      ? (100 * t.deployed_lamports / state.total_deployed_lamports).toFixed(1)
      : '0.0';
    $('detail-title').textContent = 'Tile ' + hit.tile;
    $('detail-body').innerHTML = 'Deployed: ' + formatSol(t.deployed_lamports) + ' SOL' +
      '<br>Miners: ' + t.miner_count +
      '<br>Share: ' + share + '%';
  }
});

function setMode(m) {
  mode = m;
  document.querySelectorAll('.mode-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.mode === m);
  });
  document.body.dataset.mode = m;
  $('mode-caption').textContent = CAPTIONS[m];
  scene.setMode(m);
  $('replay-controls').style.display = (m === 'replay' || m === 'ghost') ? 'flex' : 'none';
  if (m === 'replay' || m === 'ghost') {
    loadRound($('replay-select').value);
  } else {
    startCycle();
  }
}

function startCycle() {
  loadRound(CYCLE[cycleIdx % CYCLE.length]);
}

function frame(now) {
  if (player) player.tick(now);

  if ((mode === 'present' || mode === 'ambient') && player && player.finished) {
    cycleIdx++;
    startCycle();
  }

  if (player && (mode === 'replay' || mode === 'ghost') && !scrubActive) {
    $('scrub').value = player.durationMs
      ? String(Math.round(1000 * player.offsetMs / player.durationMs))
      : '0';
  }

  requestAnimationFrame(frame);
}

document.querySelectorAll('.mode-btn').forEach(btn => {
  btn.addEventListener('click', () => setMode(btn.dataset.mode));
});

$('btn-play').addEventListener('click', () => {
  if (!player) return;
  if (player.playing) {
    player.pause();
    $('btn-play').textContent = 'Play';
  } else {
    player.play();
    $('btn-play').textContent = 'Pause';
  }
});

$('replay-select').addEventListener('change', () => {
  if (mode === 'replay' || mode === 'ghost') loadRound($('replay-select').value);
});

$('speed').addEventListener('change', () => {
  if (player) player.setSpeed(parseFloat($('speed').value) || 1);
});

$('scrub').addEventListener('input', () => {
  if (player && player.durationMs > 0) {
    state = createRoundState();
    deployedMiners.clear();
    lastTotalByMiner.clear();
    scene.setGhost(null);
    ghostApplied = false;
    emitted = 0;
    updateFacts();
    player.seek(player.durationMs * Number($('scrub').value) / 1000);
  }
});

$('scrub').addEventListener('pointerdown', () => {
  scrubActive = true;
});

$('scrub').addEventListener('pointerup', () => {
  scrubActive = false;
});

$('scrub').addEventListener('pointercancel', () => {
  scrubActive = false;
});

window.addEventListener('pointerup', () => {
  scrubActive = false;
});

requestAnimationFrame(frame);

ensureMiners().then(() => {
  setMode('present');
  scene.start();
});
