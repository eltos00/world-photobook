// Only origins are persisted. The browser, not this application, owns authentication.
const key = "pb-original-sites-1";
const defaults = [
  "https://www.instagram.com",
  "https://instagram.com",
  "https://www.facebook.com",
  "https://facebook.com",
  "https://m.facebook.com",
];
function valid(origin) {
  try {
    const u = new URL(origin);
    return (
      u.protocol === "https:" && u.origin === origin && u.hostname.includes(".")
    );
  } catch {
    return false;
  }
}
function list() {
  try {
    const stored = JSON.parse(localStorage.getItem(key));
    if (Array.isArray(stored)) return new Set(stored.filter(valid));
  } catch {}
  return new Set(defaults);
}
export function originalSite(url) {
  return !!url && list().has(new URL(url).origin);
}
function set(origins, on) {
  const sites = list();
  for (const origin of origins)
    if (valid(origin)) {
      if (on) sites.add(origin);
      else sites.delete(origin);
    }
  localStorage.setItem(key, JSON.stringify([...sites]));
}
export function forgetOriginal(host) {
  set(
    [...list()].filter((origin) => new URL(origin).hostname === host),
    false,
  );
}
export function accountSettings(section, current) {
  const box = document.createElement("div");
  box.className = "accountSites";
  box.innerHTML =
    "<p>用原站開啟，沿用這個瀏覽器仍有效的登入。只記住網站地址，不讀取密碼或 Cookie。</p>";
  const status = document.createElement("small");
  status.setAttribute("role", "status");
  function row(label, origins) {
    const el = document.createElement("label");
    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = origins.every((origin) => list().has(origin));
    input.onchange = () => {
      try {
        set(origins, input.checked);
        status.textContent = input.checked
          ? "已記住。下次開啟會直接前往原站。"
          : "已改回閱讀模式，原站仍保留自己的登入狀態。";
      } catch {
        input.checked = !input.checked;
        status.textContent = "瀏覽器未允許儲存設定。";
      }
    };
    const a = document.createElement("a");
    a.href = origins[0] + "/";
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.textContent = "開啟 ↗";
    a.onclick = (e) => e.stopPropagation();
    el.append(input, document.createTextNode(label));
    const line = document.createElement("div");
    line.append(el, a);
    box.append(line);
  }
  row("Instagram", defaults.slice(0, 2));
  row("Facebook", defaults.slice(2));
  const sites = list();
  if (current && new URL(current).protocol === "https:")
    sites.add(new URL(current).origin);
  for (const origin of sites)
    if (!defaults.includes(origin)) row(new URL(origin).host, [origin]);
  box.append(status);
  const note = document.createElement("p");
  note.textContent =
    "在一般分頁登入一次，並依原站選項選擇保持登入。手機 App 和不同瀏覽器的登入可能各自獨立。關閉此選項後，閱讀模式只能讀取公開內容。";
  box.append(note);
  if (location.hostname.endsWith(".preview.chatgpt.site")) {
    const info = document.createElement("p");
    info.textContent =
      "私人預覽由 ChatGPT 管理登入。請使用安裝此捷徑的同一個瀏覽器，登入到期時仍須由本人重新驗證。";
    box.append(info);
  }
  section.append(box);
}
