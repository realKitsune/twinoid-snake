// Port de Snake.hx : physique, dessin du corps, collisions
import { DObj, mm, hMod, scos, ssin, brighten, shuffleCol, mixRainbow } from './engine.js';
import { Gfx } from './gfx.js';
import { Part, BloodDrop } from './part.js';
import { Stage } from './stage.js';
import { R } from './ctx.js';
import { FX } from './fx.js';
import * as PFX from './passivefx.js';
import * as CFX from './cardfx.js';

export const DRAW_QUEUE_EC = 3;
export const STOMACH_RAY = 32;
export const QUEUE_RAY = 5;
export const HEAD_RAY = 3;
export const MINIMUM_LENGTH = 10;

export class Snake {
  constructor() {
    const g = R.game, st = R.stage;
    this.x = st.width * 0.5;
    this.y = st.height * 0.5;

    this.root = new DObj();
    st.dm.add(this.root, Stage.DP_SNAKE);
    this.mcq = new DObj();
    this.root.addChild(this.mcq);

    this.invicible = false;
    this.thrusting = false;
    this.rainbow = false;
    this.discoHue = null;   // teinte imposée au corps entier par la carte Disco
    this.currentThrust = 0;

    this.speed = 1.3;      // Cs.SNAKE_SPEED
    this.thrust = 2;       // Cs.SNAKE_THRUST
    this.realSpeed = 0;
    this.rlength = 0;
    this.lance = 0;
    this.turnEase = 0;
    this.boost = 0;
    this.queueType = { type: 'standard' };

    this.x = 10;
    this.init();
    this.setPalette(0);
    this.freeze = false;
    this.dead = false;
    this.glowCoef = 1;
    this.lastTurn = null;
    this.test = null;
  }

  init() {
    const g = R.game, st = R.stage;
    this.length = g.training ? 50 : 120; // Cs.SNAKE_DEFAULT_LENGTH
    this.trq = [];
    this.stomach = [];
    this.angle = Math.atan2(st.height * 0.5 - this.y, st.width * 0.5 - this.x);
    const ray = HEAD_RAY + 1;
    this.x = mm(ray, this.x, st.width - ray);
    this.y = mm(ray, this.y, st.height - ray);
  }

  update() {
    const g = R.game;
    if (!this.freeze) this.move();
    this.drawAll();
    if (g.have('POTION_ORANGE')) {
      for (const p of this.trq) {
        p.vx = (p.vx || 0) * 0.98;
        p.vy = (p.vy || 0) * 0.98;
        p.x += p.vx; p.y += p.vy;
        const pos = R.stage.clamp(p.x, p.y, 4);
        p.x = pos.x; p.y = pos.y;
      }
    }
    this.checkCols();
    this.digest();
    if (this.glowCoef != null) this.majGlow();
    g.gameLog.lengthMax = Math.max(g.gameLog.lengthMax, this.length);
  }

  turn(sens) {
    this.angle += this.getTurnSpeed() * sens;
    this.lastTurn = sens;
  }
  getTurnSpeed() {
    const g = R.game;
    let ts = 0.105; // Cs.SNAKE_TURN_SPEED
    if (g.have('RING')) ts *= 1.5;
    ts *= 1 - this.turnEase;
    if (FX.Soap.ACTIVE) ts *= 0.1;
    return ts;
  }

