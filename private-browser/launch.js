// Listen before the main module graph loads. Only use this one-shot event
// in response to a user gesture. Never persist it or the user's auth state.
(() => {
  const installedWindow =
    ["fullscreen", "standalone", "minimal-ui"].some(
      (mode) => matchMedia("(display-mode: " + mode + ")").matches,
    ) || navigator.standalone === true;
  const state = (window.privateLaunch = {
    installedWindow,
    request: null,
    installed: false,
  });
  const update = () => window.dispatchEvent(new Event("installstatechange"));
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    state.request = event;
    update();
  });
  window.addEventListener("appinstalled", () => {
    state.installed = true;
    state.request = null;
    update();
  });
  if (installedWindow) document.documentElement.classList.add("appWindow");
})();

// Paint the self-contained splash before styles, icons or module dependencies.
(() => {
  const boot=document.getElementById("pbBoot");
  if(!boot)return;
  const showMotion=!matchMedia("(prefers-reduced-motion: reduce)").matches &&
    (window.privateLaunch.installedWindow||location.search==="?launch=pwa"||(!location.search&&!location.hash));
  let finished=false;
  function problem(text){
    if(finished)return;
    boot.classList.add("failed");
    document.getElementById("pbProblem").textContent=text;
  }
  const styles=[...document.querySelectorAll("link[data-ui]")].map(link=>new Promise(resolve=>{
    link.addEventListener("load",resolve,{once:true});
    link.addEventListener("error",()=>problem("介面樣式載入失敗，請重新連線。"),{once:true});
    link.media="all";
    if(link.sheet)resolve();
  }));
  boot.querySelector("a").addEventListener("click",e=>e.stopPropagation());
  window.addEventListener("error",e=>{
    if(e.target?.tagName==="SCRIPT"||e.message)
      problem("啟動程式載入失敗，請確認私人預覽連線後重試。");
  },true);
  const timeout=setTimeout(()=>problem(navigator.onLine?"啟動時間過長，請確認私人預覽連線或重新登入。":"裝置目前離線，尚未備妥啟動檔案。"),7500);
  window.privateLaunch.ready=async()=>{
    await Promise.all(styles);
    if(!document.querySelector("main > *"))return;
    finished=true;
    clearTimeout(timeout);
    const end=()=>{
      boot.classList.add("done");
      setTimeout(()=>boot.remove(),380);
    };
    if(!showMotion||boot.classList.contains("failed")){boot.remove();return}
    const wait=setTimeout(end,Math.max(0,1270-(performance.now()-window.privateLaunch.started)));
    boot.addEventListener("pointerdown",()=>{clearTimeout(wait);end()},{once:true});
  };
  window.privateLaunch.started=performance.now();
})();
