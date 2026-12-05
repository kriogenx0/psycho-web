// The classic game's rules, ported from the C++:
//   CDoofus / CPerson (doofus.cpp, person.cpp)   enemies and bystanders
//   CDude (dude.cpp)                             the player
//   CCharacter::FireBullets (character.cpp)      bullets and the damage chart
//   CGrenade, CExplode, CBarrel, CPowerUp        thrown weapons, blasts, pickups
// Units: realm units (x, z = plan y * sqrt 2), angles in engine degrees
// (0 = +x / east, 90 = -z / north), time in ms of game time.

import * as THREE from 'three';
import { CHEST, UNIT, PERSON_SCALE } from './consts.js';
import { Rig, propMesh, WEAPON_PROP } from './rig.js';
import { LogicTable, NavNet, A } from './logic.js';
import { sfx } from './audio.js';
import { Traffic } from './traffic.js';
import { Arsenal, BURN_DURATION, MINE_KINDS, MINE_LABEL } from './weapons.js';
import { Sentry, SENTRY } from './sentry.js';
import { Goals, MODES } from './goals.js';

const D2R = Math.PI / 180;
const mod360 = (a) => ((a % 360) + 360) % 360;
const atanDeg = (dz, dx) => mod360(Math.atan2(dz, dx) / D2R);   // rspATan(dz, dx)
const rnd = (n) => Math.floor(Math.random() * n);               // GetRandom() % n

// --- constants from the C++ ---------------------------------------------------
const DOOFUS = {
  accUser: 150, accDrag: 80, maxVelFore: 80, marchVel: 20,
  guardDistSQ: 300 * 300, minFightSQ: 80 * 80, medFightSQ: 200 * 200, maxFightSQ: 400 * 400,
  alignTime: 100, reseekTime: 15000, stuckRecovery: 5000, stuckLimit: 3, yellRadius: 150,
  helpingTimeout: 1000, delayShootTimeout: 0, nearDeathHP: 31,
};
const DUDE = { accUser: 1000, accDrag: 1000, maxFore: 85, maxForeFast: 120, hp: 500, msBetweenBullets: 1000 / 6 };
const BULLET_RANGE = 400, SHELL_RANGE = 200, SHOTS_PER_SHELL = 7, FIRE_SWAY_Y = 15;
// ms_asBulletDamageChart[shooterIsDude<<3 | targetIsDude<<2 | weapon]
const DAMAGE = [10, 10, 10, 10, 10, 10, 10, 7, 10, 15, 8, 10, 10, 10, 10, 10];
const WEAPON_KIND = { CPistolID: 0, CSmallPistolID: 0, CMachineGunID: 1, CUziID: 1, CAutoRifleID: 1, CShotGunID: 2, CDoubleBarrelID: 2, CAssaultWeaponID: 3 };
const SHOOT_INTERVAL = { CShotGunID: 2000, CDoubleBarrelID: 2000, CUziID: 100, CAutoRifleID: 100, CMachineGunID: 100, CAssaultWeaponID: 100, CSmallPistolID: 300, CPistolID: 300 };
const GRAVITY = -(25 * 9.8);                     // reality.h, pixels/s^2
const GRENADE = { vertVel: 30, horizVel: 200, fuse: 1500, drag: 300, minBounce: 40, bounce: -0.2 };
const BLAST_RADIUS = 30;                          // CExplode::ms_sBlastRadius
// CPylon / CDoofus pylon logic: ms_lDetectionRadius, ms_lRunShootInterval;
// a pylon counts as triggered while the dude is inside its trigger area
// (painted by the level designer in the C++; here a radius around it).
const PYLON = { detect: 100, runShootInterval: 2000, triggerR: 260 };
const HIT_R = 10;                                 // a person's collision sphere (on the ground plane)
// Cover (Alex, 2026-12-04: "Enemies should duck and cover, and run when they
// see the main character. They can fire from cover and so can you."). Not in
// the C++, whose Popout/Hide actions needed pylons these levels don't have.
// Bullets fly at muzzle height (31), so anything lower is cover you can shoot
// over standing and hide behind ducking.
const COVER = {
  duckH: 9,          // a ducked body's height: terrain above this hides it
  guard: 70,         // ...if it's within this distance in front of the body
  sight: 420,        // how far enemies spot the player
  runVel: 125,       // sprinting to cover
  eye: 31,
};
// CStockPile items (StockPile.h order), as the realm's powerups name them.
const ITEM = ['bullets', 'grenades', 'cocktails', 'missiles', 'napalms', 'shells', 'fuel', 'mines', 'health',
  'heatseekers', 'machinegun', 'launcher', 'shotgun', 'spraycannon', 'flamer', 'napalmer', 'deathwad',
  'doublebarrel', 'kevlar', 'backpack'];
const ITEM_PROP = { health: 'health', bullets: 'ammo', grenades: 'grenadeicon', cocktails: 'cocktail', missiles: 'missileicon',
  napalms: 'napalmicon', shells: 'shotshells', fuel: 'fuel', mines: 'minecrate', heatseekers: 'gmissileicon',
  machinegun: 'machinegun', launcher: 'launcher', shotgun: 'shotgun', spraycannon: 'spraygun', flamer: 'flmthrower',
  napalmer: 'napalmer', deathwad: 'launcher', doublebarrel: 'shotgun', kevlar: 'kevlarvest', backpack: 'backpack' };
// Weapons that come with ammo when picked up, and the ammo they use.
const WEAPON_ITEM = { machinegun: ['bullets', 50], launcher: ['missiles', 3], shotgun: ['shells', 10],
  spraycannon: ['shells', 10], flamer: ['fuel', 50], napalmer: ['napalms', 3], deathwad: ['missiles', 3],
  doublebarrel: ['shells', 10] };
// CStockPile::ms_stockpileMax and ms_stockpileBackPackMax.
const STOCK_MAX = { grenades: 10, cocktails: 10, missiles: 5, napalms: 5, bullets: 100, shells: 50, fuel: 250, mines: 5, heatseekers: 5, kevlar: 100 };
const STOCK_MAX_PACK = { grenades: 20, cocktails: 20, missiles: 15, napalms: 15, bullets: 100, shells: 100, fuel: 500, mines: 10, heatseekers: 15, kevlar: 100 };
const KEVLAR_PROTECTION_MULTIPLIER = 3;

// CDude::WeaponType: the player's weapons, on keys 1-9 and 0. has: the
// launcher it needs; min: ammo it takes per shot.
export const DUDE_WEAPONS = [
  { id: 'machinegun', label: 'Machine gun', ammo: null, prop: 'machinegun' },
  { id: 'shotgun', label: 'Shotgun', ammo: 'shells', has: 'shotgun', prop: 'shotgun', alt: 'double' },
  { id: 'spray', label: 'Spray cannon', ammo: 'shells', has: 'spraycannon', prop: 'spraygun' },
  { id: 'grenade', label: 'Grenades', ammo: 'grenades', prop: 'grenade' },
  { id: 'molotov', label: 'Molotovs', ammo: 'cocktails', prop: 'cocktail' },
  { id: 'rocket', label: 'Rockets', ammo: 'missiles', has: 'launcher', prop: 'launcher' },
  { id: 'seeker', label: 'Heat seekers', ammo: 'heatseekers', has: 'launcher', prop: 'launcher' },
  { id: 'napalm', label: 'Napalm', ammo: 'napalms', has: 'napalmer', prop: 'napalmer' },
  { id: 'flamer', label: 'Flamethrower', ammo: 'fuel', has: 'flamer', prop: 'flmthrower' },
  { id: 'mine', label: 'Mines', ammo: 'mines', prop: null },
  { id: 'double', label: 'Double barrel', ammo: 'shells', has: 'doublebarrel', prop: 'shotgun', min: 2, hidden: true },
];
const DW = Object.fromEntries(DUDE_WEAPONS.map(w => [w.id, w]));
const MS_BETWEEN_SPRAYS = 100, MS_BETWEEN_FLAMES = 33, MS_LAUNCH = 650;

const tmpV = new THREE.Vector3();

// --- characters -----------------------------------------------------------------

class Character {
  constructor(game, x, z, rot, family, scheme, weaponProp) {
    this.game = game;
    this.x = x; this.z = z; this.y = 0;
    this.rot = rot;
    this.vel = 0; this.acc = 0; this.drag = 0;
    this.rig = new Rig(game.data, game.pal, family, scheme, weaponProp);
    game.scene.add(this.rig.group);
    this.anim = 'stand'; this.animTime = 0; this.animLoop = true;
    this.dead = false;
  }

  setAnim(name, loop = true, keepTime = false) {
    if (this.anim !== name) { this.anim = name; if (!keepTime) this.animTime = 0; }
    this.animLoop = loop;
  }

  animDone() { return this.animTime > this.rig.duration(this.anim); }