  move() {
    const g = R.game;
    let sp = this.speed;
    let targetThrust = 0;
    if (this.thrusting) {
      targetThrust += this.thrust;
      if (g.have('ROLLER')) targetThrust *= 2;
      this.thrusting = false;
      if (g.gtimer % 4 === 0 && g.have('CLOUD', true)) {
        g.incScore(20);
        g.incShield(0.02);
      }
    }
    const dif = targetThrust - this.currentThrust;
    this.currentThrust += dif * 0.25;
    sp += (g.speed / 100) * 6; // Cs.SNAKE_SPEED_PENALTY
    sp += this.boost;
    if (g.have('FEATHER')) sp *= 0.7;
    if (g.have('SOCKS')) sp *= 0.85;
    sp += this.currentThrust;
    if (FX.Chausson.ACTIVE) sp *= FX.Chausson.coef;
    if (FX.Battery.ACTIVE) sp *= FX.Battery.coef;
    if (FX.Brake.ACTIVE) sp *= FX.Brake.coef;
    if (FX.Soap.ACTIVE) sp *= FX.Soap.speedCoef;

    this.boost *= 0.8;
    this.realSpeed = sp;

    this.x += scos(this.angle) * sp;
    this.y += ssin(this.angle) * sp;

    let vx = 0, vy = 0;
    const da = hMod(this.angle - this.lance * 0.01, 3.14);
    this.lance += da * 100 * 0.1;
    const acc = 0.4;
    const an = this.lance * 0.01;
    vx = scos(an) * acc;
    vy = ssin(an) * acc;

    if (this.test == null) this.test = 0;
    this.test = (this.test + 2) % 628;
    const c = 0.75 + Math.cos(this.test * 0.01) * 0.75;
    this.trq.unshift({ x: this.x, y: this.y, vx: vx * c, vy: vy * c });
  }

  checkCols() {
    const g = R.game, st = R.stage;
    const ray = HEAD_RAY;
    const rect = { x: this.x - ray, y: this.y - ray, w: ray * 2, h: ray * 2 };

    for (const fr of g.fruits.slice()) if (fr.edible && fr.hitTest2(rect)) this.eat(fr);
    for (const b of g.bonus.slice()) if (b.hitTest2(rect)) b.trig();

    for (let id = 10; id < this.queue.length; id++) {
      const p = this.queue[id];
      const dx = p.x - this.x, dy = p.y - this.y;
      const bray = 5;
      const ry = bray + bray * p.size - 4;
      if (Math.sqrt(dx * dx + dy * dy) < ry) { this.queueCollide(); break; }
    }

    for (const obs of g.obstacles) {
      const dx = this.x - obs.x, dy = this.y - obs.y;
      if (Math.sqrt(dx * dx + dy * dy) < HEAD_RAY + obs.ray) {
        if (obs.collide) obs.collide();
        this.headCollide();
        return;
      }
    }

    const r2 = HEAD_RAY;
    if (this.x <= r2 || this.x > st.width - r2 || this.y <= r2 || this.y > st.height - r2) this.wallCollide();
  }

  wallCollide() {
    const g = R.game;
    if (g.have('RESSORT', true, true)) {
      const card = g.getCard('RESSORT');
      card.setCooldown(card.data.time);
      this.bounce();
      return;
    }
    if (g.have('POTION_YELLOW')) {
      const card = g.getCard('POTION_YELLOW');
      card.flip();
      this.bounce();
      return;
    }
    this.headCollide();
  }
  bounce() {
    // rebond simple : inverse la direction, repositionne dans l'arène
    const st = R.stage;
    this.angle += 3.14;
    this.x = mm(HEAD_RAY + 2, this.x, st.width - HEAD_RAY - 2);
    this.y = mm(HEAD_RAY + 2, this.y, st.height - HEAD_RAY - 2);
  }
  queueCollide() {
    if (this.invicible) return;
    const g = R.game;
    if (g.have('POTION_BLUE')) {
      const card = g.getCard('POTION_BLUE');
      card.flip();
      new CFX.Invisibility();   // immunité 10s + visuel (setPalette/étincelles/shake)
      return;
    }
    this.headCollide();
  }
  headCollide() {
    R.game.shake(0, this.realSpeed * 3, 0.75);
    this.dead = true;
    R.game.gameover();
  }

  majQueue() {
    this.queue = [];
    let parc = 0;
    let id = 0;
    let cur = this.trq[0];
    if (!cur) return;
    while (id < this.trq.length) {
      const p = this.trq[id];
      let nx = p.x, ny = p.y;
      const dx = cur.x - p.x, dy = cur.y - p.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (parc + dist > this.length) {
        const rdist = this.length - parc;
        const coef = dist === 0 ? 0 : rdist / dist;
        nx = cur.x - coef * dx;
        ny = cur.y - coef * dy;
      }
      parc += dist;
      this.queue.push({ x: nx, y: ny, size: 1.0, pos: parc });
      cur = p;
      id += DRAW_QUEUE_EC;
      this.rlength = parc;
      if (this.rlength >= this.length) break;
    }
  }

