// The original Petri Dish mark used a 40px badge and three orbiting cells.
// Cache the PNGs once so animation never needs the simulation or a redraw.
export function mountFavicon(link) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (!ctx) return () => {};
  ctx.scale(64 / 40, 64 / 40);
  const cells = [
    {x: -4, y: -3, radius: 2, color: "#edb766"},
    {x: 4.5, y: 3.5, radius: 2.5, color: "#ddde9f"},
    {x: -3.5, y: 5.5, radius: 1.5, color: "rgba(237,183,102,.72)"},
  ];
  const frameCount = 16;
  const frames = Array.from({length: frameCount}, (_, frame) => {
    ctx.clearRect(0, 0, 40, 40);
    ctx.beginPath();
    ctx.roundRect(0.5, 0.5, 39, 39, 10.5);
    ctx.fillStyle = "#332819";
    ctx.fill();
    ctx.strokeStyle = "#6e5131";
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(20, 20, 11.5, 0, 2 * Math.PI);
    ctx.strokeStyle = "#c28b4b";
    ctx.stroke();

    ctx.save();
    ctx.translate(20, 20);
    ctx.rotate(2 * Math.PI * frame / frameCount);
    for (const cell of cells) {
      ctx.beginPath();
      ctx.arc(cell.x, cell.y, cell.radius, 0, 2 * Math.PI);
      ctx.fillStyle = cell.color;
      ctx.fill();
    }
    ctx.restore();
    return canvas.toDataURL("image/png");
  });

  let frame = 0;
  let timer = null;
  link.href = frames[frame];
  return running => {
    if (!running) {
      clearInterval(timer);
      timer = null;
    } else if (timer === null) {
      timer = setInterval(() => {
        frame = (frame + 1) % frames.length;
        link.href = frames[frame];
      }, 150);
    }
  };
}
