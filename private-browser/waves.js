export function waves(c) {
  const w = c.offsetWidth,
    h = c.offsetHeight,
    ctx = c.getContext("2d");
  c.width = w * 2;
  c.height = h * 2;
  ctx.scale(2, 2);
  for (let side of [0, 1]) {
    ctx.save();
    if (side) {
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
    }
    const gradient = ctx.createLinearGradient(0, 0, w * 0.54, 0);
    gradient.addColorStop(0, side ? "#9873ff66" : "#599dff66");
    gradient.addColorStop(1, "#899bff00");
    ctx.strokeStyle = gradient;
    ctx.lineWidth = 0.78;
    for (let i = 0; i < 40; i++) {
      const k = i / 40;
      ctx.beginPath();
      ctx.moveTo(-5, h * (0.33 + 0.27 * k + side * 0.05));
      ctx.bezierCurveTo(
        w * 0.17,
        h * (0.24 + 0.36 * k + side * 0.04),
        w * 0.23,
        h * (0.77 - 0.29 * k),
        w * 0.58,
        h * (0.48 + 0.05 * k),
      );
      ctx.stroke();
    }
    for (let i = 0; i < 18; i++) {
      let x = (0.018 + ((i * 47 + side * 11) % 100) / 275) * w,
        y = (0.055 + ((i * 31 + side * 21) % 100) / 175) * h;
      ctx.fillStyle = side ? "#9976fc70" : "#568bfe70";
      if (i % 4 === 0) {
        ctx.beginPath();
        ctx.moveTo(x, y - 6);
        ctx.quadraticCurveTo(x, y, x - 5, y);
        ctx.quadraticCurveTo(x, y, x, y + 6);
        ctx.quadraticCurveTo(x, y, x + 5, y);
        ctx.quadraticCurveTo(x, y, x, y - 6);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(x, y, 1 + (i % 3) * 0.7, 0, 7);
        ctx.fill();
      }
    }
    ctx.restore();
  }
}
