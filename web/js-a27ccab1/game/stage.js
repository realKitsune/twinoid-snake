// Port de Stage.hx : arène, tuiles générées, murs, couche sang, ombres
import { DObj, Element, DepthManager, mm, brighten, cssCol, drawFrame } from './engine.js';
import { Gfx } from './gfx.js';
import { Part } from './part.js';
import { R } from './ctx.js';

const DIR = [[1, 0], [0, 1], [-1, 0], [0, -1]];

export class Stage {
  static DP_FX = 8;
  static DP_FRUITS = 5;
  static DP_SNAKE = 4;
  static DP_RELIEF = 3;
  static DP_SHADE = 2;
  static DP_UNDER_FX = 1;
  static DP_BG = 0;
  static WALL = 3;

  constructor(w, h) {
    R.stage = this;
    this.width = w;
    this.height = h;
    this.widthMax = w + 60;
    this.root = new DObj();
    R.game.dm.add(this.root, 3 /* Game.DP_STAGE */);
    this.dm = new DepthManager(this.root);
    this.seed = R.game.seed.clone();

    // fond : canvas offscreen (tuiles + sang)
    this.bgCanvas = document.createElement('canvas');
    this.bgCanvas.width = this.widthMax;
    this.bgCanvas.height = this.height;
    this.bgCtx = this.bgCanvas.getContext('2d');

    this.goreCanvas = document.createElement('canvas');
    this.goreCanvas.width = this.widthMax;
    this.goreCanvas.height = this.height;
    this.goreCtx = this.goreCanvas.getContext('2d');

    // Relief (Stage.genRelief) : les mêmes tuiles en niveaux de gris, composées en
    // OVERLAY par-dessus le sol ET le sang. Le gris neutre 0x888888 laisse la couleur
    // inchangée, les tuiles y creusent le relief. C'est ce calque qui donne sa texture
    // au sol de l'arène — sans lui le fond est un aplat.
    this.reliefCanvas = document.createElement('canvas');
    this.reliefCanvas.width = this.widthMax;
    this.reliefCanvas.height = this.height;
    this.reliefCtx = this.reliefCanvas.getContext('2d');
    this.reliefCtx.fillStyle = '#888888';
    this.reliefCtx.fillRect(0, 0, this.widthMax, this.height);

    const stage = this;
    // élément fond
    this.bgEl = new DObj();
    // ordre de Stage.initBg : sol, sang, puis relief en OVERLAY par-dessus les deux
    this.bgEl.draw = function (ctx) {
      const w = stage.width, h = stage.height;
      ctx.drawImage(stage.bgCanvas, 0, 0, w, h, 0, 0, w, h);
      ctx.drawImage(stage.goreCanvas, 0, 0, w, h, 0, 0, w, h);
      ctx.save();
      ctx.globalCompositeOperation = 'overlay';
      ctx.drawImage(stage.reliefCanvas, 0, 0, w, h, 0, 0, w, h);
      ctx.restore();
    };
    this.dm.add(this.bgEl, Stage.DP_BG);

    // murs
    this.mcWalls = new DObj();
    this.dm.add(this.mcWalls, Stage.DP_BG);
    this.drawWalls();

    // couche ombre (multiplie)
    this.shadeLayer = new DObj();
    this.shadeLayer.alpha = 0.18;
    const shadeWrap = new DObj();
    shadeWrap.addChild(this.shadeLayer);
    this.dm.add(shadeWrap, Stage.DP_SHADE);

    this.drawTiles();
  }

  drawTiles() {
    const ctx = this.bgCtx;
    const color = Gfx.col('green_0');
    ctx.fillStyle = cssCol(color);
    ctx.fillRect(0, 0, this.widthMax, this.height);

    const txMax = Math.floor(this.widthMax / 16);
    const tyMax = Math.floor(this.height / 16);
    const grid = [];
    const tiles = [];
    const density = 2 + this.seed.random(8);
    for (let x = 0; x < txMax; x++) {
      grid[x] = [];
      for (let y = 0; y < tyMax; y++) {
        const o = { x, y, empty: this.seed.random(density) === 0, id: 0, nei: [] };
        grid[x][y] = o;
        tiles.push(o);
      }
    }
    for (const t of tiles) {
      let id = 0;
      for (const d of DIR) {
        const nx = t.x + d[0], ny = t.y + d[1];
        if (nx >= 0 && nx < txMax && ny >= 0 && ny < tyMax) t.nei[id] = grid[nx][ny];
        id++;
      }
    }
    // expansion des zones vides
    for (const t of tiles) {
      if (t.empty) continue;
      let rnd = 0;
      for (let i = 0; i < 4; i++) if (t.nei[i] && t.nei[i].empty) rnd++;
      rnd = [100, 7, 4, 3, 2][rnd];
      if (this.seed.random(rnd) === 0) t.empty = true;
    }
    // bordures
    for (const t of tiles) {
      if (t.empty) { t.id = 0; continue; }
      let sum = 0;
      for (let i = 0; i < 4; i++)
        if (!t.nei[i] || !t.nei[i].empty) sum += Math.pow(2, (i + 1) % 4);
      t.id = sum;
    }
    for (const t of tiles) {
      const fid = 32 + t.id + this.seed.random(2) * 16;
      drawFrame(ctx, Gfx.tilesColor.get(fid), t.x * 16 + Stage.WALL, t.y * 16 + Stage.WALL);
      drawFrame(this.reliefCtx, Gfx.tilesGrey.get(fid),
        t.x * 16 + Stage.WALL, t.y * 16 + Stage.WALL);
    }
  }