  // CThing3d::DeluxeUpdatePosVel along this.rot, blocked by terrain.
  // Returns true if it moved.
  updatePosVel(dt, maxFore, maxBack = -maxFore, rotDeg = this.rot) {
    const s = dt / 1000;
    if (this.acc) this.vel += this.acc * s;
    else if (this.drag) {
      const v0 = this.vel;
      this.vel += this.drag * s;
      if (Math.sign(v0) !== Math.sign(this.vel)) this.vel = 0;
    }
    this.vel = Math.max(maxBack, Math.min(maxFore, this.vel));
    if (!this.vel) return false;
    const d = this.vel * s, a = rotDeg * D2R;
    const nx = this.x + Math.cos(a) * d, nz = this.z - Math.sin(a) * d;
    const w = this.game.world;
    if (w.canStand(nx, nz, this.y)) { this.x = nx; this.z = nz; return true; }
    return false;
  }

  place(dt) {
    this.rig.pose(this.anim, this.animTime, this.animLoop);
    const g = this.rig.group;
    g.position.set(this.x, this.y, this.z);
    g.rotation.y = this.rot * D2R;
  }

  muzzle() { return this.rig.muzzle(tmpV).clone(); }

  remove() { this.game.scene.remove(this.rig.group); }
}

// CDoofus + CPerson.
export class Person extends Character {
  constructor(game, spec, info) {
    const weapon = spec.weapon && spec.weapon !== 'None' ? spec.weapon : (info.weapon !== 'TotalIDs' ? info.weapon : null);
    super(game, spec.x, spec.z, spec.rot, info.base, info.scheme || 0, weapon ? WEAPON_PROP[weapon] : null);
    this.info = info;
    this.type = spec.type;
    this.civilian = info.life === 'Civilian';
    this.weaponType = weapon || 'TotalIDs';
    this.hp = info.hp;
    this.logic = game.logic[spec.logic] || game.logic.hostile;
    this.state = 'Guard';
    this.action = A.Guard; this.suggested = A.Guard;
    this.timer = game.time + 500;
    this.evalTimer = game.time + rnd(500);
    this.shootTimer = 0;
    this.shotTimeout = 0;
    this.stuckTimeout = 0;
    this.stuckCounter = 0;
    this.alignTimer = 0;
    this.lastHelpCall = 0;
    this.panic = false;
    this.guardTimeout = info.guardTimeout;
    this.runShootInterval = info.runShootInterval || PYLON.runShootInterval;
    this.shotReactionTimeout = info.shotTimeout;
    this.acc = DOOFUS.accUser;
    this.nextState = 'Guard';
    this.prevState = 'Guard'; this.prevAnim = 'stand';
    this.destState = 'Guard';
    this.destBouy = 0; this.nextBouy = 0; this.nextX = this.x; this.nextZ = this.z;
    this.rotateDir = 0;
    this.recentlyStuck = false;
    this.distRemaining = 0;
    this.usBlood = 0;
    this.bitsAlmostDead = false;
    this.spotted = false;
    this.coverTimer = 0;     // no new cover search before this
    this.coverX = 0; this.coverZ = 0; this.pops = 0;
    this.pylonUser = spec.logic === 'pylon';   // placed at a pylon: the classic pop-out men
    this.pylonStart = null; this.pylonEnd = null;
  }

  get ducked() { return this.state === 'CoverHold' && this.anim === 'crouch'; }

  get canCover() { return this.hostile && this.weaponType !== 'TotalIDs' && !this.pylonUser; }

  get burning() { return this.state === 'Burning'; }

  // Can this person see the dude (eye-level line, within sight range)?
  sees(d) {
    if (!d || d.dead) return false;
    const dist = Math.hypot(d.x - this.x, d.z - this.z);
    if (dist > COVER.sight) return false;
    const ang = atanDeg(this.z - d.z, d.x - this.x);
    return this.game.world.clearDistance(this.x, COVER.eye, this.z, ang, dist, 4) >= dist - 6;
  }

  // Is a body ducking at (x, z) hidden from the dude by something low in front?
  coveredAt(x, z, d) {
    const w = this.game.world, ang = atanDeg(z - d.z, d.x - x);
    const a = ang * D2R, dx = Math.cos(a), dz = -Math.sin(a);
    for (let s = 8; s <= COVER.guard; s += 3) {
      if (w.heightAt(x + dx * s, z + dz * s) > COVER.duckH || (w.blockers.length && w.blockedAt(x + dx * s, z + dz * s, COVER.duckH))) return true;
    }
    return false;
  }

  // A spot near by, reachable in a straight run, that hides a ducking body
  // from the dude; best if it also lets this person pop up and shoot.
  findCover(d) {
    const g = this.game, w = g.world;
    let best = null;
    const base = rnd(360);
    for (const r of [45, 85, 130, 180]) {
      for (let k = 0; k < 16; k++) {
        const a = (base + k * 22.5) * D2R;
        const x = this.x + Math.cos(a) * r, z = this.z - Math.sin(a) * r;
        if (!w.canStand(x, z, 0)) continue;
        const dd = Math.hypot(d.x - x, d.z - z);
        if (dd < 90 || dd > COVER.sight + 40) continue;
        if (!this.coveredAt(x, z, d)) continue;
        if (g.people.some(p => p !== this && p.state.startsWith('Cover') && Math.hypot(p.coverX - x, p.coverZ - z) < 26)) continue;
        // Straight run there.
        let ok = true;
        for (let s = 8; s < r && ok; s += 8) ok = w.canStand(this.x + Math.cos(a) * s, this.z - Math.sin(a) * s, 0);
        if (!ok) continue;
        const ang = atanDeg(z - d.z, d.x - x);
        const shoot = w.clearDistance(x, COVER.eye, z, ang, dd, 4) >= dd - 6;
        const score = r + (shoot ? 0 : 160) + Math.abs(dd - 220) * 0.3;
        if (!best || score < best.score) best = { x, z, score };
      }
    }
    return best;
  }

  takeCover(d) {
    const c = this.findCover(d);
    this.coverTimer = this.game.time + 2500 + rnd(1500);
    if (!c) return false;
    this.coverX = c.x; this.coverZ = c.z;
    this.state = 'CoverRun';
    this.timer = this.game.time + 4000;
    this.acc = DOOFUS.accUser * 3;
    this.vel = Math.max(this.vel, 60);
    this.setAnim('run');
    return true;
  }

  get hostile() { return !this.civilian; }

  nearestDude() { return this.game.nearestDude(this); }

  sqDistanceToDude() {
    const d = this.nearestDude();
    return d ? (d.x - this.x) ** 2 + (d.z - this.z) ** 2 : 0;
  }

  findDirection() {
    const d = this.nearestDude();
    return d ? atanDeg(this.z - d.z, d.x - this.x) : this.rot;
  }

  // CDoofus::TryClearDirection: is a 200 unit path in this direction walkable?
  tryClearDirection(rot, variance) {
    let r = rot;
    for (let tries = 0; tries < 2; tries++) {
      if (this.pathClearDir(r, 200)) return r;
      r = tries === 0 ? mod360(r + variance / 2) : mod360(r - variance);
    }
    return null;
  }

  pathClearDir(rot, range) {
    const w = this.game.world, a = rot * D2R;
    for (let s = 10; s <= range; s += 10) {
      if (!w.canStand(this.x + Math.cos(a) * s, this.z - Math.sin(a) * s, this.y)) return false;
    }
    return true;
  }

  // CDoofus::TryClearShot: terrain only, from the muzzle, to the dude's range.
  tryClearShot(rot, variance) {
    const m = this.muzzle();
    const range = Math.sqrt(this.sqDistanceToDude());
    let r = rot;
    for (let tries = 0; tries < 2; tries++) {
      if (this.game.world.clearDistance(m.x, m.y, m.z, r, range, 3) >= range - 3) return true;
      r = tries === 0 ? mod360(r + variance / 2) : mod360(r - variance);
    }
    return false;
  }

  reevaluate() {
    if (this.suggested === this.action || ['BlownUp', 'Die', 'Dead', 'Writhing'].includes(this.state)) return false;
    switch (this.suggested) {
      case A.Guard:
        if (!['stand', 'crouch', 'search', 'idle'].includes(this.anim)) this.setAnim('stand');
        this.state = 'Guard'; this.action = A.Guard; return true;
      case A.Advance:
        if (this.action !== A.AdvanceHold) { this.state = 'Hunt'; this.action = A.Advance; return true; }
        return false;
      case A.Retreat: this.state = 'Retreat'; this.action = A.Retreat; return true;
      case A.Engage: this.state = 'Engage'; this.action = A.Engage; return true;
      case A.Walk: this.state = 'WalkBegin'; this.action = A.Walk; return true;
      case A.March: this.state = 'March'; this.action = A.March; return true;
      case A.Panic: this.state = 'PanicBegin'; this.action = A.Panic; return true;
      case A.Help: this.state = 'Helping'; this.action = A.Help; this.timer = 0; return true;
      // CDoofus::ReevaluateState: the pylon actions, when a pylon of the
      // right kind is near.
      case A.Popout:
        if (this.pylonDetect() !== 'popout') return false;
        this.pylonStart = this.pylonNear;
        this.pylonEnd = this.pylonStart.next;
        this.goTo(this.pylonStart); this.state = 'PopBegin'; this.action = A.Popout; return true;
      case A.RunShoot:
        if (this.pylonDetect() !== 'runshoot') return false;
        this.pylonStart = this.pylonNear;
        this.pylonEnd = this.pylonStart.next;
        this.goTo(this.pylonStart); this.state = 'RunShootBegin'; this.action = A.RunShoot; return true;
      case A.Hide:
        if (this.pylonDetect() !== 'safety') return false;
        this.pylonStart = this.pylonNear;
        this.goTo(this.pylonStart); this.state = 'HideBegin'; this.action = A.Hide; return true;
      default: return false;
    }
  }

