// Level goals, ported from the C++ (CRealm::IsEndOfLevelGoalMet, realm.cpp;
// CFlag and CFlagbase, flag.cpp and flagbase.cpp; the score bar texts in
// localize.cpp). The mode numbers are CRealm::ScoringMode's.
//
// Psycho places the flags itself (spread out along the level's paths, far
// from the start), since its levels are built for every mode at once.
//
// This file is part of Psycho, derived from POSTAL (GPL v2); see LICENSE.

import { UNIT, PERSON_SCALE } from './consts.js';
import { propMesh } from './rig.js';
import { sfx } from './audio.js';

export const MODES = [
  { id: 0, key: 'standard', label: 'Standard', goal: (g) => `Kill ${g.goal.value}% of the hostiles` },
  { id: 1, key: 'timed', label: 'Timed', timed: true, goal: () => 'Score as many kills as possible in the time remaining' },
  { id: 2, key: 'timedgoal', label: 'Timed goal', timed: true, goal: () => 'Kill everyone before time runs out' },
  { id: 4, key: 'goal', label: 'Goal', goal: (g) => `Kill ${g.goals.killsGoal} people in as little time as possible` },
  { id: 6, key: 'checkpoint', label: 'Checkpoint', timed: true, flags: 'all', goal: () => 'Grab as many flags as possible before time runs out' },
  { id: 5, key: 'flag', label: 'Capture the flag', flags: 'one', goal: () => 'Capture the flag in as little time as possible' },
  { id: 3, key: 'timedflag', label: 'Timed flag', timed: true, flags: 'one', goal: () => 'Capture the flag before time runs out' },
];
export const modeByKey = (k) => MODES.find(m => m.key === k) || MODES[0];

const TIME_LIMIT = 3 * 60000;     // play.cpp's challenge levels set the clock in minutes
const CHECKPOINT_FLAGS = 6;
const FLAG_R = 16;                // CFlag smash radius
const BASE_R = 20;                // CFlagbase smash radius (lRadius 20)
const FLAG_REARM = 1000;          // CFlag::State_Burning: wait before it can be picked up again
const clock = (ms, up = false) => { const t = Math.max(0, (up ? Math.floor : Math.ceil)(ms / 1000)); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };

export class Goals {
  constructor(game, mode, realm) {
    this.game = game;
    this.mode = mode;
    this.timeLeft = mode.timed ? TIME_LIMIT : 0;
    this.flags = [];
    this.bases = [];
    this.flagsCaptured = 0;        // m_sFlagsCaptured: flags picked up
    this.baseCaptured = 0;         // m_sFlagbaseCaptured: flags brought home
    // CRealm::m_sKillsGoal for Goal: the hostiles there at the start.
    this.goalKills = game.hostiles;
    if (mode.flags) this.placeFlags(realm);
  }

  // Bouys far from the start and from each other (farthest-point picking).
  spots(realm, n) {
    const [dx, dz] = realm.dude;
    const pts = Object.values(realm.bouys);
    const out = [];
    const far = (p) => Math.min((p[0] - dx) ** 2 + (p[1] - dz) ** 2, ...out.map(q => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2));
    for (let i = 0; i < n && pts.length; i++) {
      let best = null, bd = -1;
      for (const p of pts) { const d = far(p); if (d > bd) { bd = d; best = p; } }
      out.push(best);
    }
    return out;
  }

  placeFlags(realm) {
    const g = this.game;
    if (this.mode.flags === 'all') {
      for (const [x, z] of this.spots(realm, CHECKPOINT_FLAGS)) this.flags.push(this.addFlag(x, z, 'rflag'));
    } else {
      const [[x, z]] = this.spots(realm, 1);
      this.flags.push(this.addFlag(x, z, 'bflag'));
      // The base sits near where the dude starts.
      const [dx, dz] = realm.dude;
      let best = null, bd = Infinity;
      for (const p of Object.values(realm.bouys)) {
        const d = Math.abs(Math.hypot(p[0] - dx, p[1] - dz) - 60);
        if (d < bd) { bd = d; best = p; }
      }
      const m = this.prop('bbase', best[0], best[1]);
      this.bases.push({ x: best[0], z: best[1], mesh: m });
    }
    g.hudDirty = true;
  }

  prop(name, x, z) {
    const m = propMesh(this.game.data, name, this.game.pal);
    m.scale.setScalar(UNIT * PERSON_SCALE * 2);
    m.position.set(x, 0, z);
    this.game.scene.add(m);
    return m;
  }

  addFlag(x, z, name) {
    return { x, z, mesh: this.prop(name, x, z), state: 'Guard', carried: false, home: false, rearm: 0 };
  }

