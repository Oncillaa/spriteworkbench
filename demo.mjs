import {STARTER_GRID} from './core.mjs';

export const DEMO_NAME = 'Aster-08.demo.png';

/** Aster-08: an original ship loop assembled from flat, hand-authored pixel polygons. */
export function drawDemo() {
  const canvas = document.createElement('canvas');
  canvas.width = 212; canvas.height = 108;
  const ctx = canvas.getContext('2d');
  const {width, height, offsetX, offsetY, gapX, gapY} = STARTER_GRID;

  function polygon(fill, points) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    points.forEach(([x, y], i) => {
      if (!i) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.fill();
  }

  for (let frame = 0; frame < 8; frame++) {
    const x = offsetX + frame % 4 * (width + gapX);
    const y = offsetY + Math.floor(frame / 4) * (height + gapY);
    const bob = [1, 0, -1, -2, -2, -1, 0, 1][frame];
    const power = [6, 8, 9, 7, 5, 6, 8, 7][frame];

    ctx.save();
    ctx.translate(x + 24, y + 22 + bob);
    // Glancing orbit flecks, original geometric forms.
    ctx.fillStyle = '#425272'; ctx.fillRect(-18, -8, 2, 1); ctx.fillRect(15, -12, 1, 1);
    ctx.fillStyle = frame % 2 ? '#6d91c8' : '#354763';
    ctx.fillRect(16, 5, 2, 1); ctx.fillRect(-15, 11, 1, 1);
    // Engine nacelles and tail plume.
    polygon('#315caa', [[-5, 10], [4, 10], [2, 10 + power], [0, 12 + power], [-2, 10 + power]]);
    polygon('#6ba9ed', [[-4, 10], [3, 10], [0, 9 + power], [-2, 9 + power]]);
    polygon('#b5dbfc', [[-3, 10], [2, 10], [0, 10 + Math.floor(power / 2)], [-1, 10 + Math.floor(power / 2)]]);
    // Dark outline, contrails, variable blue signal on the ship's starboard.
    polygon('#111d34', [[0, -18], [6, -8], [7, -3], [13, 2], [15, 9], [9, 9], [5, 7], [5, 11], [-5, 11], [-5, 7], [-9, 9], [-15, 9], [-13, 2], [-7, -3], [-6, -8]]);
    polygon('#53728e', [[-6, -3], [-12, 3], [-13, 7], [-9, 7], [-5, 4]]);
    polygon('#3b5273', [[6, -3], [12, 3], [13, 7], [9, 7], [5, 4]]);
    polygon('#d1dce7', [[0, -16], [4, -8], [5, 0], [4, 8], [-4, 8], [-5, 0], [-4, -8]]);
    polygon('#91a8c0', [[0, -15], [4, -8], [5, 0], [4, 8], [0, 8]]);
    polygon('#21385d', [[0, -10], [3, -6], [3, -1], [0, 1], [-3, -1], [-3, -6]]);
    polygon('#73baed', [[0, -8], [1, -5], [1, -2], [-1, -1], [-2, -2], [-2, -5]]);
    ctx.fillStyle = '#354b68'; ctx.fillRect(-3, 5, 6, 3);
    ctx.fillStyle = '#f2f7fc'; ctx.fillRect(-2, -3, 1, 1); ctx.fillRect(-10, 5, 2, 1);
    ctx.fillStyle = frame % 4 < 2 ? '#c1e0ff' : '#476898'; ctx.fillRect(9, 5, 2, 1);
    ctx.restore();
  }
  return canvas;
}