  drawAll() {
    this.majQueue();
    if (this.queue.length < 2) return;

    for (const fr of this.stomach) {
      for (const p of this.queue) {
        const dif = p.pos - fr.pos;
        const calCoef = 0.3;
        let ray = STOMACH_RAY * (1 + (fr.cal - 10) * 0.1 * calCoef);
        ray = Math.min(ray, 80);
        const sizeMax = Math.min(2.5 + p.pos * 0.05, 7);
        if (p.pos > fr.pos + ray) break;
        if (p.pos > fr.pos - ray) {
          const c = dif / ray;
          p.size += (1 - Math.abs(c)) * (fr.cal / 10) * 0.65;
          if (p.size > sizeMax) p.size = sizeMax;
        }
      }
    }

    // yeux (visage) : 2 yeux latéraux + bouche/museau, positionnés devant la tête
    const size = this.queue[0].size;
    const eyes = [];
    const edist = 4 + 3 * (size - 1);
    const eca = 1.57;
    const hdist = -2;
    const hdx = scos(this.angle) * hdist;
    const hdy = ssin(this.angle) * hdist;
    const h = -3;
    for (let i = 0; i < 3; i++) {
      let an = this.angle + eca * (i * 2 - 1);
      an = hMod(an, 3.14);
      let dx = hdx, dy = hdy + h;
      let eray = 1.7 + (size - 1) * 0.5;
      let color = 0x000000, line = 0x222222;
      if (i === 2) {
        an = hMod(this.angle, 3.14);
        dx = 0; dy = 0;
        eray = (size - 1) * 6;
        color = 0xAA0000; line = 0x206600;
      }
      eyes.push({
        x: this.x + scos(an) * edist + dx,
        y: this.y + ssin(an) * edist + dy,
        front: an >= 0, ray: eray, color, line,
      });
    }

    const gfx = this.mcq.gfx;
    gfx.clear();
    for (const e of eyes) if (!e.front) drawEye(gfx, e);
    Snake.drawQueue(this.queue, gfx);
    for (const e of eyes) if (e.front) drawEye(gfx, e);

    while (this.trq.length > 1600) this.trq.pop();
  }

  static drawQueue(a, gfx, size = 1.0) {
    const sn = R.game.snake;
    const pal = sn.pal;
    if (a.length === 0) return;
    const q = a.slice();
    const cur = q.shift();
    for (let i = 0; i < 3; i++) {
      let th = (10 - 4 * i) * size;
      let color = i === 0 ? pal[2] : pal[1];
      let dy = -i * 1.0;
      if (i === 2) { th = 1 * size; dy = -4; color = pal[0]; }
      // Disco : tout le corps vire d'un coup (l'arc-en-ciel, lui, varie le long de la queue)
      if (sn.discoHue != null) color = mixRainbow(color, sn.discoHue);
      dy *= size;
      gfx.moveTo(cur.x, cur.y + dy);
      gfx.lineStyle(th, color, 1);
      let last = null;
      for (const p of q) {
        if (sn.rainbow) {
          const k = (p.pos * 0.01) % 1;
          gfx.lineStyle(th * p.size, mixRainbow(color, k), 1);
        } else {
          gfx.lineStyle(th * p.size, color, 1);
        }
        gfx.lineTo(p.x, p.y + dy);
      }
    }
  }

  setPalette(n) {
    if (n === 0) {
      this.pal = [Gfx.col('snake_0'), Gfx.col('snake_1'), Gfx.col('snake_2')];
    } else {
      this.pal = [Gfx.col('blue_0'), Gfx.col('blue_1'), Gfx.col('blue_2')];
    }
  }