  // --- pylons (CDoofus::Logic_PylonDetect and the pylon states) ----------------
  goTo(p) { this.nextX = p.x; this.nextZ = p.z; }

  // The closest pylon within the detection radius that he can walk straight
  // to: 'popout', 'runshoot', 'safety' or null.
  pylonDetect() {
    let best = null, bd = PYLON.detect ** 2;
    for (const p of this.game.pylons) {
      const d = (p.x - this.x) ** 2 + (p.z - this.z) ** 2;
      if (d < bd) { bd = d; best = p; }
    }
    if (!best || !this.game.world.pathClear(this.x, this.y, this.z, best.x, best.z, 3, 0)) return null;
    this.pylonNear = best;
    return best.kind;
  }

  // Run towards (nextX, nextZ); true once there (within sqrt 300).
  pylonRun(dt, turnAround = true) {
    const now = this.game.time, x0 = this.x, z0 = this.z;
    if (this.anim !== 'run') this.setAnim('run');
    this.animTime += dt;
    if (now > this.alignTimer) {
      this.rot = atanDeg(-(this.nextZ - this.z), this.nextX - this.x);
      this.alignTimer = now + 100;
      this.rotateDir = rnd(2);
    }
    this.acc = DOOFUS.accUser;
    this.updatePosVel(dt, DOOFUS.maxVelFore);
    if (turnAround && this.x === x0 && this.z === z0) {
      this.rot = mod360(this.rot + (this.rotateDir ? 20 : -20));
      this.alignTimer = now + 100;
    }
    return (this.x - this.nextX) ** 2 + (this.z - this.nextZ) ** 2 < 300;
  }

  idle(dt) {
    if (this.anim !== 'stand' && this.anim !== 'idle') this.setAnim('stand');
    this.animTime += dt;
    if (this.animDone()) this.setAnim(Math.random() < 0.3 ? 'idle' : 'stand');
    this.vel = 0;
  }

  s_PopBegin(dt) {
    this.action = A.Popout;
    if (this.pylonRun(dt)) { this.state = 'PopWait'; this.vel = 0; }
  }

  s_PopWait(dt) {
    this.idle(dt);
    this.rot = this.findDirection();
    if (this.reevaluate()) { this.pylonStart = null; return; }
    if (this.game.time > this.timer && this.pylonStart.triggered()) {
      this.goTo(this.pylonEnd);
      this.state = 'Popout';
    }
  }

  s_Popout(dt) {
    if (!this.pylonRun(dt, false)) return;
    // Out in the open: shoot, then back behind the pylon for 2-4 s.
    this.timer = this.game.time + 2000 + rnd(2000);
    this.goTo(this.pylonStart);
    this.vel = 0;
    this.startShoot('PopBegin');
  }

  s_RunShootBegin(dt) {
    if (!this.pylonRun(dt)) return;
    this.goTo(this.pylonEnd);
    this.rot = atanDeg(-(this.nextZ - this.z), this.nextX - this.x);
    this.timer = this.game.time + this.runShootInterval;
    this.state = 'RunShootWait';
    this.vel = 0;
  }

  s_RunShoot(dt) {
    if (this.reevaluate()) { this.pylonStart = null; return; }
    const now = this.game.time;
    if (now > this.timer && this.nearestDude()) {
      // Shoot on the run (Logic_ShootRun), then carry on.
      this.timer = now + this.runShootInterval;
      this.runRot = this.rot;
      this.startShoot('RunShoot');
      this.state = 'ShootRun';
      return;
    }
    if (this.pylonRun(dt, false)) {
      this.state = 'RunShootWait';
      this.timer = now + this.guardTimeout;
      this.vel = 0;
      this.rot = atanDeg(-(this.pylonEnd.z - this.z), this.pylonEnd.x - this.x);
    }
  }

  s_ShootRun(dt) {
    const aim = this.rot;
    this.s_Shoot(dt);
    // Keep running towards the pylon while the shot plays.
    this.acc = DOOFUS.accUser;
    this.updatePosVel(dt, DOOFUS.maxVelFore, -DOOFUS.maxVelFore, this.runRot);
    this.rot = aim;
  }

  s_RunShootWait(dt) {
    this.idle(dt);
    if (this.game.time > this.timer && this.pylonStart.triggered()) {
      [this.pylonStart, this.pylonEnd] = [this.pylonEnd, this.pylonStart];
      this.goTo(this.pylonStart);
      this.state = 'RunShoot';
      this.vel = 0;
    }
  }

  s_HideBegin(dt) {
    if (this.pylonRun(dt)) { this.state = 'Hide'; this.vel = 0; }
  }

  s_Hide(dt) {
    this.idle(dt);
    this.reevaluate();
  }

  startShoot(next) {
    const wt = this.weaponType;
    this.shootClip = wt === 'CGrenadeID' || wt === 'CFirebombID' ? 'grenade'
      : wt === 'CRocketID' || wt === 'CHeatseekerID' || wt === 'CNapalmID' ? 'missile' : 'shoot';
    this.setAnim(this.shootClip, false);
    this.rot = this.findDirection();
    this.state = 'Shoot';
    this.nextState = next;
    this.thrown = false;
  }

  update(dt) {
    const g = this.game, now = g.time;
    if (this.state === 'Dead') { this.place(dt); return; }
    // Spotting the dude: run for cover (see COVER).
    const covering = this.state === 'CoverRun' || this.state === 'CoverHold';
    if (!covering && this.canCover && now > this.coverTimer &&
        !['BlownUp', 'Die', 'Writhing', 'Dead', 'Shot', 'Shoot', 'Burning'].includes(this.state)) {
      const d = this.nearestDude();
      if (this.sees(d)) {
        if (!this.spotted) { this.spotted = true; this.rot = this.findDirection(); }
        this.takeCover(d);
      } else this.coverTimer = now + 400;
    }
    if (now > this.evalTimer && !covering && !['BlownUp', 'Die', 'Writhing', 'Dead', 'Burning'].includes(this.state)) {
      this.evalTimer = now + 500 + rnd(500);
      this.logic.evaluate(this);
    }
    const fn = this['s_' + this.state.replace(/Next$/, 'Next')];
    switch (this.state) {
      case 'HuntNext': case 'MoveNext': case 'MarchNext': case 'WalkNext': this.s_MoveNext(dt); break;
      default: if (fn) fn.call(this, dt); else this.state = 'Guard';
    }
    this.place(dt);
  }

  // --- states ---------------------------------------------------------------
  s_Guard(dt) {
    const now = this.game.time;
    this.action = A.Guard;
    this.rot = this.findDirection();
    // RunIdleAnimation.
    if (this.anim !== 'stand' && this.anim !== 'idle') this.setAnim('stand');
    this.animTime += dt;
    if (this.anim === 'stand' && this.animDone() && Math.random() < 0.3) this.setAnim('idle');
    else if (this.anim === 'idle' && this.animDone()) this.setAnim('stand');
    if (now > this.timer) {
      this.timer = now + this.guardTimeout;
      if (this.nearestDude() && this.sqDistanceToDude() < DOOFUS.guardDistSQ && this.weaponType !== 'TotalIDs') {
        if (this.tryClearShot(this.rot, 20)) { this.startShoot('Guard'); this.timer = now + 1000; }
      }
    } else this.reevaluate();
  }

  s_Shoot(dt) {
    const g = this.game, now = g.time;
    const wt = this.weaponType;
    if (wt in WEAPON_KIND) {
      const ev = this.rig.event(this.shootClip, this.animTime);
      if (ev > 0 && now > this.shootTimer) {
        g.fireBullets(this);
        this.shootTimer = now + (SHOOT_INTERVAL[wt] || 300);
      }
    } else if (wt === 'CFirestreamID') {
      // Flamethrower: a stream of fireballs while the clip plays.
      if (now > this.shootTimer) { g.arsenal.flame(this); this.shootTimer = now + 50; }
    } else if (wt !== 'TotalIDs') {
      // WhileHoldingWeapon: release on the clip's event.
      if (!this.thrown && this.rig.event(this.shootClip, this.animTime) >= 2) {
        this.thrown = true;
        const d = this.nearestDude();
        const range = d ? Math.sqrt(this.sqDistanceToDude()) : 200;
        if (wt === 'CGrenadeID') g.throwGrenade(this, range);
        else if (wt === 'CFirebombID') g.arsenal.firebomb(this, range);
        else if (wt === 'CNapalmID') g.arsenal.napalm(this, range);
        else if (wt === 'CRocketID' || wt === 'CHeatseekerID') g.arsenal.rocket(this, wt === 'CHeatseekerID');
      }
    }
    if (this.animDone() || wt === 'TotalIDs') this.state = this.nextState;
    else this.animTime += dt;
  }

