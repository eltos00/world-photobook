export const nameLanguages = {
  ja: '日語', en: '英語', zh: '華語', ko: '韓語', ru: '俄語', uk: '烏克蘭語', pl: '波蘭語',
  fr: '法語', de: '德語', it: '義大利語', sea: '越南語', th: '泰語', id: '印尼語', es: '西語及拉丁美洲', other: '葡萄牙語',
}
export type NameLanguage = keyof typeof nameLanguages
type NameRule = [surnames: string, first: string, second: string, order: string]
const rules: Record<NameLanguage, NameRule> = {
  ja: ['佐藤 鈴木 高橋 田中 伊藤 渡辺 山本 中村 小林 加藤 吉田 山田 佐々木 山口 松本 井上 木村 林 清水 山崎 森 池田 橋本 阿部 石川 山下 中島 石井 小川 前田 岡田 長谷川 藤田 後藤 近藤 村上 遠藤 青木 坂本 斎藤 福田 太田 三浦 岡本 松田 中川 原田 小野 竹内 西村',
    'あや まい ゆい さや あい えり さえ みほ ちな かな なな まな ゆう はな りな あお さら せな ふみ みな りお まゆ みお ゆめ あき こと かほ みか なみ すず ちほ れい そら せい ひな まき ゆか りさ れな めい',
    'こ み な か ね の は り ゆ ほ え お き さ よ わ る せ つ ら', 'S AB'],
  en: ['Bennett Brooks Campbell Carter Clark Collins Cooper Davis Edwards Ellis Evans Fisher Foster Gray Green Hall Hayes Hill Hughes James Kelly King Lane Lewis Martin Miller Moore Morris Parker Price Reed Ross Scott Shaw Smith Taylor Turner Walker Ward White Wilson Young Baker Bell Cook Cox Ford Grant Howard Wood',
    'Abigail Ada Alice Amelia Anna Audrey Ava Beatrice Bella Clara Daisy Diana Edith Eleanor Ella Emma Eva Evelyn Florence Grace Hannah Hazel Iris Isla Jane Julia Laura Lena Lily Lucy Maya Mia Nina Nora Olivia Rose Ruby Sarah Stella Violet',
    'Anne April Beth Brooke Claire Dawn Eve Faith Faye Fern Gail Hope Jade Jean Joy June Kate Laurel Leigh Louise Lynn Mae Marie May Paige Pearl Quinn Rae Rain Reese Ruth Sage Skye Snow Tess Vida Wren Blair Lane Gwen', 'A B S'],
  zh: ['王 李 張 劉 陳 楊 黃 趙 吳 周 徐 孫 馬 朱 胡 郭 何 高 林 羅 鄭 梁 謝 宋 唐 許 韓 鄧 曹 彭 曾 蕭 蔡 潘 田 董 袁 余 叶 程',
    '予 若 雅 曉 映 思 怡 芷 欣 宜 佳 玥 清 沛 詩 瑾 依 慧 景 晨 子 芝 雨 語 安 知 嘉 雪 筱 芊 可 敏 文 如 筑 寧 憶 靜 艾 琪',
    '心 妍 琳 婷 芳 妤 雯 欣 寧 彤 瑤 璇 玟 婕 玥 如 芮 苓 亭 璐 晴 潔 真 媛 慈 蓉 宜 安 羽 馨 蓁 華 琦 霖 言 青 琪 玲 菁 婉', 'SAB'],
  ko: ['김 이 박 최 정 강 조 윤 장 임 한 오 서 신 권 황 안 송 류 전 홍 유 고 문 양',
    '서 지 수 민 예 채 유 하 소 다 가 은 아 보 현 혜 연 세 나 윤 재 희 해 성 시 주 명 인 선 여',
    '연 아 윤 진 은 원 영 우 경 민 빈 정 혜 리 나 희 현 라 린 하 주 미 율 지 솔 온 예 임 서 설', 'SAB'],
  ru: ['Иванова Смирнова Кузнецова Попова Васильева Петрова Соколова Михайлова Новикова Фёдорова Морозова Волкова Алексеева Лебедева Семёнова Егорова Павлова Козлова Степанова Николаева Орлова Андреева Макарова Никитина Захарова',
    'Алина Анна Варвара Вера Вероника Виктория Дарья Диана Екатерина Елена Елизавета Ирина Кира Ксения Лариса Лидия Любовь Маргарита Марина Мария Надежда Наталья Оксана Ольга Полина Светлана София Тамара Татьяна Юлия',
    'Алексеевна Александровна Анатольевна Андреевна Антоновна Аркадьевна Артёмовна Борисовна Вадимовна Валентиновна Валерьевна Васильевна Викторовна Владимировна Георгиевна Григорьевна Дмитриевна Евгеньевна Игоревна Ивановна Константиновна Максимовна Михайловна Николаевна Олеговна Павловна Романовна Сергеевна Фёдоровна Юрьевна', 'A B S'],
  uk: ['Коваль Шевченко Бондар Ткаченко Ковальчук Коваленко Кравченко Олійник Мельник Поліщук',
    'Анна Ірина Олена Соломія Катерина Марія Оксана Юлія Діана Наталія',
    'Андріївна Іванівна Петрівна Олексіївна Дмитрівна Юріївна Романівна Миколаївна Богданівна Тарасівна', 'A B S'],
  pl: ['Nowak Kowalska Wiśniewska Wójcik Kowalczyk Kamińska Lewandowska Zielińska Szymańska Woźniak',
    'Anna Maria Ewa Zofia Julia Alicja Natalia Amelia Marta Karolina',
    'Agnieszka Aleksandra Barbara Elżbieta Grażyna Halina Jadwiga Katarzyna Magdalena Teresa', 'A B S'],
  fr: ['Martin Bernard Dubois Thomas Robert Richard Petit Durand Leroy Moreau Simon Laurent Lefebvre Michel David Bertrand Roux Vincent Fournier Morel Girard André Lefèvre Mercier Dupont',
    'Adèle Agathe Alice Amélie Anaïs Angèle Anne Aurore Camille Caroline Céline Chloé Clara Éléonore Élise Émilie Emma Esther Eva Gabrielle Héloïse Inès Jeanne Juliette Laure Léa Louise Lucie Manon Margot',
    'Agnès Alexandra Alice Aline Anne Ariane Bérénice Brigitte Caroline Cécile Claire Colette Diane Élodie Émilie Estelle Irène Jeanne Joséphine Laure Louise Madeleine Marguerite Marie Mathilde Nadine Pauline Rose Sophie Victoire', 'A B S'],
  de: ['Müller Schmidt Schneider Fischer Weber Meyer Wagner Becker Schulz Hoffmann Schäfer Koch Bauer Richter Klein Wolf Schröder Neumann Schwarz Zimmermann Braun Krüger Hofmann Hartmann Lange',
    'Ada Alina Alma Amalia Annika Anja Antonia Barbara Beate Clara Charlotte Elisabeth Ella Emilia Emma Eva Frieda Greta Hanna Helena Ida Johanna Julia Klara Lena Lieselotte Luise Marie Marta Nora',
    'Agnes Anne Anneliese Aurelia Berta Christa Dorothea Edith Elke Elisabeth Erika Eva Franziska Gesine Gisela Hedwig Helene Ines Ingrid Irma Johanna Judith Karin Luise Margarete Marianne Mathilde Paula Renate Sabine', 'A B S'],
  it: ['Rossi Russo Ferrari Esposito Bianchi Romano Colombo Ricci Marino Greco Bruno Gallo Conti DeLuca Costa Giordano Mancini Rizzo Lombardi Moretti Barbieri Fontana Santoro Mariani Rinaldi',
    'Ada Agata Alessandra Alice Ambra Anna Arianna Beatrice Bianca Carla Chiara Cinzia Clara Daria Diana Elena Elisa Emma Eva Federica Francesca Gaia Giada Giorgia Giulia Irene Laura Lidia Lucia Marta',
    'Adriana Angela Angelica Aurora Benedetta Carlotta Caterina Cecilia Cristina Daniela Donatella Elettra Eleonora Emilia Flora Gemma Giovanna Grazia Isabella Livia Maddalena Margherita Maria Matilde Nicoletta Paola Pia Rosa Teresa Viola', 'A B S'],
  sea: ['Nguyễn Trần Lê Phạm Hoàng Huỳnh Phan Vũ Võ Đặng Bùi Đỗ Hồ Ngô Dương Lý Đinh Đoàn Lâm Mai Tô Trương Trịnh Cao Chu',
    'An Ánh Ân Bảo Cẩm Diệu Đan Gia Hà Hạnh Hoài Hồng Khánh Kim Kiều Lam Linh Mai Minh Mỹ Ngọc Nhã Như Phương Quỳnh Thanh Thảo Thùy Trang Tú',
    'Anh Chi Châu Dung Duyên Giang Hạ Hà Hiền Hoa Hương Lan Liên Linh Ly Mai My Nhi Nhu Ngân Nguyệt Oanh Tâm Thư Thy Tiên Trâm Trinh Vân Vy', 'S A B'],
  th: ['วิไลกุล สุขเกษม ศรีสวัสดิ์ ศิริกุล ตั้งใจ ชัยมงคล รัตนกุล แสงทอง ทองดี แก้วใส',
    'กานต์ พิมพ์ พร สิริ วรรณ อรุณ นภา นันทา กัลยา มณี',
    'ทิพย์ รัตน์ ชนก ภา ลักษณ์ นารี วดี นุช มาศ พรรณ', 'AB S'],
  id: ['Sari Putri Lestari Pratiwi Rahayu Dewi Wulandari Permata Kirana Anggraini',
    'Ayu Maya Rina Rani Nisa Sinta Melati Indah Ratna Puspa',
    'Amelia Citra Diah Fitri Kartika Nabila Nadia Sherina Tiara Yasmin', 'A B S'],
  es: ['García Rodríguez González Fernández López Martínez Sánchez Pérez Gómez Martín Jiménez Ruiz Hernández Díaz Moreno Muñoz Álvarez Romero Alonso Gutiérrez Navarro Torres Domínguez Ramos Gil',
    'Adela Alicia Ana Belén Camila Carmen Clara Daniela Diana Elena Elisa Eva Inés Irene Isabel Julia Laura Lucía Luisa Luna María Marta Natalia Núria Paula Raquel Rosa Sara Silvia Valeria',
    'Alba Alejandra Antonia Beatriz Blanca Candela Celia Cristina Esperanza Esther Fátima Gabriela Gloria Gracia Helena Isabel Jana Juana Leonor Lola Luz Marina Mercedes Miriam Noelia Paloma Paz Pilar Rocío Victoria', 'A B S'],
  other: ['Silva Santos Oliveira Sousa Rodrigues Ferreira Alves Pereira Lima Gomes Costa Ribeiro Martins Carvalho Almeida Lopes Soares Vieira Fernandes Rocha',
    'Alice Ana Beatriz Bruna Camila Carolina Catarina Clara Daniela Diana Eduarda Elisa Ester Fernanda Gabriela Helena Inês Isabela Joana Júlia Lara Laura Leonor Letícia Lívia Luana Luísa Manuela Maria Marta',
    'Adriana Amélia Aurora Bárbara Cecília Cristina Dulce Emília Estela Filipa Flora Francisca Graça Irene Iris Isabel Joana Lídia Luz Madalena Marisa Matilde Natália Patrícia Raquel Rita Rosa Sara Teresa Vera', 'A B S'],
}
const pools = Object.fromEntries(Object.entries(rules).map(([key, [surname, first, second, order]]) =>
  [key, { s: surname.split(' '), a: first.split(' '), b: second.split(' '), order }])) as
  Record<NameLanguage, { s: string[]; a: string[]; b: string[]; order: string }>

