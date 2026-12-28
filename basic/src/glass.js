// Liquid glass. Takes a picture of the desktop behind the island and draws it as
// clear glass would show it: softly blurred, a little darker, and bent at the edge.
// It is drawn once, not on every frame, and in short turns, so nothing has to wait for it.
const Glass = (() => {
  const CORNER = 2.38; // the same corner as superellipse(1.25) in style.css

  // Lets everything else go first whenever a few milliseconds have passed.
  let started = 0;
  const pause = () => (performance.now() - started < 5 ? null : new Promise((go) => setTimeout(() => { started = performance.now(); go(); })));

  // Three quick box blurs look like one smooth blur.
  async function blur(from, w, h, radius) {
    let a = Float32Array.from(from);
    let b = new Float32Array(a.length);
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
    const pixels = await blur(bytes.subarray(8), w, h, Math.max(1, Math.round(3.4 * scale)));
    return { w, h, pixels, scale };
  }

  // Draws a piece of glass of this size (in page pixels), hanging from the top centre.
  async function draw(canvas, behind, width, height, radius, top) {
    const { w: sw, h: sh, pixels, scale } = behind;
    const w = Math.round(width * scale);
    const h = Math.round(height * scale);
    const r = radius * scale;
    const left = Math.round((sw - w) / 2);
    const down = Math.round(top * scale);
    const image = new ImageData(w, h);
    const out = image.data;

    // Bright wallpapers need darker glass, or white text could not be read.
    const lights = [];
    for (let y = 0; y < h; y += 4) {
      for (let x = 0; x < w; x += 4) {
        const i = (Math.min(sh - 1, y + down) * sw + Math.min(sw - 1, Math.max(0, x + left))) * 4;
        lights.push(pixels[i] * 0.11 + pixels[i + 1] * 0.59 + pixels[i + 2] * 0.3);
      }
    }
    lights.sort((a, b) => a - b);
    const bright = (lights[lights.length >> 1] + lights[Math.floor(lights.length * 0.95)]) / 510;
    const shade = 0.3 + 0.42 * bright;
    const tint = [30, 20, 18]; // blue, green, red

    const band = Math.min(r, 15 * scale); // how far in the edge bends light
    const reach = Math.min(h * 0.45, 30 * scale); // how much it bends
    const rim = Math.max(1, 1.1 * scale);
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
      return upper * (1 - fy) + lower * fy;
    };

    for (let y = 0; y < h; y++) {
      if (y % 4 === 0) await pause();
      const py = y + 0.5 - h / 2;
      const qy = Math.abs(py) - h / 2 + r;
      for (let x = 0; x < w; x++) {
        const px = x + 0.5 - w / 2;
        const qx = Math.abs(px) - w / 2 + r;
        // How deep inside the shape this is, and which way the nearest edge faces.
        let depth;
        let nx = 0;
        let ny = 0;
        if (qx > 0 && qy > 0) {
          depth = r - (qx ** CORNER + qy ** CORNER) ** (1 / CORNER);
          nx = qx ** (CORNER - 1);
          ny = qy ** (CORNER - 1);
          const length = Math.hypot(nx, ny);
          nx /= length;
          ny /= length;
        } else if (qx > qy) { depth = r - qx; nx = 1; } else { depth = r - qy; ny = 1; }
        if (px < 0) nx = -nx;
        if (py < 0) ny = -ny;

        const at = (y * w + x) * 4;
        const near = Math.max(0, 1 - Math.max(0, depth) / band);
        const bend = near ? reach * (1 - Math.sqrt(1 - near * near)) : 0;
        // Light from the upper left catches the rim there, and again opposite.
        const facing = nx * -0.45 + ny * -0.89;
        const line = Math.max(0, 1 - Math.abs(depth - rim * 0.6) / rim);
        const shine = line * (0.08 + 0.2 * facing * facing) + near ** 3 * 0.035 + (1 - y / h) * 0.025;
        for (let c = 0; c < 3; c++) {
          // Colours bend by slightly different amounts, like in real glass.
          const far = bend * (1 + (c - 1) * 0.06);
          let v = sample(x + left - nx * far, y + down - ny * far, c);
          v = v * (1 - shade) + tint[c] * shade;
          v += (255 - v) * shine;
          out[at + 2 - c] = v;
        }
        out[at + 3] = Math.min(1, Math.max(0, depth + 0.5)) * 255; // see-through outside the shape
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