  s_DelayShoot() {
    const now = this.game.time;
    if (now > this.timer) {
      if (this.tryClearShot(this.rot, 20) && this.nearestDude()) this.startShoot(this.nextState);
      else this.state = this.nextState;
    }
  }

  s_Engage() {
    this.rot = this.findDirection();
    this.state = 'PositionSet';
    this.stuckCounter = 0;
  }

  s_PositionSet() {
    if (this.reevaluate()) return;
    const now = this.game.time;
    const varRot = rnd(40);
    let target = this.sqDistanceToDude();
    if (target < DOOFUS.minFightSQ || target > DOOFUS.maxFightSQ) target = DOOFUS.medFightSQ;
    let found = null, turn = 0;
    for (let k = 0; k < 8 && found === null; k++) {
      let test;
      switch (k) {
        case 0: test = varRot & 1 ? this.rot + 40 + varRot : this.rot - 40 - varRot; turn = 40 + varRot; break;
        case 1: test = varRot & 1 ? this.rot - 40 - varRot : this.rot + 40 + varRot; break;
        case 2: test = varRot & 1 ? this.rot + 20 + varRot : this.rot - 20 - varRot; turn = 20 + varRot; break;
        case 3: test = varRot & 1 ? this.rot - 20 - varRot : this.rot + 20 + varRot; break;
        case 4: test = this.rot + 95; break;
        case 5: test = this.rot - 95; break;
        case 6: test = this.rot; break;
        default: test = this.rot + 180;
      }
      const r = this.tryClearDirection(mod360(test), 30);
      if (r !== null) {
        found = r;
        if (k < 4) {
          this.distRemaining = 2 * Math.PI * Math.sqrt(target) * ((180 - 2 * turn) / 360);
          this.timer = now + 1000 * (this.distRemaining / DOOFUS.maxVelFore);
        } else this.timer = 800 + rnd(400);   // (sic: not added to the time, as in the original)
      }
    }
    if (found !== null) {
      this.rot = found;
      this.acc = DOOFUS.accUser;
      this.state = 'PositionMove';
      this.setAnim('run');
    } else {
      this.rot = this.findDirection();
      if (this.nearestDude()) {
        this.state = 'DelayShoot';
        this.timer = now + DOOFUS.delayShootTimeout;
        this.nextState = 'PositionSet';
        if (++this.stuckCounter > DOOFUS.stuckLimit) {
          this.stuckCounter = 0;
          this.stuckTimeout = now + DOOFUS.stuckRecovery;
          this.reevaluate();
        }
      }
    }
  }

  s_PositionMove(dt) {
    const now = this.game.time;
    if (now > this.timer) {
      this.rot = this.findDirection();
      if (this.tryClearShot(this.rot, 20) && this.nearestDude() && this.weaponType !== 'TotalIDs') this.startShoot('PositionSet');
      else this.state = 'PositionSet';
    } else {
      const moved = this.updatePosVel(dt, DOOFUS.maxVelFore);
      this.animTime += dt;
      if (this.vel !== 0 && !moved) this.rot = mod360(this.rot + ((this.rot | 0) & 1 ? 20 : -20));
    }
  }

  s_CoverRun(dt) {
    const now = this.game.time;
    const dx = this.coverX - this.x, dz = this.coverZ - this.z;
    if (Math.hypot(dx, dz) < 6 || now > this.timer) {
      this.state = 'CoverHold';
      this.pops = 2 + rnd(3);
      this.vel = 0; this.acc = 0;
      return;
    }
    this.rot = atanDeg(-dz, dx);
    if (!this.updatePosVel(dt, COVER.runVel)) { this.timer = Math.min(this.timer, now + 300); this.vel = 0; }
    this.animTime += dt * 1.4;
  }

  // Duck behind cover, pop up to shoot, duck again; move on when flanked.
  s_CoverHold(dt) {
    const now = this.game.time, d = this.nearestDude();
    this.rot = this.findDirection();
    if (this.anim !== 'crouch') {
      this.setAnim('crouch', false);
      this.timer = now + 700 + rnd(1300);
    }
    this.animTime += dt;
    if (now < this.timer) return;
    if (!d || d.dead) { this.leaveCover(); return; }
    if (--this.pops < 0 || !this.coveredAt(this.x, this.z, d)) {
      if (!this.takeCover(d)) this.leaveCover();
      return;
    }
    // Pop up: is the line clear at standing muzzle height?
    const range = Math.sqrt(this.sqDistanceToDude());
    if (this.game.world.clearDistance(this.x, COVER.eye, this.z, this.rot, range, 3) >= range - 6) this.startShoot('CoverHold');
    else this.timer = now + 600 + rnd(600);
  }

  leaveCover() {
    this.state = 'Engage'; this.action = A.Engage; this.suggested = A.Engage;
    this.coverTimer = this.game.time + 3000;
  }

  s_Hunt() {
    const net = this.game.nav;
    this.destState = 'HuntHold';
    const d = this.nearestDude();
    if (d) this.destBouy = net.nearest(d.x, d.z);
    this.nextBouy = net.nearest(this.x, this.z);
    const b = net.get(this.nextBouy);
    if (b) {
      this.nextX = b.x; this.nextZ = b.z;
      this.state = 'HuntNext';
      this.timer = this.game.time + DOOFUS.reseekTime;
    } else { this.state = 'Guard'; this.action = A.Guard; }
  }

  s_HuntHold() {
    this.action = A.AdvanceHold;
    if (this.reevaluate()) return;
    const now = this.game.time, net = this.game.nav;
    if (now > this.timer) {
      this.timer = now + 1000;
      const d = this.nearestDude();
      if (d) this.destBouy = net.nearest(d.x, d.z);
      this.nextBouy = net.nearest(this.x, this.z);
      if (this.nextBouy !== this.destBouy) {
        const b = net.get(this.nextBouy);
        if (b) {
          this.nextX = b.x; this.nextZ = b.z;
          this.timer = now + DOOFUS.reseekTime;
          this.state = 'HuntNext';
          this.action = A.Advance;
        }
      } else if (d && this.sqDistanceToDude() < DOOFUS.guardDistSQ && this.weaponType !== 'TotalIDs') {
        this.startShoot('HuntHold');
        this.timer = now + this.guardTimeout;
      }
    }
    if (this.anim !== 'stand') this.setAnim('stand');
    this.animTime += 16;
  }

  alignToBouy() {
    const now = this.game.time, net = this.game.nav;
    if (now > this.alignTimer || this.recentlyStuck) {
      if (this.recentlyStuck) {
        this.recentlyStuck = false;
        this.nextBouy = net.nearest(this.x, this.z);
        const b = net.get(this.nextBouy);
        if (b) { this.nextX = b.x; this.nextZ = b.z; }
      }
      this.alignTimer = now + DOOFUS.alignTime;
      this.rot = atanDeg(this.z - this.nextZ, this.nextX - this.x);
    }
  }

  s_MoveNext(dt) {
    if (this.reevaluate()) return;
    const now = this.game.time, net = this.game.nav;
    const walking = this.state === 'MarchNext' || this.state === 'WalkNext';
    if (walking) { this.setAnim('walk'); this.vel = DOOFUS.marchVel; } else this.setAnim('run');
    this.animTime += dt;
    this.alignToBouy();
    this.acc = DOOFUS.accUser;
    const moved = this.updatePosVel(dt, walking ? DOOFUS.marchVel : DOOFUS.maxVelFore);
    if (!moved) {
      this.rot = mod360(this.rot + (this.rotateDir ? 20 : -20));
      this.alignTimer = now + DOOFUS.alignTime;
      this.recentlyStuck = true;
    } else this.rotateDir = rnd(2);
    if ((this.x - this.nextX) ** 2 + (this.z - this.nextZ) ** 2 < 25) {
      const next = net.next(this.nextBouy, this.destBouy);
      if (next === 0 || next === 255) {
        this.state = this.destState;
        this.action = { Engage: A.Engage, Guard: A.Guard, March: A.March, Walk: A.Walk }[this.state] ?? this.action;
      } else if (now > this.timer || next === 255) {
        if (this.state === 'HuntNext') this.state = 'Hunt';
        else this.timer = now + DOOFUS.reseekTime;
      } else {
        this.nextBouy = next;
        const b = net.get(next);
        this.nextX = b.x; this.nextZ = b.z;
      }
    }
  }

