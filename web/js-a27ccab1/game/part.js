// Port de Part.hx : particule physique avec ombre, pooling
import { Sprite, Element, mm, scos, ssin } from './engine.js';
import { R } from './ctx.js';
import { Gfx } from './gfx.js';

export class Part {
  static POOL = [];
  static INIT_ID = 0;

  constructor() {
    this.sprite = new Sprite();
    Sprite.all = Sprite.all.filter(s => s !== this.sprite); // gérée par Game.parts
    this.backPool = Part.POOL;
    this.init();
  }
  init() {
    this.initId = Part.INIT_ID++;
    this.x = 0; this.y = 0; this.z = 0;
    this.vx = 0; this.vy = 0; this.vz = 0;
    this.weight = 0;
    this.frict = 1;
    this.ray = 0;
    this.stageOut = false;
    this.frictBounceXY = 0.5;
    this.frictBounceZ = 0.75;
    this.fadeType = 0;
    this.fadeLimit = 10;
    this.weightSleep = false;
    this.shade = null;
    this.onGroundBounce = null;
    this.timer = null;
    this.sleep = null;
    this.sprite.clear();
    Sprite.all.push(this.sprite);
    R.game.parts.push(this);
  }
  static get() {
    if (Part.POOL.length === 0) return new Part();
    const p = Part.POOL.pop();
    p.init();
    return p;
  }
  update() {
    if (this.sleep != null) {
      if (this.sleep-- <= 0) {
        this.sleep = null;
        this.sprite.visible = true;
        if (this.shade) this.shade.visible = true;
        if (this.sprite.anim && this.sprite.anim.playSpeed === 0) this.sprite.anim.play();
      }
      return;
    }
    // avance l'animation du sprite (ce que fait pix.Sprite.update dans le jeu
    // d'origine) : sans ça body_explode & co ne finissent jamais.
    if (this.sprite.anim) this.sprite.update();
    this.x += this.vx;
    this.y += this.vy;
    this.vx *= this.frict;
    this.vy *= this.frict;
    if (!this.weightSleep) {
      this.z += this.vz;
      this.vz *= this.frict;
      if (this.z > -this.ray) {
        if (this.onGroundBounce) this.onGroundBounce();
        this.z = -this.ray;
        this.vz *= -this.frictBounceZ;
        this.vx *= this.frictBounceXY;
        this.vy *= this.frictBounceXY;
        if (Math.abs(this.vz) < this.weight * 3) {
          this.vz = 0;
          this.weightSleep = true;
        }
      } else this.vz += this.weight;
    }
    this.checkBorderBounce();
    this.updatePos();
    if (this.timer != null) {
      this.timer--;
      if (this.timer <= this.fadeLimit) {
        const c = this.timer / this.fadeLimit;
        if (this.fadeType === 1) this.sprite.alpha = c;
        else if (this.fadeType === 2) this.sprite.scaleX = this.sprite.scaleY = c;
      }
      if (this.timer < 0) this.timeUp();
    }
  }
  updatePos() {
    this.sprite.x = this.x;
    this.sprite.y = this.y + this.z;
    this.sprite.pxx();
    if (this.shade) {
      const cz = 0.25;
      this.shade.x = this.x + 2 - this.z * cz;
      this.shade.y = this.y + 2 - this.z * cz;
      if (this.stageOut) {
        this.shade.x -= R.stage.root.x;
        this.shade.y -= R.stage.root.y;
      }
    }
  }
  timeUp() { this.kill(); }
  checkBorderBounce() {
    const st = R.stage;
    if (this.x < this.ray || this.x > st.width - this.ray) {
      this.vx *= -this.frictBounceZ;
      this.x = mm(this.ray, this.x, st.width - this.ray);
    }
    if (this.y < this.ray || this.y > st.height - this.ray) {
      this.vy *= -this.frictBounceZ;
      this.y = mm(this.ray, this.y, st.height - this.ray);
    }
  }
  launch(a, speed, nvz) {
    this.vx = scos(a) * speed;
    this.vy = ssin(a) * speed;
    this.vz = nvz;
    this.weightSleep = false;
  }
  dropShade(bmpShape = true) {
    const sh = new Element();
    if (bmpShape && this.sprite.currentFrame) {
      sh.drawFrame(this.sprite.currentFrame);
      sh.setPercentColor(1, 0);
    } else {
      sh.gfx.beginFill(0);
      sh.gfx.drawCircle(0, 0, this.ray || 4);
    }
    this.shade = sh;
    R.stage.shadeLayer.addChild(sh);
  }
  setPos(nx, ny, nz) {
    this.x = nx; this.y = ny;
    if (nz != null) this.z = nz;
    this.updatePos();
  }
  setSleep(n) {
    this.sleep = n;
    this.sprite.visible = false;
    if (this.shade) this.shade.visible = false;
  }
  removeShade() {
    if (this.shade) this.shade.remove();
    this.shade = null;
  }
  randMirror() {
    this.sprite.scaleX = (Math.floor(Math.random() * 2) * 2 - 1);
    this.sprite.scaleY = (Math.floor(Math.random() * 2) * 2 - 1);
  }
  blink(n) {
    const c = R.game.gtimer % (n * 2) < n ? 1 : 0;
    this.sprite.setPercentColor(c, 0xFFFFFF);
  }
  kill() {
    const g = R.game;
    const i = g.parts.indexOf(this);
    if (i >= 0) g.parts.splice(i, 1);
    if (this.shade && this.shade.parent) this.shade.remove();
    this.sprite.kill();
    this.backPool.push(this);
  }
}

