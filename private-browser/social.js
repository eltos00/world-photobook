import { images as engines } from "./engines.js?recover=14";

export const networks = {
  ig: {
    name: "Instagram",
    site: "instagram.com",
    login: "https://www.instagram.com/accounts/login/",
  },
  fb: {
    name: "Facebook",
    site: "facebook.com",
    login: "https://www.facebook.com/login/",
    native: "https://www.facebook.com/search/photos/?q=",
  },
};
export function postURL(raw, source) {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.port || url.username || url.password)
      return;
    const site = networks[source].site;
    if (![site, "www." + site, "m." + site].includes(url.hostname)) return;
    const path = url.pathname;
    if (
      source === "ig"
        ? /^\/(?:[\w.]+\/)?(?:p|reel|tv)\/[\w-]+\/?$/.test(path)
        : /^\/(?:[\w.-]+\/)?(?:posts|photos|reel|videos)\/[\w.-]+(?:\/[\w.-]+)*\/?$/.test(
            path,
          ) ||
          (/^\/photo(?:\.php|\/)?$/.test(path) &&
            /^\d+$/.test(url.searchParams.get("fbid")))
    )
      return url.href;
  } catch {}
}
export function restricted(q, sources) {
  const sites = sources.map((key) => "site:" + networks[key].site);
  return sites.length
    ? q + " " + (sites.length === 1 ? sites[0] : "(" + sites.join(" OR ") + ")")
    : q;
}
export function nativeLinks(container, sources, query) {
  container.hidden = !sources.length;
  container.replaceChildren();
  if (!sources.length) return;
  const logins = document.createElement("div");
  const engine = document.createElement("select");
  engine.setAttribute("aria-label", "免費搜尋引擎");
  for (const [key, [name]] of Object.entries(engines))
    engine.add(new Option(name, key));
  const root = container.closest(".catalog");
  engine.value = root?.dataset.engine || "google";
  engine.onchange = () => {
    if (root) root.dataset.engine = engine.value;
  };
  const searches = document.createElement("div");
  const direct = document.createElement("div");
  direct.className = "directSearch";
  const header = document.createElement("label");
  header.textContent = "搜公開貼文";
  header.append(engine);
  const details = document.createElement("details");
  details.innerHTML = "<summary>原站登入與站內搜尋</summary>";
  const hint = document.createElement("small");
  hint.textContent =
    "原站可能要求登入或忽略搜尋詞。若只開了首頁，可複製關鍵字到 App 搜尋。";
  const copy = document.createElement("button");
  copy.type = "button";
  copy.textContent = "複製搜尋詞";
  const manual = document.createElement("input");
  manual.readOnly = true;
  manual.hidden = true;
  manual.setAttribute("aria-label", "可複製的搜尋詞");
  copy.onclick = async () => {
    const text = query();
    manual.value = text;
    manual.hidden = false;
    manual.select();
    try {
      await navigator.clipboard.writeText(text);
      copy.textContent = "已複製搜尋詞";
    } catch {
      copy.textContent = "請長按文字複製";
    }
  };
  function link(label, destination) {
    const a = document.createElement("a");
    a.textContent = label + " ↗";
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    const update = () => {
      a.href = destination();
    };
    update();
    a.onfocus = a.onpointerdown = a.oncontextmenu = update;
    a.onclick = (e) => {
      e.stopPropagation();
      update();
    };
    return a;
  }
  for (const key of sources) {
    const { name, login, native } = networks[key];
    const existing = link("開啟 " + name, () => new URL(login).origin + "/");
    existing.dataset.account = key;
    direct.append(existing);
    const signIn = link("切換或登入 " + name, () => login);
    signIn.dataset.login = key;
    logins.append(signIn);
    const launch = link(
      "搜尋 " + key.toUpperCase(),
      () =>
        engines[engine.value][1] +
        encodeURIComponent(restricted(query(), [key])),
    );
    launch.dataset.platform = key;
    searches.append(launch);
    if (native) direct.append(
      link(
        key.toUpperCase() + " 站內搜尋",
        () => native + encodeURIComponent(query()),
      ),
    );
  }
  searches.className = "platformSearch";
  const resume = document.createElement("div");
  resume.append(...direct.querySelectorAll("[data-account]"));
  const notice = document.createElement("small");
  notice.textContent = "已登入可直接開啟原站。需要換帳號時才使用下方登入入口。";
  details.append(notice, resume, direct, logins, hint, copy, manual);
  container.append(header, searches, details);
}
export function sourcePicker(form, query, allowWeb = false) {
  const panel = document.createElement("div");
  panel.className = "sourcePicker";
  panel.innerHTML =
    '<label>圖片來源<select aria-label="圖片來源"><option value="both">Instagram ＋ Facebook</option><option value="ig">Instagram</option><option value="fb">Facebook</option></select></label><div class="twBrowse"><button type="button" class="twWall">台灣穿搭牆 · PopDaily</button></div>';
  panel.querySelector(".twWall").hidden = form.id !== "findBooks";
  const picker = panel.querySelector("select");
  if (allowWeb) picker.add(new Option("不限網站", "web"));
  const sources = () =>
    panel.hidden || picker.value === "web"
      ? []
      : picker.value === "both"
        ? ["ig", "fb"]
        : [picker.value];
  const update = () => {
    form.dispatchEvent(new Event("scopechange"));
  };
  picker.onchange = update;
  const actions = form.querySelector(".photoEngines");
  actions.before(panel);
  return {
    sources,
    show(on) {
      if (on) picker.closest("label").after(actions);
      else panel.after(actions);
      panel.hidden = !on;
      update();
    },
    picker,
  };
}
