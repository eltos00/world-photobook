// Retain the point under the tap and let the browser pan the enlarged image.
export function photoZoom(stage, img, button) {
  let factor = 1;
  function set(n, x = stage.clientWidth / 2, y = stage.clientHeight / 2) {
    const ratio = n / factor;
    const left = (stage.scrollLeft + x) * ratio - x,
      top = (stage.scrollTop + y) * ratio - y;
    factor = n;
    stage.style.overflow = "auto";
    stage.style.display = "block";
    stage.style.touchAction =
      n > 1 ? "pan-x pan-y pinch-zoom" : "pan-y pinch-zoom";
    img.style.width = n * 100 + "%";
    img.style.height = n * 100 + "%";
    img.style.maxWidth = "none";
    img.style.maxHeight = "none";
    img.style.display = "block";
    img.style.objectFit = "contain";
    stage.scrollLeft = left;
    stage.scrollTop = top;
    button.textContent = n + "×";
    button.setAttribute("aria-label", n === 4 ? "還原圖片" : "放大圖片");
  }
  button.onclick = () => set(factor === 4 ? 1 : factor * 2);
  stage.onclick = (e) => {
    const rect = stage.getBoundingClientRect();
    set(
      factor === 4 ? 1 : factor * 2,
      e.clientX - rect.left,
      e.clientY - rect.top,
    );
  };
  set(1);
  return { reset: () => set(1), active: () => factor > 1 };
}