// part/BloodDrop.hx — goutte de sang qui tache le sol
export class BloodDrop extends Part {
  static POOL2 = [];
  constructor() {
    super();
    this.backPool = BloodDrop.POOL2;
    this.initBlood();
  }
  initBlood() {
    this.color = R.game.bloodColor;
    this.weight = 0.3;
    this.frictBounceZ = 0;
    this.ray = 1;
    this.sprite.gfx.clear();
    this.sprite.graphics.beginFill(this.color);
    this.sprite.graphics.drawRect(-1, -1, 2, 2);
    R.stage.dm.add(this.sprite, 8);
    this.onGroundBounce = () => this.splat();
  }
  setColor(c) {
    this.color = c;
    this.sprite.gfx.clear();
    this.sprite.graphics.beginFill(c);
    this.sprite.graphics.drawRect(-1, -1, 2, 2);
  }
  static get() {
    let p;
    if (BloodDrop.POOL2.length === 0) p = new BloodDrop();
    else {
      p = BloodDrop.POOL2.pop();
      p.init();
      p.initBlood();
    }
    return p;
  }
  splat() {
    // BloodDrop.groundBounce : tamponne un blood_mini_spot organique (frame 1..4,
    // 8x8) teinté à la couleur du sang, sur le calque de gore. C'est l'accumulation
    // de ces taches au fil de la mort qui « peint » l'arène — pas un point 2x2.
    if (R.game.goreSpots) {
      const fr = Gfx.fx.get(1 + Math.floor(Math.random() * 4), 'blood_mini_spot');
      R.stage.drawGoreFrame(fr, this.x, this.y, 1, 1, this.color);
    }
    this.kill();
  }
}

// part/Line.hx — trainée lumineuse
export class LinePart extends Part {
  static POOL2 = [];
  constructor() {
    super();
    this.backPool = LinePart.POOL2;
    this.initLine();
  }
  initLine() {
    this.color = 0xFFFFFF;
    this.multi = 1;
    this.glowCoef = 0;
    this.px = null; this.py = null;
  }
  static get() {
    let p;
    if (LinePart.POOL2.length === 0) p = new LinePart();
    else {
      p = LinePart.POOL2.pop();
      p.init();
      p.initLine();
    }
    return p;
  }
  updatePos() {
    super.updatePos();
    const g = this.sprite.gfx;
    g.clear();
    g.lineStyle(this.multi, this.color, this.sprite.alpha);
    g.moveTo(0, 0);
    g.lineTo(-this.vx * 2, -this.vy * 2);
  }
}
