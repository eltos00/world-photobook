const state = window.privateLaunch;
const installed = () => state.installedWindow || state.installed;
const entry = new URL("./?install=1",location.href).href;
function refresh() {
  const card = document.querySelector(".installCard");
  if (installed()) card?.remove();
  const label = card?.querySelector("[data-act=install] span");
  if (label)
    label.textContent = state.request ? "安裝到主畫面" : "桌面啟動設定";
  const b = card?.querySelector("[data-act=windowMode]");
  if (b)
    b.textContent = document.fullscreenElement ? "退出全螢幕" : "全螢幕開啟";
  const direct = document.querySelector("#installNow");
  if (direct) direct.hidden = !state.request;
  const note = document.querySelector("#installNote");
  if (note && installed()) {
    note.textContent =
      "已完成安裝。請回到手機主畫面，點選 Private Browser 圖示開啟。";
    document.querySelector("#installSteps")?.remove();
  }
}
window.addEventListener("installstatechange", refresh);
document.addEventListener("fullscreenchange", refresh);
if ("serviceWorker" in navigator)
  navigator.serviceWorker
    .register("./sw.js?recover=30", { updateViaCache: "none" })
    .catch(() => {
      state.workerError = true;
      const message = document.getElementById("installError");
      if (message) message.hidden = false;
    });
export function showShortcut(home, icon) {
  if (installed() || localStorage.getItem("skipInstall")) return;
  const card = document.createElement("div");
  card.className = "installCard";
  card.innerHTML =
    '<button data-act="install">' +
    icon("smartphone") +
    "<span></span></button>" +
    (document.fullscreenEnabled
      ? '<button data-act="windowMode"></button>'
      : "") +
    '<button data-act="dismissInstall" aria-label="關閉捷徑提示">' +
    icon("x") +
    "</button>";
  home.querySelector(".privacy").before(card);
  refresh();
}
async function promptInstall(popup) {
  const request = state.request;
  if (!request) return;
  state.request = null;
  refresh();
  try {
    await request.prompt();
    const { outcome } = await request.userChoice;
    if (outcome === "accepted") {
      popup(
        "桌面啟動",
        '<p id="installNote" role="status">已送出安裝要求。請等手機完成安裝後，從主畫面或應用程式列表點選 Private Browser。</p>',
      );
      refresh();
      return;
    }
  } catch {}
  install(popup, true);
}
export function install(popup, guide = false) {
  if (installed()) {
    popup(
      "桌面啟動",
      state.installedWindow
        ? "<p>你已從獨立視窗開啟 Private Browser。</p>"
        : "<p>已完成安裝。請從主畫面點選 Private Browser。</p>",
    );
    return;
  }
  if (state.request && !guide) return promptInstall(popup);
  popup(
    "從手機桌面開啟",
    `
 <div class="appIdentity"><img src="./app192.png" alt=""><div><b>Private Browser</b><small>私人瀏覽器 · 網頁應用程式</small></div></div>
 <p id="installNote" role="status">設定一次，之後點桌面圖示即可啟動。支援的手機會以全螢幕顯示。</p>
 <button hidden class="primary" id="installNow">安裝到主畫面</button>
 <div id="installSteps">
 <ol><li>用 Brave 或 Chrome 的一般分頁開啟此頁。</li>
 <li>若未出現安裝按鈕，點瀏覽器的 <b>⋮</b>。Brave 通常在右下角，Chrome 通常在右上角。</li>
 <li>選「安裝應用程式」，或「加到主畫面」後選「安裝」。回到桌面，點選上方圖示。</li></ol>
 <p id="installError" hidden>此分頁無法啟用網站服務，請改用外部瀏覽器的一般分頁。</p>
 <small>若只有「建立捷徑」，圖示可能仍開啟一般分頁。可以複製連結到 Chrome 再試。切換瀏覽器前可在設定備份本機資料。</small>
 <button id="copyPreview">複製安裝連結</button>
 ${document.fullscreenEnabled ? '<button data-act="windowMode">在此分頁切換全螢幕</button>' : ""}</div>`,
  );
  document.querySelector("#installError").hidden = !state.workerError;
  document.querySelector("#installNow").onclick = () => promptInstall(popup);
  const button = document.getElementById("copyPreview");
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText(entry);
      button.textContent = "已複製安裝連結";
    } catch {
      const input = document.createElement("input");
      input.readOnly = true;
      input.value = entry;
      button.replaceWith(input);
      input.select();
    }
  };
  refresh();
}

if("serviceWorker" in navigator){
 let checked=Date.now();
 const check=async()=>{
   if(document.hidden||!navigator.onLine||Date.now()-checked<21600000)return;
   try{const r=await navigator.serviceWorker.getRegistration();if(r){await r.update();checked=Date.now()}}catch{}
 };
 setInterval(check,60000);document.addEventListener("visibilitychange",check);window.addEventListener("online",check);
}
