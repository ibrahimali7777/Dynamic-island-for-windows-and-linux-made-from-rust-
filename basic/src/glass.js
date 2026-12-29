// Liquid glass. Takes a picture of the desktop behind the island and draws it as
// clear glass would show it: hardly blurred, not too bright, and bent at the edge.
// It is drawn once, not on every frame, and in short turns, so nothing has to wait for it.
const Glass = (() => {
  const CORNER = 2.38; // the same corner as superellipse(1.25) in style.css
  const CALM = 40; // this many page pixels from the edge nothing bends any more
  const VIVID = 1.18; // colours look a little stronger through it
  const BRIGHTEST = 134; // white text is easy to read on anything darker than this

  // The glass is clear, but white text on it has to stay easy to read. So only what is
  // bright behind it gets darker, and the rest keeps its colours.
  const DIM = Float32Array.from({ length: 256 }, (_, light) => 0.94 / Math.cbrt(1 + (light / BRIGHTEST) ** 3));

  // Lets everything else go first whenever a few milliseconds have passed.
  let started = 0;
  const pause = () => (performance.now() - started < 5 ? null : new Promise((go) => setTimeout(() => { started = performance.now(); go(); })));

  // Three quick box blurs look like one smooth blur.
  async function blur(from, w, h, radius) {
    let a = Uint16Array.from(from, (v) => v * 256); // half the memory of ordinary numbers, and still exact enough
    let b = new Uint16Array(a.length);
    const size = radius * 2 + 1;
    const line = (count, step, start) => {
      const last = start + (count - 1) * step;
      for (let c = 0; c < 3; c++) {
        let sum = a[start + c] * (radius + 1);
        for (let i = 1; i <= radius; i++) sum += a[Math.min(start + i * step, last) + c];
        for (let i = 0; i < count; i++) {
          const at = start + i * step;
          b[at + c] = sum / size;
          sum += a[Math.min(at + (radius + 1) * step, last) + c] - a[Math.max(at - radius * step, start) + c];
        }
      }
    };
    for (let pass = 0; pass < 3; pass++) {
      for (let y = 0; y < h; y++) { line(w, 4, y * w * 4); if (y % 8 === 0) await pause(); }
      [a, b] = [b, a];
      for (let x = 0; x < w; x++) { line(h, w * 4, x * 4); if (x % 8 === 0) await pause(); }
      [a, b] = [b, a];
    }
    return a;
  }

  // `data` is what the app sends: width, height, then blue, green, red and one unused byte per pixel.
  async function read(data, scale) {
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    const [w, h] = new Uint32Array(bytes.slice(0, 8).buffer);
    if (!w || !h || bytes.length !== 8 + w * h * 4) return null;
    const pixels = await blur(bytes.subarray(8), w, h, Math.max(1, Math.round(1.6 * scale)));
    return { w, h, pixels, scale };
  }

  const mix = (a, b, t) => a + (b - a) * t;
  const smooth = (from, to, v) => { const t = Math.min(1, Math.max(0, (v - from) / (to - from))); return t * t * (3 - 2 * t); };
  const fade = (v) => 1 / (1 + Math.exp(1.7 * v)); // half at the line itself, nothing far inside

  // Draws a piece of glass of this size (in page pixels), hanging from the top centre.
  // How it bends and catches light follows the glass shader of BubuOS (MIT licence):
  // https://github.com/Hellomyfriend19/BubuOS, see THIRD-PARTY.md.
  async function draw(canvas, behind, width, height, radius, top) {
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

    const paint = (at, blue, green, red, shine) => {
      const light = blue * 0.11 + green * 0.59 + red * 0.3;
      const dim = DIM[(light + Math.max(blue, green, red)) / 2 | 0];
      out[at] = (light + (red - light) * VIVID) * dim + shine;
      out[at + 1] = (light + (green - light) * VIVID) * dim + shine;
      out[at + 2] = (light + (blue - light) * VIVID) * dim + shine;
    };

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
          paint(at, pixels[i] / 256, pixels[i + 1] / 256, pixels[i + 2] / 256, 0);
          out[at + 3] = 255;
          continue;
        }

        // How deep inside the shape this is, and which way the nearest edge faces.
        let depth;
        let nx = 0;
        let ny = 0;
        if (qx > 0 && qy > 0) {
          depth = radius - (qx ** CORNER + qy ** CORNER) ** (1 / CORNER);
          nx = qx ** (CORNER - 1);
          ny = qy ** (CORNER - 1);
          const length = Math.hypot(nx, ny);
          nx /= length;
          ny /= length;
        } else if (qx > qy) { depth = radius - qx; nx = 1; } else { depth = radius - qy; ny = 1; }
        const cover = Math.min(1, Math.max(0, depth * scale + 0.5));
        if (!cover) continue; // outside the shape
        depth = Math.max(0, depth);
        const upright = ny;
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
          const line = 1 - smooth(1.2, 3.4, depth);
          bx = mix(mix(bx, aimX * bend, near), aimX * reach, line);
          by = mix(mix(by, aimY * bend, near), aimY * reach, line);
        }

        // Light: a bright lip at the top and bottom, a thin line all around, and a soft glow.
        const lip = fade((depth - 0.35 + 2.5 * (1 - upright)) / 0.7);
        const glow = fade((halfH - Math.abs(py)) / 8) * smooth(0, 16, halfW - Math.abs(px));
        const shine = (0.6 * lip + 0.24 * fade((depth - 0.6) / 0.35) + 0.1 * glow) * 255;
        // Colours bend by slightly different amounts.
        const blue = sample(x + left + bx * 0.92 * scale, y + down + by * 0.92 * scale, 0);
        const green = sample(x + left + bx * scale, y + down + by * scale, 1);
        const red = sample(x + left + bx * 1.08 * scale, y + down + by * 1.08 * scale, 2);
        paint(at, blue, green, red, shine);
        out[at + 3] = cover * 255;
      }
    }
    canvas.width = w;
    canvas.height = h;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    canvas.getContext('2d').putImageData(image, 0, 0);
  }

  return { read, draw };
})();