  drawWalls() {
    const g = this.mcWalls.gfx;
    g.clear();
    const col = Gfx.col('green_2');
    for (let i = 0; i < Stage.WALL; i++) {
      g.beginFill(brighten(col, -20));
      g.drawRect(i, i, this.width - 2 * i, 1);
      g.beginFill(brighten(col, 25));
      g.drawRect(this.width - (i + 1), i, 1, this.height - 2 * i);
      g.beginFill(brighten(col, 45));
      g.drawRect(i, this.height - (i + 1), this.width - 2 * i, 1);
      g.beginFill(col);
      g.drawRect(i, i, 1, this.height - 2 * i);
    }
  }

  incSize(winc, hinc) {
    this.width += winc;
    this.height += hinc;
    if (this.width >= this.widthMax) this.width = this.widthMax;
    this.drawWalls();
  }

  // sang
  drawGoreRect(x, y, s, color) {
    this.goreCtx.fillStyle = cssCol(color);
    this.goreCtx.fillRect(Math.round(x - s / 2), Math.round(y - s / 2), s, s);
  }
  drawGoreFrame(frame, x, y, scaleX = 1, scaleY = 1, tint = null) {
    const ctx = this.goreCtx;
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y));
    ctx.scale(scaleX, scaleY);
    drawFrame(ctx, frame, -frame.sw / 2, -frame.sh / 2, undefined, undefined,
      tint ? { color: tint, coef: 1 } : null);
    ctx.restore();
  }
  // tampon orienté, pour la traînée de sang (AssBlood)
  drawGoreFrameRot(frame, x, y, angle) {
    const ctx = this.goreCtx;
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y));
    ctx.rotate(angle);
    drawFrame(ctx, frame, -frame.sw / 2, -frame.sh / 2);
    ctx.restore();
  }
  fadeGore(n = 10) {
    const ctx = this.goreCtx;
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = `rgba(0,0,0,${n / 255})`;
    ctx.fillRect(0, 0, this.widthMax, this.height);
    ctx.restore();
  }

  setPos(x, y) { this.root.x = x; this.root.y = y; }
  getGlobalPos(x, y) { return { x: x + this.root.x, y: y + this.root.y }; }

  getRandomPos(ma = 0, snakeRay = null, obsRay = null, guard = 0) {
    const g = R.game;
    const x = ma + g.seed.rand() * (this.width - 2 * ma);
    const y = ma + g.seed.rand() * (this.height - 2 * ma);
    if (guard < 40) {
      if (snakeRay != null && g.snake && !g.snake.dead) {
        const dx = g.snake.x - x, dy = g.snake.y - y;
        if (Math.sqrt(dx * dx + dy * dy) < snakeRay) return this.getRandomPos(ma, snakeRay, obsRay, guard + 1);
      }
      if (obsRay != null) {
        for (const obs of g.obstacles) {
          const dx = obs.x - x, dy = obs.y - y;
          if (Math.sqrt(dx * dx + dy * dy) <= obsRay + obs.ray)
            return this.getRandomPos(ma, snakeRay, obsRay, guard + 1);
        }
      }
    }
    return { x, y };
  }

  getWallPos(c, ma = 0) {
    const ww = this.width - 2 * ma;
    const hh = this.height - 2 * ma;
    const length = ww + ww + hh + hh;
    let dist = c * length;
    if (dist < ww) return { x: ma + dist, y: ma };
    dist -= ww;
    if (dist < hh) return { x: ma + ww, y: ma + dist };
    dist -= hh;
    if (dist < ww) return { x: ma + ww - dist, y: ma + hh };
    dist -= ww;
    if (dist < hh) return { x: ma, y: ma + hh - dist };
    return { x: ma, y: ma };
  }

  clamp(x, y, ray = 0) {
    return { x: mm(ray, x, this.width - ray), y: mm(ray, y, this.height - ray) };
  }

  getPart(str, dp) {
    if (dp == null) dp = Stage.DP_FX;
    const p = Part.get();
    p.sprite.setAnim(Gfx.fx.getAnim(str), false);
    p.sprite.anim.onFinish = () => p.kill();
    this.dm.add(p.sprite, dp);
    return p;
  }
  sendToDepth(mc, d) {
    if (mc.parent) mc.parent.removeChild(mc);
    this.dm.add(mc, d);
  }
  isIn(x, y, ray) {
    return x >= ray && x < this.width - ray && y >= ray && y < this.height;
  }
  kill() {
    if (this.root.parent) this.root.remove();
  }
}