  s_Retreat() {
    const net = this.game.nav;
    this.destState = 'Guard';
    this.destBouy = net.randomBouy();
    this.nextBouy = net.nearest(this.x, this.z);
    const b = net.get(this.nextBouy);
    if (b) { this.nextX = b.x; this.nextZ = b.z; this.state = 'MoveNext'; this.action = A.Retreat; }
    else { this.state = 'Engage'; this.action = A.Engage; }
  }

  s_PanicBegin() {
    const net = this.game.nav;
    this.setAnim('run');
    this.destState = 'PanicContinue';
    this.panic = true;
    this.destBouy = net.randomBouy();
    this.nextBouy = net.nearest(this.x, this.z);
    const b = net.get(this.nextBouy);
    if (b) { this.nextX = b.x; this.nextZ = b.z; this.state = 'MoveNext'; }
  }

  s_PanicContinue() { this.state = 'PanicBegin'; }

  s_WalkBegin() {
    const net = this.game.nav;
    this.destState = 'WalkContinue';
    this.destBouy = net.randomBouy();
    this.nextBouy = net.nearest(this.x, this.z);
    const b = net.get(this.nextBouy);
    if (b) { this.nextX = b.x; this.nextZ = b.z; this.state = 'WalkNext'; }
    else this.state = 'Guard';
  }

  s_WalkContinue() { this.state = 'WalkBegin'; }

  s_March() { this.state = 'WalkBegin'; }

  s_Helping() {
    const now = this.game.time;
    if (now > this.timer) {
      this.action = A.Help;
      this.timer = now + DOOFUS.helpingTimeout;
      if (this.nearestDude() && this.sqDistanceToDude() <= DOOFUS.yellRadius && this.tryClearShot(this.rot, 20)) {
        this.startShoot('Helping');
        this.timer = now + DOOFUS.helpingTimeout;
      }
    } else this.reevaluate();
  }

  // CDoofus::Logic_Burning / CCharacter::WhileBurning: run about on fire,
  // then die.
  s_Burning(dt) {
    this.animTime += dt;
    this.acc = 150;
    this.rot = mod360(this.rot + rnd(30) - 15);
    if (!this.updatePosVel(dt, DOOFUS.maxVelFore)) this.rot = mod360(this.rot + 90 + rnd(180));
    if (this.game.time > this.burnUntil || this.hp <= 0) {
      this.hp = 0;
      this.state = 'Die';
      this.setAnim('die', false);
      this.game.fx.decal && this.game.fx.decal(this.x, this.z, 10, this.game.fx.scorchMat);
    }
  }

  s_Shot(dt) {
    if (this.hp > DOOFUS.nearDeathHP) {
      if (this.animDone()) { this.state = this.prevState; this.setAnim(this.prevAnim); }
      else this.animTime += dt;
    } else {
      this.state = 'Die';
      this.setAnim('die', false);
    }
  }

  s_BlownUp(dt) {
    // CCharacter::WhileBlownUp: fly up and fall back down.
    const s = dt / 1000;
    this.animTime += dt;
    this.vy += GRAVITY * s;
    this.y += this.vy * s;
    const nx = this.x + this.bvx * s, nz = this.z + this.bvz * s;
    if (this.game.world.canStand(nx, nz, this.y, 200)) { this.x = nx; this.z = nz; }
    if (this.y <= 0 && this.vy < 0) {
      this.y = 0;
      this.state = 'Dead';
      this.game.fx.bloodPool(this.x, this.z, 16);
    }
  }

  s_Die(dt) {
    this.bitsAlmostDead = true;
    if (this.animDone()) {
      if (this.hp > 0) {
        this.state = 'Writhing';
        this.setAnim('writhing');
        this.writheTimer = 0;
      } else this.state = 'Dead';
    } else this.animTime += dt;
  }

  s_Writhing(dt) {
    const now = this.game.time;
    if (this.animTime > this.rig.duration('writhing')) {
      if (--this.hp <= 0) {
        this.state = 'Die';
        this.setAnim('die', false); this.animTime = this.rig.duration('die');
      } else {
        this.animTime %= this.rig.duration('writhing');
        if ((++this.usBlood % 2) === 0) this.game.fx.bloodPool(this.x, this.z, 10 + rnd(8));
        if (now >= (this.writheTimer || 0)) { sfx.scream(this.game.volumeAt(this.x, this.z) * 0.4, this.game.panAt(this.x)); this.writheTimer = now + 2500 + rnd(2000); }
      }
    } else this.animTime += dt;
  }

  // --- messages -------------------------------------------------------------
  // CDoofus::OnBurnMsg.
  onBurn(dmg, shooter) {
    const g = this.game;
    if (g.time < (this.burnHitT || 0)) return;
    this.burnHitT = g.time + 250;
    this.hp -= dmg;
    if (['Burning', 'BlownUp', 'Die', 'Dead'].includes(this.state)) return;
    sfx.scream(g.volumeAt(this.x, this.z) * 0.8, g.panAt(this.x));
    if (shooter === g.dude && this.civilian) this.byDude = true;
    if (this.state === 'Writhing') {
      this.hp = 0;
      this.state = 'Dead';
      return;
    }
    this.prevState = this.state;
    this.state = 'Burning';
    this.setAnim('onfire', true);
    this.burnUntil = g.time + BURN_DURATION;
    this.panic = true;
    this.yellForHelp();
    g.arsenal.startFire(this.x, this.z, BURN_DURATION + 500, false, shooter, this);
    g.noteHit(this);
  }

  onShot(dmg, angle, shooter) {
    this.hp -= dmg;
    const g = this.game, now = g.time;
    if (['BlownUp', 'Die', 'Dead'].includes(this.state)) return;
    if (this.state === 'Burning') {
      g.fx.blood(this.x, CHEST, this.z, Math.cos(angle * D2R), -Math.sin(angle * D2R), 8);
      return;
    }
    this.yellForHelp();
    this.panic = true;
    if (this.state === 'Writhing') {
      // Shot while writhing: executed.
      this.hp = 0;
      this.state = 'Die';
      this.setAnim('die', false); this.animTime = this.rig.duration('die');
    } else if (now > this.shotTimeout) {
      this.shotTimeout = now + this.shotReactionTimeout;
      sfx.hurt(g.volumeAt(this.x, this.z) * 0.5);
      if (this.state !== 'Shot') {
        this.prevState = this.state; this.prevAnim = this.anim;
        this.state = 'Shot';
        this.setAnim('shot', false);
      }
    }
    g.fx.blood(this.x, CHEST, this.z, Math.cos(angle * D2R), -Math.sin(angle * D2R), 10);
    g.noteHit(this);
  }

  onExplosion(x, z) {
    if (['BlownUp', 'Die', 'Dead'].includes(this.state)) return;
    this.state = 'BlownUp';
    this.setAnim('blownup', false);
    this.hp = 0;
    const a = Math.atan2(this.z - z, this.x - x);
    this.vy = 180 + rnd(80);       // CExplode::ms_sProjectVelocity
    this.bvx = Math.cos(a) * 60; this.bvz = Math.sin(a) * 60;
    this.game.fx.blood(this.x, 20, this.z, Math.cos(a), Math.sin(a), 24);
    sfx.scream(this.game.volumeAt(this.x, this.z), this.game.panAt(this.x));
    this.game.noteHit(this);
  }

  onHelp() {
    this.lastHelpCall = this.game.time;
    this.panic = true;
  }

  yellForHelp() {
    const w = this.game.world;
    for (const o of this.game.people) {
      if (o === this || o.dead || o.civilian !== this.civilian && false) continue;
      if ((o.x - this.x) ** 2 + (o.z - this.z) ** 2 > DOOFUS.yellRadius ** 2) continue;
      if (w.pathClear(this.x, this.y, this.z, o.x, o.z, 3, 0)) o.onHelp();
    }
  }

  get alive() { return !['Die', 'Dead', 'Writhing', 'BlownUp'].includes(this.state); }
  get counted() { return ['Dead', 'BlownUp'].includes(this.state) || (this.state === 'Die' && this.hp <= 0) || this.state === 'Writhing'; }
}

// CDude.
export class Dude extends Character {
  constructor(game, x, z, rot) {
    super(game, x, z, rot, 'main', 0, 'machinegun');
    this.hp = DUDE.hp; this.maxHp = DUDE.hp;
    // dude.h Def* values.
    this.stock = { bullets: 50, grenades: 5, cocktails: 5, missiles: 3, napalms: 3, shells: 25, fuel: 50, mines: 3,
      heatseekers: 3, kevlar: 0 };
    this.has = { machinegun: true, launcher: false, shotgun: false, spraycannon: false, flamer: false,
      napalmer: false, deathwad: false, doublebarrel: false, backpack: false };
    this.mineKind = 'proximity';
    this.burnUntil = 0;
    this.weapon = 'machinegun';
    this.nextBullet = 0;
    this.lastShot = 0;
    this.state = 'Stand';
    this.rotTS = rot;
    this.ducking = false;     // C toggles; moving stands up
    this.popUntil = 0;        // standing to shoot until this time
  }

  get ducked() { return this.ducking && this.anim === 'crouch'; }

