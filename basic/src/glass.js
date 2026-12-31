// Liquid glass, always in the same colour: what shines through it is a soft light made
// here, not what is really behind the island. It is bent at the edge as real glass does.
// It is drawn once, not on every frame, and in short turns, so nothing has to wait for it.
const Glass = (() => {
  const CALM = 40; // this many page pixels from the edge nothing bends any more
  const VIVID = 1.18; // colours look a little stronger through it
  const BRIGHTEST = 134; // white text is easy to read on anything darker than this

  // White text has to stay easy to read, so only bright light gets darker.
  const DIM = Float32Array.from({ length: 256 }, (_, light) => 0.94 / Math.cbrt(1 + (light / BRIGHTEST) ** 3));

  const LIFT = 20; // over something dark, the glass itself is still a little bright

  // Lets everything else go first whenever a few milliseconds have passed.
  let started = 0;
  const pause = () => (performance.now() - started < 5 ? null : new Promise((go) => setTimeout(() => { started = performance.now(); go(); })));

  // The light inside the glass, `w` by `h` pixels: navy and violet, with thin bright lines
  // where round shapes meet. Every shape has a middle and a size in page pixels, its
  // colour (red, green, blue) at the top, and how that changes over 500 pixels.
  const SHAPES = [
    [-260, 750, 725, [92, 92, 196], [-54, -58, -86]],
    [315, -450, 665, [20, 22, 64], [68, 56, 126]],
    [815, 650, 590, [70, 58, 160], [-50, -38, -94]],
    [465, 450, 310, [30, 30, 92], [82, 66, 122]],
  ];
  const LINE = [170, 180, 255];
  async function light(scale) {
    const w = Math.round(500 * scale);
    const h = Math.round(300 * scale);
    const pixels = new Uint16Array(w * h * 4);
    const colour = [0, 0, 0];
    for (let at = 0; at < w * h; at++) {
      const x = at % w;
      const y = (at - x) / w;
      if (!x && y % 4 === 0) await pause();
      const px = x / scale;
      const py = y / scale;
      const across = (710 + px) / 1920;
      colour[0] = 22 + 40 * across;
      colour[1] = 24 + 22 * across;
      colour[2] = 62 + 60 * across;
      for (const [cx, cy, size, top, more] of SHAPES) {
        const depth = size - Math.hypot(px - cx, py - cy);
        if (depth < -20) continue;
        const inside = 1 / (1 + Math.exp(-depth));
        const off = (depth - 1.25) ** 2;
        const line = 0.23 * Math.exp(-off / 7.6) + 0.18 * Math.exp(-off / 48);
        for (let c = 0; c < 3; c++) colour[c] = mix(colour[c], top[c] + (more[c] * py) / 500, inside) + LINE[c] * line;
      }
      const i = at * 4;
      for (let c = 0; c < 3; c++) pixels[i + 2 - c] = Math.min(255, colour[c]) * 256;
    }
    return { w, h, pixels, scale };
  }

  const mix = (a, b, t) => a + (b - a) * t;
  const smooth = (from, to, v) => { const t = Math.min(1, Math.max(0, (v - from) / (to - from))); return t * t * (3 - 2 * t); };
  const fade = (v) => 1 / (1 + Math.exp(1.7 * v)); // half at the line itself, nothing far inside

  // Draws a piece of glass of this size (in page pixels), hanging from the top centre.
  // `corner` is 2 for a circle and 4 for Apple's squircle, the same as in style.css.
  // How it bends and catches light follows the glass shader of BubuOS (MIT licence):
  // https://github.com/Hellomyfriend19/BubuOS, see THIRD-PARTY.md.
  async function draw(canvas, behind, width, height, radius, corner, top) {
    const { w: sw, h: sh, pixels, scale } = behind;
    const w = Math.round(width * scale);
    const h = Math.round(height * scale);
    const left = Math.round((sw - w) / 2);
    const down = Math.round(top * scale);
    const image = new ImageData(w, h);
    const out = image.data;

    // Everything below is in page pixels, so it looks the same on every screen.
    const halfW = width / 2;
    const halfH = height / 2;
    const power = Math.min(1, height / 62); // small pieces bend less
    const reach = 64 * power; // how far the rim looks
    const spineW = Math.max(0, halfW - Math.max(reach, radius));
    const spineH = Math.max(0, halfH - Math.max(reach, radius));

    const sample = (x, y, c) => {
      x = Math.min(sw - 1.001, Math.max(0, x));
      y = Math.min(sh - 1.001, Math.max(0, y));
      const x0 = x | 0;
      const y0 = y | 0;
      const fx = x - x0;
      const fy = y - y0;
      const i = (y0 * sw + x0) * 4 + c;
      const upper = pixels[i] * (1 - fx) + pixels[i + 4] * fx;
      const lower = pixels[i + sw * 4] * (1 - fx) + pixels[i + sw * 4 + 4] * fx;
      return (upper * (1 - fy) + lower * fy) / 256;
    };

    const paint = (out, at, blue, green, red, shine) => {
      const light = blue * 0.11 + green * 0.59 + red * 0.3;
      const dim = DIM[(light + Math.max(blue, green, red)) / 2 | 0];
      const more = shine + LIFT * (1 - light / 255) ** 4;
      out[at] = (light + (red - light) * VIVID) * dim + more;
      out[at + 1] = (light + (green - light) * VIVID) * dim + more;
      out[at + 2] = (light + (blue - light) * VIVID) * dim + more;
    };

    // Light that lies on the glass: it pools at the top left and the bottom right, and a
    // faint streak runs across. Small pieces show less of it.
    const sheen = (px, py) => {
      const u = px / halfW;
      const v = py / halfH;
      const first = Math.exp(-1.1 * (u + 0.8) ** 2 - 1.5 * (v + 1.1) ** 2);
      const second = Math.exp(-1.6 * (u - 0.85) ** 2 - 1.7 * (v - 1.05) ** 2);
      const streak = Math.exp(-(((u + v * 0.55 - 0.28 + 0.1 * v * v) / 0.13) ** 2));
      return (0.13 * first + 0.15 * second + 0.045 * streak * (1 - v * 0.5)) * (0.45 + 0.55 * power);
    };

    // One spot near the edge. Puts its colour in `spot` and returns how much of it is glass.
    const spot = new Float32Array(3);
    const edge = (x, y, px, py, qx, qy, soft) => {
      // How deep inside the shape this is, and which way the nearest edge faces.
      let depth;
      let nx = 0;
      let ny = 0;
      if (qx > 0 && qy > 0) {
        depth = radius - (qx ** corner + qy ** corner) ** (1 / corner);
        nx = qx ** (corner - 1);
        ny = qy ** (corner - 1);
        const length = Math.hypot(nx, ny);
        nx /= length;
        ny /= length;
      } else if (qx > qy) { depth = radius - qx; nx = 1; } else { depth = radius - qy; ny = 1; }
      const cover = Math.min(1, Math.max(0, depth * soft + 0.5));
      if (!cover) return 0;
      depth = Math.max(0, depth);
      if (px < 0) nx = -nx;
      if (py < 0) ny = -ny;

      // A lens that bends most at its rim.
      const bend = (Math.exp(-depth / 5) * 51.6 + Math.max(0, 4 - depth) * 3) * power;
      let bx = -nx * bend;
      let by = -ny * bend;
      // The rim itself looks at the middle of the glass, so what it shows runs on around the corners.
      const toX = Math.min(spineW, Math.max(-spineW, px)) - px;
      const toY = Math.min(spineH, Math.max(-spineH, py)) - py;
      const length = Math.hypot(toX, toY);
      if (length > 0.5) {
        const far = reach >= radius ? Math.min(1.4, Math.max(1, (length + depth) / reach)) : 1;
        const aimX = (toX / length) * far;
        const aimY = (toY / length) * far;
        const near = Math.exp((-depth * depth) / 98);
        const last = 1 - smooth(1.2, 3.4, depth);
        bx = mix(mix(bx, aimX * bend, near), aimX * reach, last);
        by = mix(mix(by, aimY * bend, near), aimY * reach, last);
      }

      // The light comes from the top left. It is bright on the edge that faces it, and
      // leaves through the opposite edge a little weaker. Just inside, the thick rim is
      // slightly darker, most of all on the side away from the light.
      const facing = -(nx * 0.42 + ny * 0.907);
      const lit = facing > 0 ? facing : facing * -0.8;
      const lip = fade((depth - 0.4 + 2.3 * (1 - lit)) / 0.7);
      const rim = Math.exp(-(((depth - 3.4) / 1.9) ** 2)) * (0.05 - 0.03 * facing) * Math.min(1, power + 0.25);
      const glow = fade((halfH - Math.abs(py)) / 8) * smooth(0, 16, halfW - Math.abs(px));
      // A fine bright line runs all the way round, and the thick edge glows softly inside it.
      const line = Math.exp(-(((depth - 0.75) / 0.62) ** 2)) * (0.2 + 0.26 * lit ** 3);
      const thick = (0.2 * Math.exp(-depth / 3.2) + 0.1 * Math.exp(-depth / 11)) * (0.3 + lit * lit) * (0.4 + 0.6 * power);
      const shine = (0.42 * lip + line + thick + 0.1 * glow - rim + sheen(px, py)) * 255;
      // Colours bend by slightly different amounts.
      const blue = sample(x + left + bx * 0.9 * scale, y + down + by * 0.9 * scale, 0);
      const green = sample(x + left + bx * scale, y + down + by * scale, 1);
      const red = sample(x + left + bx * 1.1 * scale, y + down + by * 1.1 * scale, 2);
      paint(spot, 0, blue, green, red, shine);
      return cover;
    };

    const sums = new Float32Array(3);
    for (let y = 0; y < h; y++) {
      if (y % 4 === 0) await pause();
      const py = (y + 0.5) / scale - halfH;
      const qy = Math.abs(py) - halfH + radius;
      for (let x = 0; x < w; x++) {
        const at = (y * w + x) * 4;
        const px = (x + 0.5) / scale - halfW;
        const qx = Math.abs(px) - halfW + radius;

        // Further in nothing bends: the picture behind, a little darker.
        if (radius - qx > CALM && radius - qy > CALM) {
          const i = (Math.min(sh - 1, y + down) * sw + Math.min(sw - 1, Math.max(0, x + left))) * 4;
          paint(out, at, pixels[i] / 256, pixels[i + 1] / 256, pixels[i + 2] / 256, sheen(px, py) * 255);
          out[at + 3] = 255;
          continue;
        }

        // The line along the edge is thinner than a pixel, so each pixel there is the
        // mix of nine spots. Otherwise the round corners would show small steps.
        const deep = qx > 0 && qy > 0 ? radius - (qx ** corner + qy ** corner) ** (1 / corner) : radius - Math.max(qx, qy);
        if (deep < -2) continue; // outside the shape
        const n = deep < 4 ? 3 : 1;
        let glass = 0;
        sums.fill(0);
        for (let k = 0; k < n * n; k++) {
          const dx = ((k % n) + 0.5) / n - 0.5;
          const dy = ((k / n | 0) + 0.5) / n - 0.5;
          const sx = px + dx / scale;
          const sy = py + dy / scale;
          const cover = edge(x + dx, y + dy, sx, sy, Math.abs(sx) - halfW + radius, Math.abs(sy) - halfH + radius, scale * n);
          glass += cover;
          for (let c = 0; c < 3; c++) sums[c] += Math.min(255, Math.max(0, spot[c])) * cover;
        }
        if (!glass) continue;
        for (let c = 0; c < 3; c++) out[at + c] = sums[c] / glass;
        out[at + 3] = (glass / (n * n)) * 255;
      }
    }
    canvas.width = w;
    canvas.height = h;
    // Exactly one of its pixels per pixel of the screen, or everything would look soft.
    canvas.style.width = `${w / scale}px`;
    canvas.style.height = `${h / scale}px`;
    canvas.getContext('2d').putImageData(image, 0, 0);
  }

  return { light, draw };
})();
