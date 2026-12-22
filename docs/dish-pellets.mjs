// Display transport only. Each frame owns its buffer, so transferring it
// cannot detach the simulation's food or any historical checkpoint.
export function packPellets(pellets) {
  const values = new Float64Array(3 * pellets.length);
  let i = 0;
  for (const pellet of pellets) {
    values[i++] = pellet.x;
    values[i++] = pellet.y;
    values[i++] = pellet.food;
  }
  return values;
}

export function foodInReach(values, entity) {
  let total = 0;
  const r2 = entity.r ** 2;
  for (let i = 0; i < values.length; i += 3) {
    if ((values[i] - entity.x) ** 2 + (values[i + 1] - entity.y) ** 2 <= r2)
      total += values[i + 2];
  }
  return total;
}

function radius(food, nominal, zoomScale) {
  return Math.min(4, Math.max(.7, 1.35 * Math.sqrt(food / nominal) * zoomScale));
}

// Composite an amber dot at its subpixel center. Use a one-pixel smooth edge
// and source-over coverage where dots overlap. Clamp both axes separately
// so partially visible dots at high zoom never wrap onto another scanline.
function stamp(data, w, h, x, y, r) {
  const outer = r + .5;
  const limit = outer * outer;
  const solid = Math.max(0, r - .5) ** 2;
  const x0 = Math.max(0, Math.ceil(x - outer)), x1 = Math.min(w - 1, Math.floor(x + outer));
  const y0 = Math.max(0, Math.ceil(y - outer)), y1 = Math.min(h - 1, Math.floor(y + outer));
  for (let row = y0; row <= y1; row++) {
    const dy2 = (row - y) ** 2;
    let j = 4 * (row * w + x0);
    for (let col = x0; col <= x1; col++, j += 4) {
      const d2 = (col - x) ** 2 + dy2;
      if (d2 >= limit || data[j + 3] === 255) continue;
      data[j] = 242;
      data[j + 1] = 188;
      data[j + 2] = 113;
      data[j + 3] = d2 <= solid ? 255 :
        data[j + 3] + (255 - data[j + 3]) * (outer - Math.sqrt(d2));
    }
  }
}

// Reuse a single canvas limited to the visible part of the dish. Its pixels
// only represent the display. Counts and inspection always use full precision.
export function createPelletPainter(makeCanvas = () => document.createElement("canvas")) {
  let layer, surface, image, previous;
  return function paintPellets(ctx, values, nominal, zoom, cx, cy, scale, boundary, ratio) {
    const zoomScale = Math.sqrt(zoom);
    const width = ctx.canvas.width, height = ctx.canvas.height;
    if (values.length < 3 * 2048) {
      // Sparse scenes avoid the fixed cost of clearing and uploading a bitmap.
      ctx.fillStyle = "#f2bc71";
      for (let i = 0; i < values.length; i += 3) {
        const x = cx + values[i] * scale, y = cy - values[i + 1] * scale;
        if (x < -4 || y < -4 || x > width / ratio + 4 || y > height / ratio + 4) continue;
        ctx.beginPath();
        ctx.arc(x, y, radius(values[i + 2], nominal, zoomScale), 0, Math.PI * 2);
        ctx.fill();
      }
      return;
    }
    const left = Math.max(0, Math.floor((cx - boundary) * ratio));
    const top = Math.max(0, Math.floor((cy - boundary) * ratio));
    const w = Math.min(width, Math.ceil((cx + boundary) * ratio)) - left;
    const h = Math.min(height, Math.ceil((cy + boundary) * ratio)) - top;
    if (w <= 0 || h <= 0) return;
    if (!layer || layer.width !== w || layer.height !== h) {
      layer ??= makeCanvas();
      layer.width = w;
      layer.height = h;
      surface = layer.getContext("2d");
      image = surface.createImageData(w, h);
      previous = null;
    }
    const key = [values, nominal, zoom, cx, cy, scale, ratio, left, top];
    if (!previous || key.some((v, i) => v !== previous[i])) {
      const pixels = image.data;
      pixels.fill(0);
      for (let i = 0; i < values.length; i += 3) {
        const x = (cx + values[i] * scale) * ratio - left - .5;
        const y = (cy - values[i + 1] * scale) * ratio - top - .5;
        const r = ratio * radius(values[i + 2], nominal, zoomScale);
        if (x < -r - .5 || y < -r - .5 || x > w + r || y > h + r) continue;
        stamp(pixels, w, h, x, y, r);
      }
      surface.putImageData(image, 0, 0);
      previous = key;
    }
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(layer, left, top);
    ctx.restore();
  };
}
