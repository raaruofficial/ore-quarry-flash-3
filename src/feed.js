export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function sortEvents(events) {
  return (events || [])
    .map((ev, index) => ({ ev, index }))
    .sort((a, b) => {
      const seqA = a.ev && typeof a.ev.seq === "number" ? a.ev.seq : 0;
      const seqB = b.ev && typeof b.ev.seq === "number" ? b.ev.seq : 0;
      return seqA - seqB || a.index - b.index;
    })
    .map((item) => item.ev);
}

export function createRoundState() {
  return {
    round: null,
    miners: new Map(),
    tiles: Array.from({ length: 25 }, (_, tile) => ({
      tile,
      deployed_lamports: 0,
      miner_count: 0,
      miners: new Set(),
    })),
    total_deployed_lamports: 0,
    closed: false,
    winning_tile: null,
    motherlode: null,
    applied: 0,
  };
}

export function applyEvent(state, ev) {
  switch (ev && ev.kind) {
    case "round_open": {
      state.round = ev.round;
      state.miners = new Map((ev.miners || []).map((m) => [m.id, m]));
      for (const tile of state.tiles) {
        tile.deployed_lamports = 0;
        tile.miner_count = 0;
        tile.miners.clear();
      }
      if (Array.isArray(ev.tiles)) {
        for (let i = 0; i < ev.tiles.length; i++) {
          const entry = ev.tiles[i];
          const idx = Number.isInteger(entry.tile) ? entry.tile : i;
          const tile = state.tiles[idx];
          if (tile) {
            if (typeof entry.deployed_lamports === "number") {
              tile.deployed_lamports = entry.deployed_lamports;
            }
            if (typeof entry.miner_count === "number") {
              tile.miner_count = entry.miner_count;
            }
          }
        }
      }
      state.total_deployed_lamports = 0;
      state.closed = false;
      state.winning_tile = null;
      state.motherlode = null;
      break;
    }
    case "deploy": {
      const tile = state.tiles[ev.tile];
      if (tile) {
        tile.deployed_lamports += ev.amount_lamports;
        if (!tile.miners.has(ev.miner)) {
          tile.miners.add(ev.miner);
          tile.miner_count += 1;
        }
        state.total_deployed_lamports += ev.amount_lamports;
      }
      break;
    }
    case "round_close":
      state.closed = true;
      state.winning_tile = ev.winning_tile;
      break;
    case "motherlode":
      state.motherlode = {
        tile: ev.tile,
        amount_ore_atomic: ev.amount_ore_atomic,
      };
      break;
    default:
      break;
  }
  state.applied += 1;
  return state;
}

export class EventPlayer {
  constructor(events) {
    this.events = sortEvents(events || []);
    this.origin = this.events.length ? this.events[0].t : 0;
    this._durationMs =
      this.events.length > 1
        ? this.events[this.events.length - 1].t - this.origin
        : 0;
    this._playing = false;
    this._offsetMs = 0;
    this._nextIndex = 0;
    this._speed = 1;
    this._lastTickMs = null;
    this._listeners = [];
  }

  onEvent(fn) {
    this._listeners.push(fn);
    return () => {
      const i = this._listeners.indexOf(fn);
      if (i >= 0) this._listeners.splice(i, 1);
    };
  }

  play() {
    if (!this._playing) {
      this._playing = true;
      this._lastTickMs = null;
    }
    return this;
  }

  pause() {
    this._playing = false;
    this._lastTickMs = null;
    return this;
  }

  get playing() {
    return this._playing;
  }

  seek(offsetMs) {
    this._offsetMs = offsetMs;
    this._nextIndex = 0;
    this._lastTickMs = null;
    this._emitDue();
    return this;
  }

  _emitDue() {
    while (
      this._nextIndex < this.events.length &&
      this.events[this._nextIndex].t - this.origin <= this._offsetMs
    ) {
      const ev = this.events[this._nextIndex++];
      const listeners = this._listeners.slice();
      for (const fn of listeners) fn(ev);
    }
  }

  tick(nowMs) {
    if (!this._playing) return;
    if (this._lastTickMs == null) {
      this._lastTickMs = nowMs;
      this._emitDue();
      return;
    }
    const dt = Math.max(0, nowMs - this._lastTickMs);
    this._lastTickMs = nowMs;
    this._offsetMs += dt * this._speed;
    this._emitDue();
  }

  setSpeed(x) {
    this._speed = x;
    return this;
  }

  get offsetMs() {
    return this._offsetMs;
  }

  get durationMs() {
    return this._durationMs;
  }

  get finished() {
    return this._nextIndex >= this.events.length;
  }
}

export async function loadFixtureRound(fetchJson, name) {
  const [events, miners] = await Promise.all([
    fetchJson(import.meta.env.BASE_URL + "fixtures/rounds/" + name + ".json"),
    fetchJson(import.meta.env.BASE_URL + "fixtures/miners.json"),
  ]);
  return { events, miners };
}

export function makeGhostOverlay(state, seed) {
  const rand = mulberry32(seed);
  const source = state.tiles || [];
  let highTile = 0;
  let max = -Infinity;
  for (let i = 0; i < source.length; i++) {
    const deployed = source[i]?.deployed_lamports || 0;
    if (deployed > max) {
      max = deployed;
      highTile = i;
    }
  }
  const tiles = {};
  for (let i = 0; i < 25; i++) {
    let score = 8500 + Math.floor(rand() * 3500);
    if (i === highTile && score >= 9500) score = 8800;
    tiles[i] = score;
  }
  return { tiles, expires_at: Date.now() + 60000 };
}

export function formatSol(lamports) {
  return (lamports / 1e9).toFixed(4);
}

export function formatOre(atomic) {
  return (atomic / 1e11).toFixed(2);
}