  digest() {
    const g = R.game;
    let dspeed = 6;
    const a = this.stomach.slice();
    let inc = 1;
    if (g.have('PRUNE')) { inc = 4; dspeed *= 2; }
    for (const o of a) {
      o.pos += dspeed * o.sens * o.speed;
      if (o.pos > this.length + STOMACH_RAY * 0.5) {
        o.cal -= inc;
        this.length += inc;
        if (o.cal <= 0) this.stomach.splice(this.stomach.indexOf(o), 1);
      }
      if (o.pos < -STOMACH_RAY) {
        o.cal -= inc;
        if (o.cal <= 0) this.stomach.splice(this.stomach.indexOf(o), 1);
        // régurgitation (Glotte / Pot. Verte) : le fruit ressort par la bouche
        // → gerbe de gouttes moutarde projetées (Snake.digest, source)
        const sp = 2 + Math.random() * 2;
        const ang = this.angle + (Math.random() * 2 - 1) * 0.3;
        const p = BloodDrop.get();
        p.setColor(shuffleCol(0x887700, 30));
        p.x = this.x; p.y = this.y;
        p.vx = scos(ang) * sp; p.vy = ssin(ang) * sp; p.vz = -3;
      }
    }
  }

  eat(fr) {
    const g = R.game;
    fr.kill();
    g.incFrutipower(fr.getVit());

    let stomachObj = null;
    let digesting = true;
    if (this.stomach.length >= 2 && g.have('BELT', false, true)) {
      const card = g.getCard('BELT', true);
      card.setCooldown(card.data.time);
      digesting = false;
    }
    if (digesting) {
      let cal = fr.getCal();
      let type = null;
      if (g.have('POO') && !fr.has('Shit')) { type = 0; cal *= 0.4; }
      stomachObj = { pos: -STOMACH_RAY * 0.25, cal, type, sens: 1, speed: 1.0 };
      this.stomach.push(stomachObj);
    }

    const score = fr.getScore();
    if (score < 0 && g.have('GLOTTIS', true, true)) {
      const card = g.getCard('GLOTTIS');
      card.setCooldown(card.data.time);
      if (stomachObj) stomachObj.sens *= -1;
    } else {
      g.incScore(score, fr.x, fr.y - 14);
    }

    // fx déclenchés en mangeant (Snake.eat, source)
    if (!fr.has('Sugar') && g.have('WOOL', true)) new PFX.Reduce(8, 2);
    if (fr.has('Flower') && g.have('THORNS', true)) new PFX.Reduce(50 * g.numCard('THORNS'), 2);
    if (fr.has('Courge') && g.have('CAULDRON', true)) new PFX.ShieldBoost();
    if (g.have('MAGIC_POWDER')) new PFX.MagicPowder(g.numCard('MAGIC_POWDER'));
    if ((fr.has('Poire') || fr.has('Apple')) && g.have('BRANDY', true)) new PFX.Brandy();
    if (g.have('SHOOTING_STAR') && g.fruits.length > 0 && !fr.star) new PFX.ShootingStar(fr);
    // effets qui réagissent à ce qu'on mange (fx/Bounty.onEat, etc.)
    for (const e of g.effects.slice()) if (e.onEat) e.onEat(fr);

    const max = 1 + g.numCard('MAGNIFIER');
    if (!fr.etheral) for (let i = 0; i < max; i++) g.gameLog.fruits.push(fr.gid);

    new FX.Eaten(fr);
  }