export const nameCapacity = (language: NameLanguage) => {
  const { s, a, b } = pools[language]
  return s.length * a.length * b.length
}
export function fictionalName(language: NameLanguage, index: number) {
  const pool = pools[language]
  const n = (index >>> 0) % nameCapacity(language)
  const surname = pool.s[n % pool.s.length]
  const first = pool.a[Math.floor(n / pool.s.length) % pool.a.length]
  const second = pool.b[Math.floor(n / (pool.s.length * pool.a.length))]
  return pool.order.replace(/[SAB]/g, key => ({ S: surname, A: first, B: second })[key]!)
}
const supported: Record<string, NameLanguage> = {
  ja: 'ja', jp: 'ja', zh: 'zh', tw: 'zh', cn: 'zh', hk: 'zh', ko: 'ko', kr: 'ko', ru: 'ru', uk: 'uk', ua: 'uk', pl: 'pl', th: 'th', id: 'id',
  fr: 'fr', de: 'de', it: 'it', vi: 'sea', vn: 'sea', es: 'es', mx: 'es', ar: 'es', pt: 'other', br: 'other', en: 'en',
}
export function sourceLanguage(locale: string, url: string, text: string): NameLanguage | '' {
  const lang = supported[locale.trim().toLowerCase().split(/[-_]/)[0]]
  if (lang) return lang
  if (/[ぁ-んァ-ヿ]/u.test(text)) return 'ja'
  if (/[가-힣]/u.test(text)) return 'ko'
  if (/[ก-๙]/u.test(text)) return 'th'
  if (/[ІіЇїЄєҐґ]/u.test(text)) return 'uk'
  if (/[А-Яа-яЁё]/u.test(text)) return 'ru'
  try {
    const region = new URL(url).hostname.toLowerCase().split('.').pop() || ''
    if (supported[region]) return supported[region]
  } catch { /* 沒有來源網域 */ }
  if (/[一-龯]/u.test(text)) return 'zh'
  if (/\b(?:photobook|portrait|fashion|photography)\b/i.test(text)) return 'en'
  return ''
}