  canUse(id) {
    const w = DW[id];
    if (!w) return false;
    if (w.has && !this.has[w.has]) return false;
    return !w.ammo || this.stock[w.ammo] >= (w.min || 1);
  }

  // Select a weapon (CDude::SetWeapon). Asking again for the shotgun
  // switches to the double barrel; asking again for mines picks the next kind.
  setWeapon(id) {
    if (this.dead) return;
    if (id === this.weapon && id === 'mine') {
      this.mineKind = MINE_KINDS[(MINE_KINDS.indexOf(this.mineKind) + 1) % MINE_KINDS.length];
      this.game.say(MINE_LABEL[this.mineKind], 1200);
      this.game.hudDirty = true;
      return;
    }
    if (id === this.weapon && DW[id] && DW[id].alt && this.canUse(DW[id].alt)) id = DW[id].alt;
    else if (id === this.weapon && id === 'double') id = 'shotgun';
    if (!this.canUse(id) || this.weapon === id) return;
    this.weapon = id;
    this.rig.setWeapon(DW[id].prop);
    this.game.hudDirty = true;
  }

  get burning() { return !this.dead && this.game.time < this.burnUntil; }

  update(dt, input) {
    const g = this.game, now = g.time;
    if (this.dead) {
      if (!this.animDone()) this.animTime += dt;
      this.place(dt);
      return;
    }
    // Aim: the new-mouse/twin-stick scheme the browser build uses.
    if (input.aim) this.rot = atanDeg(this.z - input.aim.z, input.aim.x - this.x);
    const moving = input.move.x || input.move.z;
    if (input.duck) this.ducking = !this.ducking;
    if (moving && this.ducking) this.ducking = false;
    let maxFore = input.run ? DUDE.maxForeFast : DUDE.maxFore;
    if (this.state === 'Throw' || this.state === 'Execute') maxFore = 0;
    if (moving && maxFore) {
      this.rotTS = atanDeg(-input.move.z, input.move.x);
      this.acc = DUDE.accUser; this.drag = 0;
      if (!input.aim) this.rot = this.rotTS;
    } else {
      this.acc = 0;
      this.drag = this.vel > 0 ? -DUDE.accDrag : this.vel < 0 ? DUDE.accDrag : 0;
    }
    const scale = moving ? Math.min(1, Math.hypot(input.move.x, input.move.z)) : 1;
    if (!this.updatePosVel(dt, maxFore * scale, -maxFore, this.rotTS) && this.vel) {
      // CCrawler: slide along walls.
      const s = this.vel * dt / 1000, a = this.rotTS * D2R;
      const dx = Math.cos(a) * s, dz = -Math.sin(a) * s;
      if (g.world.canStand(this.x + dx, this.z, 0)) this.x += dx;
      else if (g.world.canStand(this.x, this.z + dz, 0)) this.z += dz;
    }

    // Weapons.
    if (this.state === 'Throw') {
      this.animTime += dt;
      if (!this.thrown && this.rig.event('grenade', this.animTime) >= 2) {
        this.thrown = true;
        if (this.throwing === 'molotov') g.arsenal.firebomb(this, null);
        else g.throwGrenade(this, null);
      }
      if (this.animDone()) this.state = 'Stand';
    } else if (this.state === 'Execute') {
      this.animTime += dt;
      if (!this.thrown && this.animTime > 250) {
        this.thrown = true;
        if (this.victim && this.victim.state === 'Writhing') { g.fireAt(this, this.victim); }
      }
      if (this.animTime > 600) this.state = 'Stand';
    } else if (input.execute) {
      const v = g.people.find(p => p.state === 'Writhing' && Math.hypot(p.x - this.x, p.z - this.z) < 40);
      if (v) {
        this.victim = v; this.thrown = false;
        this.rot = atanDeg(this.z - v.z, v.x - this.x);
        this.state = 'Execute';
        this.setAnim('shoot', false);
      }
    } else if (input.fire && this.ducking && this.anim === 'crouch') {
      // Pop up out of cover; shoot once standing.
      this.setAnim('shoot', true);
      this.nextBullet = Math.max(this.nextBullet, now + 120);
      this.popUntil = now + 400;
    } else if (input.fire && now >= this.nextBullet) {
      if (this.ducking) this.popUntil = now + 400;
      this.fire(now);
    }
    if (input.throwNade && this.state === 'Stand' && this.stock.grenades > 0) {
      this.stock.grenades--;
      this.state = 'Throw'; this.thrown = false; this.throwing = 'grenade';
      this.setAnim('grenade', false);
      g.hudDirty = true;
    }
    if (input.detonate) g.arsenal.detonate(this);
    // On fire: the flames push you about (ON_FIRE_ROT_TWEAKAGE).
    if (this.burning) this.rotTS = mod360(this.rotTS + rnd(44) - 22);

    // Animation.
    if (this.state === 'Stand' && this.ducking) {
      if (now < this.popUntil) this.setAnim('shoot', true, true);
      else this.setAnim('crouch', false);
      this.animTime += dt;
    } else if (this.state === 'Stand') {
      const firing = now - this.lastShot < 300;
      if (Math.abs(this.vel) > 1) this.setAnim(firing || input.fire ? 'runshoot' : 'run', true, true);
      else this.setAnim(firing ? 'shoot' : 'stand', true, true);
      this.animTime += dt * (Math.abs(this.vel) > 1 ? Math.max(0.5, Math.abs(this.vel) / 85) : 1);
    }
    this.place(dt);
  }

  // CDude::ArmWeapon / ShootWeapon for the current weapon.
  fire(now) {
    const g = this.game, w = DW[this.weapon];
    if (!this.canUse(this.weapon)) {
      sfx.empty();
      this.nextBullet = now + 300;
      this.setWeapon('machinegun');
      return;
    }
    const use = (n = 1) => { if (w.ammo) this.stock[w.ammo] -= n; g.hudDirty = true; };
    switch (this.weapon) {
      case 'machinegun':
        // The machine gun never runs dry (CDude::ShootWeapon refills it).
        this.nextBullet = now + DUDE.msBetweenBullets;
        g.fireBullets(this);
        this.lastShot = now;
        break;
      case 'shotgun': case 'double':
        use(w.min || 1);
        this.nextBullet = now + (this.weapon === 'double' ? 700 : 500);   // MIN_SHOT_DURATION
        g.fireBullets(this);
        this.lastShot = now;
        break;
      case 'spray':
        use();
        this.nextBullet = now + MS_BETWEEN_SPRAYS;
        g.fireBullets(this);
        this.lastShot = now;
        break;
      case 'grenade': case 'molotov':
        use();
        this.state = 'Throw'; this.thrown = false; this.throwing = this.weapon;
        this.setAnim('grenade', false);
        break;
      case 'rocket': case 'seeker':
        use();
        g.arsenal.rocket(this, this.weapon === 'seeker');
        this.nextBullet = now + MS_LAUNCH;
        this.lastShot = now;
        break;
      case 'napalm':
        use();
        g.arsenal.napalm(this, null);
        this.nextBullet = now + MS_LAUNCH;
        this.lastShot = now;
        break;
      case 'flamer':
        use();
        g.arsenal.flame(this);
        if (now - (this.flameSnd || 0) > 250) { sfx.flame(); this.flameSnd = now; }
        this.nextBullet = now + MS_BETWEEN_FLAMES;
        this.lastShot = now;
        break;
      case 'mine':
        use();
        g.arsenal.mine(this, this.mineKind);
        this.nextBullet = now + 600;
        break;
    }
  }

  // CDude::OnBurnMsg: damage scaled by difficulty (default 5 of 10).
  onBurn(dmg) {
    if (this.dead || this.game.god) return;
    const g = this.game;
    // One burn per fire collision interval (CFire::ms_lCollisionTime).
    if (g.time < (this.burnHitT || 0)) return;
    this.burnHitT = g.time + 250;
    if (!this.burning) {
      this.burnUntil = g.time + BURN_DURATION;
      g.arsenal.startFire(this.x, this.z, BURN_DURATION, false, this, this);
      sfx.hurt();
    }
    this.hp -= Math.max(1, Math.round(dmg * 5 / 10));
    g.hurtFlash = Math.min(1, g.hurtFlash + 0.15);
    g.hudDirty = true;
    if (this.hp <= 0) this.die('onfire');
  }

  onShot(dmg, angle) {
    if (this.dead || this.game.god) return;
    // Kevlar: divides the damage and wears out (CDude::OnShotMsg).
    if (this.stock.kevlar > 0) {
      dmg = Math.floor(dmg / (this.stock.kevlar * KEVLAR_PROTECTION_MULTIPLIER));
      this.stock.kevlar = Math.max(0, this.stock.kevlar - rnd(4));
      if (dmg <= 0) return;
    }
    this.hp -= dmg;
    this.game.hurtFlash = Math.min(1, this.game.hurtFlash + 0.35);
    this.game.fx.blood(this.x, CHEST, this.z, Math.cos(angle * D2R), -Math.sin(angle * D2R), 6);
    if (this.game.time > (this.yellT || 0)) { sfx.hurt(); this.yellT = this.game.time + 1500; }
    this.game.hudDirty = true;
    if (this.hp <= 0) this.die('die');
  }