  // COMMANDES
  // Snake.cut : le tronçon sectionné part en QueueDeath, un éclat de lame marque la
  // coupure, et le moignon saigne (traînée AssBlood + grosse tache au sol).
  cut(n, fxFlash = false, fxBlood = false) {
    const q = new FX.QueueDeath(this.length - n, this.length);

    if (fxFlash) {
      const o = this.getRingData(this.length - n);
      if (o) {
        const p = Part.get();
        p.sprite.drawFrame(Gfx.fx.get(0, 'slash'));
        const an = o.a + 1.57;
        p.sprite.rotation = an;
        p.vx = scos(an) * 5;
        p.vy = ssin(an) * 5;
        p.frict = 0.95;
        p.x = o.ring.x - p.vx * 3;
        p.y = o.ring.y - p.vy * 3;
        p.timer = 10;
        p.fadeType = 1;
        p.sprite.scaleX = 2;
        R.stage.dm.add(p.sprite, Stage.DP_FX);
      }
    }

    this.length -= n;
    if (this.length < 10) this.length = 10;
    this.majQueue();

    if (fxBlood) {
      new FX.AssBlood(12 / Math.max(1, n));
      const sc = 0.5 + Math.min(n / 50, 1) * 1.5;
      this.fxBloodSpot(this.length, sc);
    }
    return q;
  }
  death() {
    if (!this.queue || this.queue.length === 0) return;
    // pop() retire l'anneau le plus proche de la QUEUE (pos la plus grande) :
    // l'explosion part donc de la queue et remonte vers la tête.
    const ring = this.queue.shift();      // Snake.death : on part de la TÊTE
    this.fxSplorch(ring.x, ring.y, 4, 2);
    this.mcq.gfx.clear();
    Snake.drawQueue(this.queue, this.mcq.gfx);
  }
  // Snake.fxSplorch : à chaque anneau qui meurt — une gerbe de chair animée
  // (body_explode), des morceaux de serpent projetés (snake_parts), une mini-tache
  // sur le calque de sang et des gouttes.
  fxSplorch(px, py, spotMax = 10, partMax = 2) {
    const g = R.game, st = R.stage;

    // corps qui éclate
    const p = st.getPart('body_explode');
    p.setPos(Math.round(px), Math.round(py));
    p.sprite.scaleX = Math.floor(Math.random() * 2) * 2 - 1;
    p.sprite.scaleY = Math.floor(Math.random() * 2) * 2 - 1;
    st.sendToDepth(p.sprite, Stage.DP_SNAKE);

    // morceaux projetés
    for (let i = 0; i < partMax; i++) {
      const pa = Part.get();
      st.dm.add(pa.sprite, Stage.DP_FX);
      pa.ray = 2;
      pa.sprite.drawFrame(Gfx.fx.get(Math.floor(Math.random() * 6), 'snake_parts'));
      pa.dropShade(true);
      pa.x = px;
      pa.y = py;
      const spe = Math.random() * 6;
      pa.vz = -Math.random() * 8;
      pa.vx = (Math.random() * 2 - 1) * spe;
      pa.vy = (Math.random() * 2 - 1) * spe;
      pa.weight = 0.4;
      pa.frict = 0.92;
      pa.timer = 30 + Math.floor(Math.random() * 15);
      pa.updatePos();
    }

    if (!g.goreSpots) return;

    // le source force spotMax à 1 juste avant la boucle
    spotMax = 1;
    for (let i = 0; i < spotMax; i++) {
      const fr = Gfx.fx.get(Math.floor(Math.random() * 5), 'blood_mini_spot');
      const x = px + (Math.random() * 2 - 1) * 8;
      const y = py + (Math.random() * 2 - 1) * 8;
      st.drawGoreFrame(fr, Math.round(x), Math.round(y));
    }

    this.fxBloodDrop(px, py, 10, 4);
  }

  explode(n) {
    this.length -= n;
    if (this.length - n < 5) this.length = 0;
    // chaque anneau retiré éclate (gerbe de chair + sang), comme Snake.explode
    while (true) {
      const p = this.queue.pop();
      if (!p || this.queue.length === 0 || p.pos < this.length) break;
      this.fxSplorch(p.x, p.y);
    }
    this.drawAll();
    if (this.length === 0) R.game.gameover();
  }
  back() { this.trq.shift(); this.rehead(); this.majQueue(); }
  reverse() {
    let sum = 0, px = this.x, py = this.y, id = 0;
    for (const p of this.trq) {
      const dx = px - p.x, dy = py - p.y;
      sum += Math.sqrt(dx * dx + dy * dy);
      if (sum > this.length) break;
      px = p.x; py = p.y; id++;
    }
    this.trq = this.trq.slice(0, id);
    this.trq.reverse();
    this.rehead();
    this.majQueue();
  }
  incLength(inc) {
    this.length += inc;
    if (this.length < 20) this.length = 20;
  }
  rehead() {
    if (this.trq.length < 2) return;
    const p = this.trq[0], p2 = this.trq[1];
    this.x = p.x; this.y = p.y;
    this.angle = Math.atan2(p.y - p2.y, p.x - p2.x);
  }

