// 與 wp-agent 相同的內容過濾（裸露／外流、未成年線索、動漫、轉載站、圖庫、社群、付費平台）
export const NSFW = /\b(nude|nudes|nudity|naked|topless|porn\w*|nsfw|xxx|hentai|onlyfans|fansly|leak(ed|s)?|voyeur\w*|upskirt|hidden ?cam\w*|spycam|creepshot|torrent|uncensored)\b|ヌード|全裸|盗撮|流出|無修正|누드|몰카|유출|偷拍|走光|裸體|裸照|色情|露點|外流|無碼/i;
export const MINOR = /\b(teens?|teenage\w*|preteens?|kids?|child\w*|schoolgirls?|school ?girls?|high ?school|junior idol|under ?1\d|minors?|juniors?|youth|u-?1\d)\b|女子高生|中学生|高校生|小学生|ジュニアアイドル|여고생|중학생|고등학생|미성년|中學生|高中生|國中生|未成年|國中|高中|國小|學生妹|少女/i;
export const ART = /\b(anime|manga|cosplay\w*|doujin\w*|hentai|vtubers?|figurines?|nendoroid|cartoons?|comics?|illustrations?|fan ?art|chibi|otaku|animation|animated)\b|コスプレ|アニメ|漫画|マンガ|同人|イラスト|フィギュア|二次元|코스프레|애니|만화|동인|일러스트|動漫|動畫|漫畫|角色扮演|插畫|手辦|cos服/i;
const SOCIAL = /(^|\.)(instagram\.com|facebook\.com|fb\.com|threads\.net|x\.com|twitter\.com|pinterest\.[a-z.]+|tiktok\.com|youtube\.com|youtu\.be|reddit\.com|weibo\.com|xiaohongshu\.com)$/i;
const PAID_DOMAIN = /(^|\.)(onlyfans\.com|fansly\.com|patreon\.com|fantia\.jp|dmm\.co\.jp|dmm\.com|fanza\.|amazon\.[a-z.]+|rakuten\.co\.jp|cmoa\.jp|ebookjapan\.yahoo\.co\.jp|bookwalker\.jp|booth\.pm|kindle)/i;
// 未經授權的轉載整理站（まとめ／画像まとめ等）不是原始來源，預設排除；圖庫網站保留但排序較後
export const REPOST = /まとめ|matome|画像集め|無料で見れる|エロ|画像掲示板|転載|おっぱい|壁紙|wallpaper|av女優|グラドル画像|미녀 사진 모음|움짤|寫真合集|美女圖集|福利|宅男|正妹圖|beauty ?pics? ?collection/i;
const REPOST_HOST = /(gravia\.site|idle-girl\.com|mizugazo\.com|gravureidol-imagecollection\.com|idol-galarry\.com|blogmura\.com|everia\.club|kingcosplay|buondua|xasiat|hotgirl\.asia|nudecosplay|bestgirlsexy|sexy-?girls?|cutecuteg|asiantolick)/i;
const STOCK = /(^|\.)(gettyimages\.[a-z.]+|istockphoto\.com|shutterstock\.com|adobe\.com|stock\.adobe\.com|pixta\.jp|photo-ac\.com|freepik\.com|pixabay\.com|pexels\.com|unsplash\.com|123rf\.com|dreamstime\.com|depositphotos\.com|alamy\.com|vcg\.com|699pic\.com|pixnio\.com|amanaimages\.com|aflo\.com)$/i;
export const sourceType = (host: string, text: string) => REPOST_HOST.test(host) || REPOST.test(text) ? "repost" : STOCK.test(host) ? "stock" : SOCIAL.test(host) ? "social" : PAID_DOMAIN.test(host) ? "paid" : "web";
export const bad = (s: string) => NSFW.test(s) ? "nsfw" : MINOR.test(s) ? "minor" : ART.test(s) ? "art" : "";
export const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, "").toLowerCase(); } catch { return ""; } };