  onExplosion(x, z) {
    this.blownT = this.game.time;
    if (this.dead || this.game.god) return;
    this.hp -= 100;
    this.game.hurtFlash = 1;
    this.game.hudDirty = true;
    if (this.hp <= 0) this.die('blownup');
  }

  get alive() { return !this.dead; }

  die(anim) {
    this.hp = 0;
    this.dead = true;
    this.setAnim(anim, false);
    this.game.fx.bloodPool(this.x, this.z, 20);
    this.game.onDudeDied();
  }
}

// --- the realm --------------------------------------------------------------------

export class Game {
  constructor(scene, data, pal, world, fx, plan, mode = MODES[0]) {
    this.scene = scene; this.data = data; this.pal = pal; this.world = world; this.fx = fx;
    this.time = 0;
    this.hudDirty = true;
    this.hurtFlash = 0;
    this.messages = [];
    this.over = null;
    this.stats = { shots: 0, hits: 0 };
    const realm = plan.realm;
    this.logic = Object.fromEntries(Object.entries(data.logic).map(([k, rows]) => [k, new LogicTable(rows)]));
    this.nav = new NavNet(realm, world);
    const [dx, dz, drot] = realm.dude;
    this.dude = new Dude(this, dx, dz, drot || 90);
    this.people = realm.persons.map(p => new Person(this, p, data.persons[p.type]));
    this.hostiles = this.people.filter(p => p.hostile).length;
    this.goal = realm.goal || { mode: 0, value: 80 };
    this.pickups = realm.powerups.map(p => this.addPickup(p));
    this.grenades = [];
    this.barrels = realm.barrels.map(([x, z]) => this.addBarrel(x, z));
    this.goalMet = false;
    this.traffic = new Traffic(this, plan);
    this.arsenal = new Arsenal(this);
    this.sentries = (realm.sentries || []).map(s => new Sentry(this, s));
    this.pylons = this.makePylons(realm.pylons || []);
    this.dispensers = (realm.dispensers || []).map(d => ({ ...d, count: 0, last: null,
      next: this.time + (d.logic === 'distance' ? d.parms[3] : d.parms[2]) }));
    this.stats.civilians = 0;
    this.goals = new Goals(this, mode, realm);
  }

  get player() { return this.dude; }

  // CDispenser (dispenser.cpp): keeps making copies of a person. Timed: one
  // every min..max ms; Exists: the next one min..max ms after the last one is
  // dead; Distance: whenever the dude is within min..max units, checked every
  // parms[2] ms. parms[2] / parms[3] is the initial delay.
  updateDispensers() {
    const now = this.time;
    for (const d of this.dispensers) {
      if (d.max >= 0 && d.count >= d.max) continue;
      const delay = () => d.parms[0] + (d.parms[1] > d.parms[0] ? rnd(d.parms[1] - d.parms[0]) : 0);
      if (d.logic === 'timed') {
        if (now >= d.next) { this.dispense(d); d.next = now + delay(); }
      } else if (d.logic === 'exists') {
        if (!d.last) { if (now >= d.next) this.dispense(d); }
        else if (d.last.counted || d.last.dead) { d.last = null; d.next = now + delay(); }
      } else if (now >= d.next) {
        const dude = this.nearestDude();
        if (dude) {
          const dist = Math.hypot(dude.x - d.x, dude.z - d.z);
          if ((dist >= d.parms[0] || !d.parms[0]) && (dist <= d.parms[1] || !d.parms[1])) this.dispense(d);
        }
        d.next = now + d.parms[2];
      }
    }
  }

  dispense(d) {
    const p = new Person(this, { ...d.person, x: d.x, z: d.z }, this.data.persons[d.person.type]);
    this.people.push(p);
    if (p.hostile) this.hostiles++;
    d.count++; d.last = p;
    this.hudDirty = true;
  }

  // CPylon: popout and run-and-shoot pylons come in pairs (start -> next).
  makePylons(list) {
    const ps = list.map(p => ({ ...p }));
    const byId = new Map(ps.map(p => [p.id, p]));
    for (const p of ps) {
      p.next = byId.get(p.nextId) || null;
      p.triggered = () => {
        const d = this.dude;
        return !d.dead && (d.x - p.x) ** 2 + (d.z - p.z) ** 2 < PYLON.triggerR ** 2;
      };
    }
    return ps;
  }

  nearestDude() { return this.dude.dead ? null : this.dude; }

  volumeAt(x, z) { return Math.max(0.1, 1 - Math.hypot(x - this.dude.x, z - this.dude.z) / 700); }
  panAt(x) { return Math.max(-1, Math.min(1, (x - this.dude.x) / 400)); }

  say(text, ms = 3000) { this.messages.push({ text, t: this.time, ms }); this.hudDirty = true; }

  addPickup(p) {
    const kind = ITEM[p.item] || 'bullets';
    const m = propMesh(this.data, ITEM_PROP[kind] || 'ammo', this.pal) || propMesh(this.data, 'ammo', this.pal);
    m.scale.setScalar(UNIT * PERSON_SCALE);
    m.position.set(p.x, 0, p.z);
    this.scene.add(m);
    return { x: p.x, z: p.z, kind, amount: p.amount, mesh: m };
  }

  // CDude picks up a CPowerUp: weapons bring some ammo, stocks are capped
  // (more with a backpack).
  give(d, kind, amount) {
    const cap = (a) => (d.has.backpack ? STOCK_MAX_PACK : STOCK_MAX)[a] ?? 1e9;
    const add = (a, n) => { d.stock[a] = Math.min(cap(a), (d.stock[a] || 0) + n); };
    let text;
    if (kind === 'health') { d.hp = Math.min(d.maxHp, d.hp + amount); text = 'health'; }
    else if (kind === 'backpack') { d.has.backpack = true; text = 'a backpack'; }
    else if (kind in WEAPON_ITEM) {
      d.has[kind] = true;
      const [a, n] = WEAPON_ITEM[kind];
      add(a, n);
      text = { launcher: 'a missile launcher', spraycannon: 'a spray cannon', flamer: 'a flamethrower', napalmer: 'a napalm launcher',
        doublebarrel: 'a double barrel shotgun', deathwad: 'a launcher', shotgun: 'a shotgun', machinegun: 'a machine gun' }[kind];
    } else { add(kind, amount); text = amount + ' ' + kind; }
    this.say('Picked up ' + text, 2000);
  }

  addBarrel(x, z) {
    const m = propMesh(this.data, 'barrel', this.pal);
    m.scale.setScalar(UNIT * PERSON_SCALE);
    m.position.set(x, 0, z);
    this.scene.add(m);
    return { x, z, mesh: m, hp: 20, dead: false };
  }

  // CCharacter::FireBullets.
  fireBullets(shooter) {
    const isDude = shooter === this.dude;
    const wt = isDude ? ({ shotgun: 'CShotGunID', double: 'CDoubleBarrelID', spray: 'CAssaultWeaponID' }[shooter.weapon] || 'CMachineGunID') : shooter.weaponType;
    const shotgun = wt === 'CShotGunID' || wt === 'CDoubleBarrelID' || wt === 'CAssaultWeaponID';
    const n = shotgun ? SHOTS_PER_SHELL * (wt === 'CDoubleBarrelID' ? 2 : 1) : 1;
    const range = shotgun ? SHELL_RANGE : BULLET_RANGE;
    const m = shooter.muzzle();
    if (isDude) this.stats.shots++;
    let hit = false;
    for (let i = 0; i < n; i++) {
      const ang = shooter.rot + rnd(FIRE_SWAY_Y) - FIRE_SWAY_Y / 2;
      const a = ang * D2R, dx = Math.cos(a), dz = -Math.sin(a);
      // Terrain first, then the nearest thing on the line.
      const wall = this.world.clearDistance(m.x, m.y, m.z, ang, range, 3);
      let best = wall, victim = null, barrel = null;
      const targets = isDude ? [...this.people, ...this.sentries] : [this.dude];
      for (const t of targets) {
        if (t === shooter || t.dead || ['Die', 'Dead', 'BlownUp'].includes(t.state)) continue;
        if (t.ducked && shooter.ignoresDucked) continue;
        let tt = raySphere(m.x, m.z, dx, dz, t.x, t.z, t instanceof Sentry ? SENTRY.radius : HIT_R);
        if (tt === null || tt >= best) continue;
        // Ducking behind something low: the bullet hits the cover.
        if (t.ducked) {
          const c = this.coverHit(m.x, m.z, dx, dz, tt);
          if (c !== null) { best = c; victim = null; continue; }
        }
        best = tt; victim = t;
      }
      for (const b of this.barrels) {
        if (b.dead) continue;
        const tt = raySphere(m.x, m.z, dx, dz, b.x, b.z, 10);
        if (tt !== null && tt < best) { best = tt; victim = null; barrel = b; }
      }
      const ex = m.x + dx * best, ez = m.z + dz * best;
      this.fx.tracer(m.x, m.y, m.z, ex, m.y, ez);
      if (victim) {
        const idx = (isDude ? 8 : 0) | (victim === this.dude ? 4 : 0) | (WEAPON_KIND[wt] || 0);
        victim.onShot(DAMAGE[idx], ang, shooter);
        hit = true;
      } else if (barrel) {
        this.shootBarrel(barrel);
      } else if (best < range) {
        this.fx.sparks(ex - dx * 2, m.y, ez - dz * 2, 4);
      }
    }
    if (isDude && hit) this.stats.hits++;
    this.fx.flash(m.x, m.y, m.z, isDude ? 2.5 : 1.8, 0.05);
    const s = shotgun ? sfx.shotgun : wt === 'CPistolID' || wt === 'CSmallPistolID' ? sfx.pistol : sfx.gun;
    s(isDude ? 1 : this.volumeAt(shooter.x, shooter.z) * 0.8, isDude ? 0 : this.panAt(shooter.x));
  }

