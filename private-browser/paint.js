// Only an opaque handle is kept in this PWA window, outside the backup.
const sessionKey = "private-chapter-session";
let memory = null;
function handle(value) {
  if (value !== undefined) {
    memory = value;
    try {
      if (value) sessionStorage.setItem(sessionKey, value);
      else sessionStorage.removeItem(sessionKey);
    } catch {}
  }
  try {
    return sessionStorage.getItem(sessionKey) || memory;
  } catch {
    return memory;
  }
}
export function hasChapterSession() {
  return !!handle();
}
export async function forgetChapterSession() {
  const chapterKey = handle();
  handle(null);
  if (!chapterKey) return true;
  try {
    const response = await fetch("/paint", {
      method: "POST",
      headers: { "X-Reader": "1", "Content-Type": "application/json" },
      body: JSON.stringify({ action: "forget", chapterKey }),
      keepalive: true,
    });
    return response.ok;
  } catch {
    return false;
  }
}
export function blockerName(id) {
  return new Map([
    ["age", "年齡提示"],
    ["guide", "第二步推廣提示"],
    ["promotion", "第三步付款推廣視窗"],
    ["shunt", "分流選擇視窗"],
    ["login", "登入視窗"],
    ["captcha", "驗證碼視窗"],
    ["frame", "內嵌視窗"],
    ["form", "表單"],
    ["backdrop", "視窗背景遮罩"],
    ["dialog", "其他對話框"],
  ]).get(id);
}
function showNotice(prompt, signal, allowSession) {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve(false);
    const dialog = document.createElement("dialog");
    dialog.className = "sourceNotice";
    const section = document.createElement("section");
    const heading = document.createElement("b");
    heading.textContent =
      prompt.host +
      (prompt.kind === "shunt"
        ? " · 分流提示"
        : prompt.kind === "guide"
          ? " · 後續提示"
          : " 的原站提示");
    const text = document.createElement("p");
    text.textContent = prompt.text;
    text.style.whiteSpace = "pre-line";
    section.append(heading, text);
    for (const link of prompt.links) {
      const a = document.createElement("a");
      a.href = link.url;
      a.target = "_blank";
      a.rel = "noreferrer noopener";
      a.textContent = link.label;
      section.append(a);
    }
    const hint = document.createElement("p");
    const remember = document.createElement("input");
    if (allowSession && prompt.kind === "guide") {
      remember.type = "checkbox";
      remember.checked = true;
      const label = document.createElement("label");
      label.className = "rememberChapter";
      label.append(remember, "在此視窗記住同站確認");
      section.append(label);
      hint.className = "chapterNote";
      hint.textContent =
        "私人預覽會暫存原站確認 Cookie，換章時自動送回同站。閒置 30 分鐘後清除，可在設定提前清除。";
    } else hint.textContent = "請依實際情況選擇。繼續會將你的選擇送至原站。";
    const cancel = document.createElement("button"),
      confirm = document.createElement("button");
    cancel.textContent = ["guide", "shunt"].includes(prompt.kind)
      ? "離開"
      : "未滿 18 歲或不繼續，離開";
    cancel.autofocus = true;
    confirm.textContent =
      prompt.kind === "shunt" ? "關閉分流提示" : prompt.label;
    confirm.className = "primary";
    section.append(hint, cancel, confirm);
    dialog.append(section);
    document.body.append(dialog);
    const stop = () => dialog.close("leave");
    signal.addEventListener("abort", stop, { once: true });
    cancel.onclick = stop;
    confirm.onclick = (e) => {
      if (e.isTrusted && navigator.userActivation.isActive)
        dialog.close("choice");
    };
    dialog.onclose = () => {
      signal.removeEventListener("abort", stop);
      dialog.remove();
      resolve(
        dialog.returnValue === "choice" && !signal.aborted
          ? { remember: remember.checked }
          : false,
      );
    };
    dialog.showModal();
  });
}
export function painter(
  url,
  signal,
  leave,
  { smart = true, report, initial, format } = {},
) {
  let activeId = initial?.id,
    opening = activeId ? Promise.resolve({ id: activeId }) : null;
  const site = new URL(url);
  const allowSession =
    site.origin === "https://18comic.vip" &&
    /^\/photo\/\d+\/?$/.test(site.pathname);
  async function post(
    body,
    retryTransport = !!initial && body.action === "page",
  ) {
    const close = body.action === "close";
    let response;
    try {
      response = await fetch("/paint", {
        method: "POST",
        headers: { "X-Reader": "1", "Content-Type": "application/json" },
        body: JSON.stringify(body),
        keepalive: close,
        signal: close ? undefined : signal,
      });
    } catch (error) {
      if (signal.aborted || !retryTransport || !(error instanceof TypeError))
        throw error;
    }
    if (
      retryTransport &&
      (!response || [502, 503, 504].includes(response.status))
    ) {
      await response?.body?.cancel().catch(() => {});
      await new Promise((resolve) => setTimeout(resolve, 450));
      signal.throwIfAborted();
      return post(body, false);
    }
    const continuity = response.headers.get("X-Chapter-Session");
    if (allowSession && !signal.aborted && continuity === "expired")
      handle(null);
    if (!close && !signal.aborted)
      report?.({
        continuity,
        layer:
          response.headers.get("X-Reader-Layer") ||
          (body.action === "page" && response.status === 422
            ? "unfinished"
            : null),
        index: body.index,
        promo: response.headers.get("X-Reader-Promo") === "closed",
        blocker: response.headers.get("X-Reader-Blocker"),
        ads: response.headers.has("X-Reader-Ads")
          ? Number(response.headers.get("X-Reader-Ads"))
          : null,
      });
    if (!response.ok) {
      const data = await response
        .json()
        .catch(() => ({ error: "預覽連線失敗 · HTTP " + response.status }));
      const error = new Error(data.error || "繪圖失敗");
      error.layer = response.headers.get("X-Reader-Layer");
      if (response.status === 409) error.prompt = data.prompt;
      const blocker = response.headers.get("X-Reader-Blocker");
      const detail = blockerName(blocker);
      if (detail)
        error.message = "原站仍顯示" + detail + "。請查看相容模式診斷。";
      if (blocker === "promotion") {
        const why = new Map([
          ["content", "視窗另有文字或控制項，請在原站檢查。"],
          ["button", "找不到原站的 Close 關閉按鈕。"],
          ["covered", "原站的 Close 按鈕尚無法點按，請稍後重試。"],
          ["waiting", "已點按 Close，仍在等原站關閉視窗。"],
        ]).get(response.headers.get("X-Reader-Promo"));
        if (why) error.message = "第三步付款推廣視窗 · " + why;
      }
      error.stillDrawing =
        smart &&
        body.action === "page" &&
        response.status === 422 &&
        !blocker &&
        !response.headers.has("X-Reader-Layer") &&
        data.error === "原站尚未完成繪圖，請重試或開啟原站";
      error.expired = response.status === 410;
      throw error;
    }
    return body.action === "page" ? response.blob() : response.json();
  }
  async function respond(id, prompt) {
    try {
      while (prompt) {
        if (allowSession && ["age", "guide"].includes(prompt.kind))
          handle(null);
        const choice = await showNotice(prompt, signal, allowSession);
        if (!choice) {
          if (!signal.aborted) leave();
          throw Error("已離開原站");
        }
        const status = document.createElement("div");
        status.className = "dispatchNote";
        status.setAttribute("role", "status");
        status.textContent = "正在將選擇送回原站…";
        document.body.append(status);
        try {
          const result = await post({
            action: "choice",
            id,
            token: prompt.token,
            label: prompt.label,
            ...(choice.remember ? { remember: true } : {}),
          });
          if (!result.ok) throw Error("原站尚未回應");
          if (
            allowSession &&
            choice.remember &&
            result.chapterKey &&
            !signal.aborted
          )
            handle(result.chapterKey);
          prompt = result.prompt;
        } finally {
          status.remove();
        }
      }
    } catch (e) {
      if (activeId === id) release();
      throw e;
    }
  }
  async function start() {
    const chapterKey = allowSession ? handle() : undefined;
    const { id, prompt, resumed } = await post({
      action: "start",
      url,
      smart,
      chapterKey,
    });
    activeId = id;
    if (chapterKey && !resumed && !signal.aborted) handle(null);
    await respond(id, prompt);
    return { id };
  }
  // A full refresh does not run the app's navigation/reset handler. Release
  // the Chromium page immediately while the tab's separate handle survives.
  function release() {
    if (activeId) post({ action: "close", id: activeId }).catch(() => {});
    activeId = null;
    opening = null;
  }
  window.addEventListener(
    "pagehide",
    (e) => {
      if (!e.persisted) release();
    },
    { signal },
  );
  signal.addEventListener("abort", release, { once: true });
  return async function image(src, index, strict) {
    for (let n = 0; n < 2; n++) {
      const token = (opening ??= start());
      let id;
      try {
        id = (await token).id;
        const pageRequest = { action: "page", id, src, index, strict };
        if (initial && format) pageRequest.format = format();
        // A source image can still be in flight when the first canvas wait
        // ends. Recheck the same tab once, never replay a user's choice.
        let retried = false,
          prompted = false;
        for (;;) {
          try {
            return await post(pageRequest);
          } catch (e) {
            if (signal.aborted) throw e;
            if (e.stillDrawing && !retried) {
              retried = true;
              continue;
            }
            if (!e.prompt || prompted) throw e;
            prompted = true;
            await respond(id, e.prompt);
          }
        }
      } catch (e) {
        if ((!id || e.expired) && token === opening) opening = null;
        if (!e.expired || n) throw e;
      }
    }
  };
}
