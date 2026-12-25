export function portableSource(markup) {
  let frame,
    active = null;
  window.addEventListener("message", (e) => {
    if (
      !frame ||
      e.source !== frame.contentWindow ||
      e.origin !== "null" ||
      !active ||
      e.data?.kind !== "private-card-batch"
    )
      return;
    const pending = active;
    const d = e.data;
    if (!Array.isArray(d.cards) || d.cards.length > 6) return;
    clearTimeout(pending.timer);
    active = null;
    pending.resolve({ cards: d.cards, end: d.end === true });
  });
  return {
    next() {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          active = null;
          reject(
            Error("社群牆未回應，請確認網路與瀏覽器是否允許載入 Foursixty。"),
          );
        }, 32000);
        active = { resolve, reject, timer };
        if (!frame) {
          frame = document.createElement("iframe");
          frame.title = "公開泳裝圖卡來源";
          frame.tabIndex = -1;
          frame.setAttribute("aria-hidden", "true");
          frame.width = 600;
          frame.height = 700;
          frame.setAttribute("sandbox", "allow-scripts");
          frame.referrerPolicy = "no-referrer";
          frame.srcdoc = markup;
          document.body.append(frame);
        } else frame.contentWindow.postMessage("next-cards", "*");
      });
    },
    close() {
      if (active) {
        clearTimeout(active.timer);
        active.reject(Error("已關閉"));
        active = null;
      }
      frame?.remove();
      frame = null;
    },
  };
}

export const markup="<!doctype html><meta charset=utf-8><meta name=\"referrer\" content=\"no-referrer\"><base href=\"https://tjswim.com/\"><style>.fs-timeline-entry{min-height:160px}</style><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none';script-src 'sha256-y24E5vv9mJENWBQsH1tTBGjD9uFOC7ZQbqVSXC7MLiM=' https://foursixty.com/media/scripts/fs.embed.v2.5.js 'unsafe-eval';style-src 'unsafe-inline' https://foursixty.com;connect-src https://foursixty.com https://*.cdninstagram.com;img-src data: https://*.cdninstagram.com https://foursixty.com;font-src https://foursixty.com;form-action 'none'\"><body><script>\nlet offset=0,working=false;\nconst collect=async function collectCards({\n  offset = 0,\n  limit = 6,\n  portable = false,\n} = {}) {\n  const pause = (ms) => new Promise((done) => setTimeout(done, ms));\n  const cells = () => [...document.querySelectorAll(\".fs-timeline-entry\")];\n  let all = cells();\n  if (offset >= all.length && all.length) {\n    const last = all.at(-1);\n    last.scrollIntoView({ block: \"end\" });\n    await pause(250);\n    const more = document.querySelector('.fs-next-page[role=\"button\"]');\n    if (\n      cells().length === all.length &&\n      more &&\n      more.getAttribute(\"aria-disabled\") !== \"true\" &&\n      !more.hidden &&\n      getComputedStyle(more).visibility === \"visible\" &&\n      getComputedStyle(more).display !== \"none\"\n    ) {\n      more.scrollIntoView({ block: \"center\" });\n      more.click();\n      for (let i = 0; i < 48 && cells().length === all.length; i++)\n        await pause(200);\n    }\n    all = cells();\n    if (offset >= all.length) return { cards: [], offset, end: true };\n  }\n  const cards = [];\n  let visited = 0;\n  while (offset < all.length && cards.length < limit && visited < 16) {\n    const el = all[offset++];\n    const label = el.getAttribute(\"aria-label\") || \"\";\n    const author = label\n      .match(/instagram post by ([\\w.]+) on /i)?.[1]\n      ?.toLowerCase();\n    if (!author || author === \"tjswim\") continue;\n    const products = [...el.querySelectorAll(\".fs-hover-product-name\")]\n      .map((x) => x.textContent)\n      .join(\" \");\n    const description = el.querySelector(\".fs-entry-title\")?.textContent || \"\";\n    if (\n      /\\b(?:kids?|baby|babies|toddler|teen|junior|child|children|schoolgirl|little girl|underage|minor|boy|daughter)\\b/i.test(\n        description + \" \" + products,\n      )\n    )\n      continue;\n    if (\n      !/\\b(?:bikinis?|two[ -]?piece|swim|swimsuit|swimwear|bathers|bottoms?|tops?|triangles?|bandeau|tankini)\\b/i.test(\n        products + \" \" + description,\n      )\n    )\n      continue;\n    visited++;\n    el.scrollIntoView({ block: \"center\" });\n    const id = el.id?.match(/-(\\d{5,})$/)?.[1];\n    let post = \"\",\n      src = \"\";\n    {\n      el.click();\n      for (let j = 0; j < (portable ? 6 : 20); j++) {\n        const modal = document\n          .querySelector(\"[role=dialog] .fs-detail-image\")\n          ?.closest(\"[role=dialog]\");\n        if (modal) {\n          const link = modal.querySelector(\n            'a[href*=\"instagram.com/p/\"],a[href*=\"instagram.com/reel/\"]',\n          );\n          const img = modal.querySelector(\".fs-detail-image\");\n          if (\n            link &&\n            img?.src &&\n            /^https:\\/\\/([a-z0-9-]+\\.)*cdninstagram\\.com\\//i.test(img.src)\n          ) {\n            post = link.href;\n            src = img.src;\n            break;\n          }\n        }\n        await pause(55);\n      }\n      document\n        .querySelector('[role=dialog] [aria-label=\"close dialog\" i]')\n        ?.click();\n      for (\n        let j = 0;\n        j < 12 && document.querySelector(\"[role=dialog] .fs-detail-image\");\n        j++\n      )\n        await pause(40);\n    }\n    if (portable && !src) {\n      for (let j = 0; j < 18 && !el.style.backgroundImage; j++) await pause(80);\n      src =\n        el.style.backgroundImage.match(\n          /url\\([\"']?(https:[^\"')]+)[\"']?\\)/,\n        )?.[1] || \"\";\n    }\n    if (!src || (!portable && !post) || !id) continue;\n    cards.push({\n      id,\n      src,\n      post,\n      day: el.querySelector(\".fs-entry-date\")?.textContent?.trim() || \"\",\n    });\n  }\n  return { cards, offset, end: !all.length };\n};\nasync function next(){\n if(working)return;\n working=true;\n try{\n const batch=await collect({offset,limit:5,portable:true});\n offset=batch.offset;\n parent.postMessage({kind:\"private-card-batch\",...batch},\"*\");\n }finally{working=false}\n}\naddEventListener(\"message\",e=>{if(e.source===parent && e.data===\"next-cards\")next()});\nconst start=setInterval(()=>{\n if(document.querySelector(\".fs-timeline-entry\")){\n  clearInterval(start);\n  setTimeout(next,250);\n }\n},150);\n</script><script src=\"https://foursixty.com/media/scripts/fs.embed.v2.5.js\" data-feed-id=\"tj-swim_1\" data-theme=\"lookbook_v2_5\" data-page-size=\"40\" data-shopify-add-to-cart=\"false\"></script>\n";