  // Snake.isRingIn : l'anneau est-il visible dans l'arène (pas rogné par un bord) ?
  isRingIn(ring) {
    const st = R.stage;
    return ring.x >= 0 && ring.x <= st.width && ring.y >= 0 && ring.y <= st.height;
  }
  getRingData(n) {
    let ring = { x: this.x, y: this.y, pos: 0, size: 1 };
    if (!this.queue) return { ring, a: 0 };
    let prev = null;
    for (const r of this.queue) {
      if (r.pos >= n || r === this.queue[this.queue.length - 1]) {
        ring = r;
        if (prev) {
          const c = (n - prev.pos) / (r.pos - prev.pos || 1);
          ring = {
            pos: prev.pos + (r.pos - prev.pos) * c,
            size: prev.size + (r.size - prev.size) * c,
            x: prev.x + (r.x - prev.x) * c,
            y: prev.y + (r.y - prev.y) * c,
          };
        }
        break;
      }
      prev = r;
    }
    let a = 0;
    if (prev) a = Math.atan2(ring.y - prev.y, ring.x - prev.x);
    return { ring, a };
  }
  getNearestFruit() {
    let near = null, min = 99999;
    for (const fr of R.game.fruits) {
      const dx = fr.x - this.x, dy = fr.y - this.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < min) { min = dist; near = fr; }
    }
    return near;
  }

  majGlow() {
    this.glowCoef = Math.max(this.glowCoef - 0.025, 0);
    const c = Math.pow(this.glowCoef, 0.5);
    this.root.filters = c > 0 ? [{ type: 'glow', blur: 10 * c, strength: c, color: 0xFFFFFF }] : [];
    if (this.glowCoef === 0) this.glowCoef = null;
  }
  fxGlow(n) { this.glowCoef = n; this.majGlow(); }
  fxAllSparkDust() { /* simplifié : pas de particules de sortie */ }
  // Snake.fxBloodSpot : grosse tache stampée sur le calque de sang, à la hauteur `n`
  // de la queue (n=0 = la tête, pour la mort). Miroir aléatoire sur les deux axes.
  fxBloodSpot(n, sc = 2.0) {
    if (!R.game.goreSpots || !R.stage) return;
    let px = 0, py = 0;
    for (const r of this.queue) {
      px = r.x; py = r.y;
      if (r.pos >= n) break;
    }
    if (n === 0) { px = this.x; py = this.y; }
    const mx = Math.random() < 0.5 ? -1 : 1;
    const my = Math.random() < 0.5 ? -1 : 1;
    R.stage.drawGoreFrame(Gfx.fx.get(0, 'blood'), px, py, sc * mx, sc * my);
  }

  // Snake.fxBloodDrop : gerbe de gouttes projetées
  fxBloodDrop(px, py, max = 6, proj = 5) {
    if (!R.game.goreSpots) return;
    for (let i = 0; i < max; i++) {
      const p = BloodDrop.get();
      const a = Math.random() * 6.28;
      const sp = Math.random() * proj;
      p.setColor(R.game.bloodColor);
      p.vx = scos(a) * sp;
      p.vy = ssin(a) * sp;
      p.x = px + p.vx * 2;
      p.y = py + p.vy * 2;
      p.z = -4;
      p.vz = sp - proj * 0.5;
      if (Math.random() < 0.2) p.vz -= Math.random() * 4;
    }
  }

  burn() { R.game.gameover(); }
  kill() {
    this.mcq.remove();
    this.root.remove();
    R.game.snake = null;
  }
}

function drawEye(gfx, e) {
  gfx.beginFill(e.color);
  gfx.lineStyle(1, e.line, 1);
  gfx.drawCircle(e.x, e.y, Math.max(e.ray, 0.5));
  gfx.endFill();
}

