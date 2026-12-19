// Port de Gfx.hx : chargement + découpe des spritesheets
import { Store, BitmapFont, loadImage, makeTransp } from './engine.js';

export const Gfx = {
  pal: {},
  col(k) { return this.pal[k]; },
  // Gfx.replaceCol : remplace une couleur par une autre dans un canvas de spritesheet
  // (utilisé par setGore pour verdir/rougir le sang de bmpFx, comme dans le source)
  replaceCol(canvas, a, b) {
    const ctx = canvas.getContext('2d');
    const d = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const px = d.data;
    const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
    const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
    for (let i = 0; i < px.length; i += 4) {
      if (px[i] === ar && px[i + 1] === ag && px[i + 2] === ab) {
        px[i] = br; px[i + 1] = bg; px[i + 2] = bb;
      }
    }
    ctx.putImageData(d, 0, 0);
  },
};

const BASE = 'gfx/';

export async function initGfx() {
  const [fruitsImg, bonusImg, mainImg, fxImg, fontImg, bgImg, browserImg, browserFrontImg,
    tilesColorImg, tilesGreyImg, palImg, artsImg, rotImg] = await Promise.all([
    'fruits', 'bonus', 'main', 'fx', 'font', 'bg', 'browser', 'browser_front',
    'tiles_color', 'tiles_grey', 'palette', 'arts', 'rot',
  ].map(n => loadImage(BASE + n + '.png')));

  // FRUITS
  const fr = makeTransp(fruitsImg);
  Gfx.fruits = new Store(fr);
  Gfx.fruits.addIndex('main');
  Gfx.fruits.slice(0, 0, 32, 32, 20, 16);

  // BONUS
  const bo = makeTransp(bonusImg);
  Gfx.bonus = new Store(bo);
  Gfx.bonus.addIndex('main');
  Gfx.bonus.slice(0, 0, 32, 32, 6, 6);

  // MAIN
  const mn = makeTransp(mainImg);
  const main = Gfx.main = new Store(mn);
  main.addIndex('cards');       main.slice(0, 0, 43, 62, 2);
  main.addIndex('frutibar');    main.slice(0, 64, 12, 9, 2);
  main.addIndex('frutibar_bg'); main.slice(24, 64, 12, 8);
  main.addIndex('key');         main.slice(0, 80, 16, 16);
  main.addIndex('round_key');   main.slice(48, 80, 16, 16);
  main.addIndex('card_dark');   main.slice(86, 0, 43, 62);
  main.addIndex('prime');       main.slice(129, 0, 43, 62);
  main.addIndex('shield');      main.slice(88, 64, 6, 8, 10);
  main.addIndex('checkbox');    main.slice(48, 80, 8, 8, 2);
  main.addIndex('mojo');        main.slice(172, 0, 76, 62, 2);
  main.addIndex('loading_bar'); main.slice(64, 80, 60, 5, 1, 5);
  main.addAnim('loading_bar', [0, 1, 2, 3, 4], [2]);
  main.addIndex('icon_play');   main.slice(88, 72, 8, 8, 2);
  main.addIndex('icon_skull');  main.slice(112, 72, 8, 8);
  main.addIndex('icon_star');   main.slice(120, 72, 8, 8);
  main.addIndex('icon_flash');  main.slice(128, 72, 8, 8);
  main.addIndex('icon_freq');   main.slice(136, 72, 3, 3, 3);
  main.addIndex('art_control'); main.slice(0, 128, 96, 64, 3); main.slice(0, 128, 192, 64);
  main.addIndex('mouse_icon');  main.slice(160, 64, 16, 16, 3);
  main.addAnim('mouse_icon', [0, 1, 2, 1], [2]);
  main.addIndex('icon_token');  main.slice(16, 96, 9, 9);
  main.addIndex('icon_draft');  main.slice(25, 96, 9, 9, 3);
  main.addIndex('medium_card'); main.slice(208, 64, 22, 32);

  // FX
  const fxc = makeTransp(fxImg);
  Gfx.bmpFx = fxc;
  const fx = Gfx.fx = new Store(fxc);
  fx.addIndex('bad_star');       fx.slice(0, 0, 24, 24, 3);
  fx.addIndex('burn');           fx.slice(48, 32, 16, 24, 8);
  fx.addAnim('burn', [0, 1, 2, 3, 4, 5, 6, 7], [1, 1, 1, 2, 2, 2, 3, 3]);
  fx.addIndex('blood');          fx.slice(0, 48, 32, 32);
  fx.addIndex('blood_trace');    fx.slice(32, 66, 16, 12, 8);
  fx.addAnim('blood_trace', [0, 1, 2, 3, 4, 5, 6, 7], [3, 2, 1]);
  fx.addIndex('blood_mini_spot'); fx.slice(0, 80, 16, 16); fx.slice(16, 80, 8, 8, 2, 2);
  fx.addIndex('slash');          fx.slice(32, 56, 32, 8);
  fx.addIndex('bomb');           fx.slice(32, 80, 16, 16, 3);
  fx.addAnim('bomb', [0, 1, 2], [4, 2, 4]);
  fx.addIndex('miniflame');      fx.slice(64, 56, 8, 8, 9);
  fx.addAnim('miniflame', [0, 1, 2, 3, 4, 5, 6, 7, 8], [1, 1, 1, 1, 2]);
  fx.addIndex('record');         fx.slice(80, 80, 29, 5, 1, 2);
  fx.addAnim('record', [0, 1], [6]);
  fx.addIndex('onde');           fx.slice(80, 0, 32, 32, 6);
  fx.addAnim('onde', [0, 1, 2, 3, 4, 5]);
  fx.addAnim('onde_slow', [0, 1, 2, 3, 4, 5], [2]);
  fx.addIndex('blood_drop');     fx.slice(1, 62, 3, 3);
  fx.addIndex('body_explode');   fx.slice(0, 96, 32, 32, 10);
  fx.addAnim('body_explode', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 1, 1, 2, 3, 4, 3, 2, 1]);
  fx.addIndex('smiley');         fx.slice(192, 32, 32, 32);
  fx.addIndex('pin');            fx.slice(112, 80, 16, 16); fx.slice(112, 80, 16, 16, 1, 1, true);
  fx.addIndex('spark_onde');     fx.slice(128, 80, 8, 8, 2, 2);
  fx.addAnim('spark_onde', [0, 1, 2, 3], [1, 2, 3, 4]);
  fx.addIndex('volt');           fx.slice(144, 80, 8, 8, 2, 2);
  fx.addAnim('volt', [0, 1, 2, 3], [2]);
  fx.addIndex('soap');           fx.slice(160, 64, 16, 16, 8, 1);
  fx.addAnim('soap', [0, 1, 2, 3, 4, 5, 6, 7], [2]);
  fx.addIndex('pink_ribbon');    fx.slice(224, 32, 32, 32);
  fx.addIndex('tennis_ball');    fx.slice(160, 80, 8, 8, 3, 2);
  fx.addAnim('tennis_ball', [0, 1, 2, 3, 4, 5], [2]);
  fx.addIndex('big_shield');     fx.slice(256, 32, 32, 32);
  fx.addIndex('crane');          fx.slice(0, 128, 16, 24, 12);
  fx.addAnim('crane', [0, 1, 2, 3, 3, 4, 4, 4, 5, 5, 6, 7, 8, 9, 10, 11]);
  fx.addIndex('pulse');          fx.slice(192, 128, 32, 32, 3);
  fx.addAnim('pulse', [0, 1, 2], [1]);
  fx.addIndex('line_fade');      fx.slice(144, 152, 8, 8, 5);
  fx.addAnim('line_fade', [0, 1, 2, 3, 4], [2]);
  fx.addIndex('spark_dust');     fx.slice(184, 80, 8, 8, 4, 2);
  fx.addAnim('spark_dust', [0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 2, 3, 3], [1]);
  fx.addAnim('spark_dust_fast', [0, 1, 0, 1, 0, 1, 2, 3, 3], [1]);
  fx.addAnim('spark_dust_blow', [4, 5, 6, 0], [1]);
  fx.addAnim('spark_dust_pulse', [0, 0, 0, 2], [2]);
  fx.addIndex('grain');          fx.slice(216, 80, 8, 8, 5);
  fx.addIndex('snake_parts');    fx.slice(216, 88, 8, 8, 6);
  fx.addIndex('bubble');         fx.slice(0, 152, 16, 16, 5);
  fx.addAnim('bubble', [0, 1, 2, 3, 4], [2, 2, 8, 2, 2]);
  fx.addIndex('runes');          fx.slice(80, 152, 16, 16, 4);
  fx.addIndex('cross');          fx.slice(165, 69, 3, 3, 1);
  fx.addIndex('mini_star');      fx.slice(256, 80, 8, 8);
  fx.addIndex('soup');           fx.slice(144, 160, 32, 18, 5, 2);
  fx.addAnim('soup', [0, 1, 2, 3, 4, 5, 6, 7, 8], [2]);
  fx.addIndex('wisp');           fx.slice(0, 184, 24, 40, 4);
  fx.addAnim('wisp', [0, 1, 2, 3], [4]);
  fx.addIndex('ghost');          fx.slice(0, 168, 16, 16, 9); fx.slice(16, 168, 16, 16, 7, 1, true);
  fx.addAnim('ghost', [4, 3, 2, 1, 0, 9, 10, 11, 12, 13, 14, 15, 8, 7, 6, 5], [1]);

  // FONT
  const fo = makeTransp(fontImg);
  Gfx.fontA = new BitmapFont(fo, 10, 14, 0, 0, 11, 1);
  Gfx.fontB = new BitmapFont(fo, 10, 14, 0, 14, 11, 1);
  Gfx.fontC = new BitmapFont(fo, 8, 10, 0, 28, 10, 1);
  Gfx.fontD = new BitmapFont(fo, 5, 7, 0, 58, 10, 1);
  Gfx.fontA.setSpecialChar('-', 10);
  Gfx.fontB.setSpecialChar('-', 10);

  // BG (motif écran d'accueil)
  Gfx.bg = new Store(makeTransp(bgImg));
  Gfx.bg.addIndex('main');
  Gfx.bg.slice(0, 0, 288, 176);

  // BROWSER
  Gfx.browser = new Store(browserImg);
  Gfx.browser.addIndex('main');
  Gfx.browser.slice(0, 0, 400, 210);
  const bf = makeTransp(browserFrontImg);
  Gfx.browserFront = new Store(bf);
  Gfx.browserFront.addIndex('main');
  const NAV_H = 72;
  Gfx.browserFront.slice(0, 0, 400, NAV_H);
  Gfx.browserFront.slice(0, NAV_H, 400, 210 - NAV_H);

  // TILES
  Gfx.tilesColor = new Store(tilesColorImg);
  Gfx.tilesColor.addIndex('main');
  Gfx.tilesColor.slice(0, 0, 16, 16, 16, 8);
  Gfx.tilesGrey = new Store(tilesGreyImg);
  Gfx.tilesGrey.addIndex('main');
  Gfx.tilesGrey.slice(0, 0, 16, 16, 16, 8);

  // ARTS (illustrations des cartes 37x43)
  Gfx.arts = new Store(makeTransp(artsImg));
  Gfx.arts.addIndex('main');
  Gfx.arts.slice(0, 0, 37, 43, 10, 18);

  // ROT (fruits pourris ?)
  Gfx.rot = new Store(makeTransp(rotImg));
  Gfx.rot.addIndex('main');
  Gfx.rot.slice(0, 0, 32, 32, 20, 16);

  // PALETTE
  const pc = document.createElement('canvas');
  pc.width = palImg.width; pc.height = palImg.height;
  const pctx = pc.getContext('2d');
  pctx.drawImage(palImg, 0, 0);
  const names = ['green_0', 'green_1', 'green_2', 'red_0', 'red_1', 'red_2', 'or_0', 'or_1', 'or_2', 'or_3',
    'snake_0', 'snake_1', 'snake_2', 'blue_0', 'blue_1', 'blue_2'];
  for (let i = 0; i < names.length; i++) {
    const x = (i % 10) * 4, y = Math.floor(i / 10) * 4;
    const d = pctx.getImageData(x, y, 1, 1).data;
    Gfx.pal[names[i]] = (d[0] << 16) | (d[1] << 8) | d[2];
  }

  return Gfx;
}