  update(dt) {
    const g = this.game, d = g.dude, now = g.time;
    if (this.mode.timed && !g.over) {
      const was = Math.ceil(this.timeLeft / 1000);
      this.timeLeft = Math.max(0, this.timeLeft - dt);
      if (Math.ceil(this.timeLeft / 1000) !== was) g.hudDirty = true;
    } else if (!g.over) {
      if (Math.floor((g.time - dt) / 1000) !== Math.floor(g.time / 1000)) g.hudDirty = true;
    }
    for (const f of this.flags) {
      if (f.home) continue;
      if (f.state === 'Guard' && !d.dead && now > f.rearm && (f.x - d.x) ** 2 + (f.z - d.z) ** 2 < (FLAG_R + 10) ** 2) {
        // Picked up: it rides on the dude (CFlag State_Guard -> State_Patrol).
        f.state = 'Patrol';
        this.flagsCaptured++;
        sfx.pickup();
        g.say(this.mode.flags === 'all' ? `Flag ${this.flagsCaptured} of ${this.flags.length}` : 'You have the flag. Bring it back to the base!', 2500);
        g.hudDirty = true;
        if (this.mode.flags === 'all') { f.home = true; g.scene.remove(f.mesh); continue; }
      }
      if (f.state === 'Patrol') {
        // Burnt or blown up while carrying it: he drops it.
        if (d.dead || d.burning || d.blownT > now - 50) {
          f.state = 'Guard'; f.rearm = now + FLAG_REARM;
          this.flagsCaptured--;
          f.x = d.x; f.z = d.z;
          g.say('You dropped the flag!', 2000);
          g.hudDirty = true;
        } else {
          f.x = d.x - 6; f.z = d.z + 4;
          for (const b of this.bases) {
            if ((b.x - d.x) ** 2 + (b.z - d.z) ** 2 < (BASE_R + 10) ** 2) {
              f.home = true; f.x = b.x; f.z = b.z;
              this.baseCaptured++;
              sfx.pickup();
              g.say('Flag captured!', 3000);
              g.hudDirty = true;
            }
          }
        }
      }
      f.mesh.position.set(f.x, f.state === 'Patrol' && !f.home ? 10 : 0, f.z);
    }
  }

  // m_sPopulation counts births, dispensed people included.
  get population() { return this.game.people.length; }
  // Timed goal: everyone; Goal: the hostiles.
  get killsGoal() { return this.mode.id === 2 ? this.population : this.goalKills; }

  get deaths() { return this.game.people.filter(p => p.counted).length; }

  // CRealm::IsEndOfLevelGoalMet: true when the level is over, given whether
  // the player asked to finish.
  ended(endKey) {
    const g = this.game, t = this.timeLeft;
    switch (this.mode.id) {
      case 0: return g.allDown || (g.goalMet && endKey);
      case 1: return t <= 0 || this.population - this.deaths <= 0 || endKey;
      case 2: return t <= 0 || this.deaths >= this.killsGoal;
      case 3: return t <= 0 || this.baseCaptured >= 1;
      case 4: return this.deaths >= this.killsGoal;
      case 5: return this.baseCaptured >= 1;
      case 6: return t <= 0 || this.flagsCaptured >= this.flags.length || endKey;
    }
    return false;
  }

  // Did the player do what the mode asks (for the end screen)?
  get won() {
    switch (this.mode.id) {
      case 1: return true;
      case 2: return this.deaths >= this.killsGoal;
      case 3: case 5: return this.baseCaptured >= 1;
      case 6: return this.flagsCaptured > 0;
      default: return true;
    }
  }

  // The score bar (g_apszScoreDisplayText), as label/value pairs.
  hud() {
    const g = this.game, kills = g.killed();
    const elapsed = clock(g.time, true), left = clock(this.timeLeft);
    switch (this.mode.id) {
      case 1: return [['Time', left], ['Kills', this.deaths]];
      case 2: return [['Time', left], ['Kills', this.deaths], ['Left', this.population - this.deaths]];
      case 3: return [['Time', left], ['Flag', this.baseCaptured ? 'home' : this.flagsCaptured ? 'carried' : 'out']];
      case 4: return [['Kills', this.deaths], ['Left', Math.max(0, this.killsGoal - this.deaths)], ['Time', elapsed]];
      case 5: return [['Time', elapsed], ['Flag', this.baseCaptured ? 'home' : this.flagsCaptured ? 'carried' : 'out']];
      case 6: return [['Clock', left], ['Flags', this.flagsCaptured + '/' + this.flags.length]];
    }
    return [['Hostiles', g.hostiles - kills], ['Kills', kills + '/' + Math.ceil(g.hostiles * g.goal.value / 100)]];
  }

  // The end screen's score (score.cpp's challenge scores).
  summary() {
    const g = this.game;
    switch (this.mode.id) {
      case 1: return ['Kills', this.deaths];
      case 2: return ['Time left', clock(this.timeLeft)];
      case 3: return ['Time left', clock(this.timeLeft)];
      case 4: case 5: return ['Time', clock(g.time, true)];
      case 6: return ['Flags', this.flagsCaptured + '/' + this.flags.length];
    }
    return null;
  }

  dispose() {
    for (const f of this.flags) this.game.scene.remove(f.mesh);
    for (const b of this.bases) this.game.scene.remove(b.mesh);
  }
}