  // Where a shot at a ducking body, tt along the ray, hits low cover in the
  // last stretch before it; null if nothing low is in the way.
  coverHit(x, z, dx, dz, tt) {
    const w = this.world;
    for (let s = Math.max(3, tt - COVER.guard); s < tt - 4; s += 3) {
      const px = x + dx * s, pz = z + dz * s;
      if (w.heightAt(px, pz) > COVER.duckH || (w.blockers.length && w.blockedAt(px, pz, COVER.duckH))) return s;
    }
    return null;
  }

  // The dude's execution shot.
  fireAt(shooter, victim) {
    const m = shooter.muzzle();
    this.fx.tracer(m.x, m.y, m.z, victim.x, 6, victim.z);
    this.fx.flash(m.x, m.y, m.z, 2.5, 0.05);
    sfx.pistol(1, 0);
    victim.onShot(10, shooter.rot, shooter);
    this.fx.bloodPool(victim.x, victim.z, 14);
  }

  noteHit(p) {
    this.hudDirty = true;
    this.checkGoal();
  }

  killed() { return this.people.filter(p => p.hostile && p.counted).length; }

  checkGoal() {
    // The other modes keep score in goals.js.
    if (this.goals && this.goals.mode.id !== 0) return;
    // Every hostile dead: the level ends by itself (Alex, 2026-12-04).
    if (!this.allDown && this.hostiles > 0 && this.people.every(p => !p.hostile || p.counted)) {
      this.allDown = this.goalMet = true;
      this.say('All hostiles down. Level complete!', 4000);
      setTimeout(() => { if (!this.dude.dead) this.over = this.over || 'won'; }, 1800);
      return;
    }
    if (this.goalMet) return;
    const need = Math.ceil(this.hostiles * this.goal.value / 100);
    if (this.killed() >= need) {
      this.goalMet = true;
      this.say('Level goal reached! Press Enter to finish, or keep going.', 6000);
    }
  }

  shootBarrel(b) {
    if (b.dead) return;
    b.dead = true;
    this.scene.remove(b.mesh);
    setTimeout(() => { this.explode(b.x, b.z); this.arsenal.fireBurst(b.x, b.z, 6, null); }, 50);   // CBarrel::ms_sNumFires
  }

  throwGrenade(who, range) {
    const a = who.rot * D2R;
    let hv = GRENADE.horizVel;
    if (range != null) {
      // CWeapon::SetRangeToTarget: pick the speed that lands it there.
      const t = (GRENADE.vertVel + Math.sqrt(GRENADE.vertVel ** 2 + 2 * -GRAVITY * 30)) / -GRAVITY;
      hv = Math.min(400, range / (t + 0.35));
    }
    const m = propMesh(this.data, 'grenade', this.pal);
    m.scale.setScalar(UNIT * PERSON_SCALE);
    this.scene.add(m);
    const hand = who.muzzle();
    this.grenades.push({ x: hand.x, y: Math.max(20, hand.y), z: hand.z, rot: who.rot, hv, vv: GRENADE.vertVel,
      fuse: this.time + GRENADE.fuse, mesh: m, spin: 0, owner: who });
    sfx.throw(who === this.dude ? 1 : this.volumeAt(who.x, who.z));
  }

  // CExplode: everything within the blast sphere is hit.
  explode(x, z, owner = null) {
    this.fx.explosion(x, z);
    sfx.boom(this.volumeAt(x, z), this.panAt(x));
    const all = [this.dude, ...this.people, ...this.sentries];
    for (const t of all) {
      if ((t.x - x) ** 2 + (t.z - z) ** 2 < (BLAST_RADIUS + HIT_R) ** 2) t.onExplosion(x, z);
    }
    for (const b of this.barrels) {
      if (!b.dead && (b.x - x) ** 2 + (b.z - z) ** 2 < (BLAST_RADIUS + 10) ** 2) this.shootBarrel(b);
    }
    this.checkGoal();
  }

  onDudeDied() {
    this.hudDirty = true;
    setTimeout(() => { this.over = this.over || 'dead'; }, 2500);
  }

  update(dt, input) {
    this.time += dt;
    if (input.finish && this.goalMet && !this.over && this.goals.mode.id === 0) this.over = 'won';
    this.dude.update(dt, input);
    for (const p of this.people) p.update(dt);
    this.traffic.update(dt);
    this.arsenal.update(dt);
    for (const t of this.sentries) t.update(dt);
    this.updateDispensers();
    this.goals.update(dt);
    if (!this.over && this.goals.mode.id !== 0 && this.goals.ended(input.finish)) {
      this.over = this.goals.won ? 'won' : 'timeup';
    }
    // Pickups (CPowerUp): walk over them.
    const d = this.dude;
    this.pickups = this.pickups.filter(k => {
      k.mesh.rotation.y += dt / 1000 * 1.5;
      if (d.dead || Math.hypot(k.x - d.x, k.z - d.z) > 16) return true;
      this.give(d, k.kind, k.amount);
      sfx.pickup();
      this.scene.remove(k.mesh);
      this.hudDirty = true;
      return false;
    });
    // Grenades (CGrenade::Update, State_Go).
    const s = dt / 1000;
    this.grenades = this.grenades.filter(gr => {
      const a = gr.rot * D2R;
      const nx = gr.x + Math.cos(a) * gr.hv * s, nz = gr.z - Math.sin(a) * gr.hv * s;
      const pv = gr.vv;
      gr.vv += GRAVITY * s;
      let ny = gr.y + gr.vv * s;
      const h = this.world.heightAt(nx, nz);
      if (h > gr.y) {
        // Hit a wall: bounce back.
        gr.rot = mod360(gr.rot + 180);
        gr.hv *= 0.5;
        sfx.clink(this.volumeAt(gr.x, gr.z) * 0.5);
      } else {
        gr.x = nx; gr.z = nz;
        if (ny < h && gr.y >= h) {
          ny = h;
          if (-pv > GRENADE.minBounce) { gr.vv = pv * GRENADE.bounce; sfx.clink(this.volumeAt(gr.x, gr.z) * 0.5); }
          else gr.vv = 0;
        }
        if (ny <= h) {
          ny = h;
          gr.hv = Math.max(0, gr.hv - GRENADE.drag * s);
        }
      }
      gr.y = ny;
      gr.spin += s * (gr.hv / 20);
      gr.mesh.position.set(gr.x, gr.y, gr.z);
      gr.mesh.rotation.set(0, gr.rot * D2R, -gr.spin);
      if (this.time > gr.fuse) {
        this.scene.remove(gr.mesh);
        this.explode(gr.x, gr.z);
        return false;
      }
      return true;
    });
    this.hurtFlash = Math.max(0, this.hurtFlash - s * 2.5);
    this.messages = this.messages.filter(m => this.time - m.t < m.ms);
    if (this.people.some(p => p.state === 'Dead' && !p.counted0)) {
      for (const p of this.people) if (p.state === 'Dead' && !p.counted0) { p.counted0 = true; this.hudDirty = true; }
      this.checkGoal();
    }
  }

  dispose() {
    this.traffic.dispose();
    this.arsenal.dispose();
    this.sentries.forEach(t => t.dispose());
    this.goals.dispose();
    this.dude.remove();
    this.people.forEach(p => p.remove());
    this.pickups.forEach(k => this.scene.remove(k.mesh));
    this.grenades.forEach(g => this.scene.remove(g.mesh));
    this.barrels.forEach(b => this.scene.remove(b.mesh));
  }
}

function raySphere(ax, az, dx, dz, cx, cz, r) {
  const fx = ax - cx, fz = az - cz;
  const b = fx * dx + fz * dz, c = fx * fx + fz * fz - r * r;
  const disc = b * b - c;
  if (disc < 0) return null;
  const t = -b - Math.sqrt(disc);
  return t >= 0 ? t : (c < 0 ? 0 : null);
}
