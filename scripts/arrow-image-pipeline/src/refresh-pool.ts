/**
 * Build a new approval queue of people who are not already uploaded or on a
 * previous review list. Answers are 5–8 Hebrew letters with no apostrophe,
 * so they can sit in a daily photo slot.
 *
 *   npx tsx src/refresh-pool.ts --dry
 *   npx tsx src/refresh-pool.ts
 *
 * Writes data/candidates_pool.json.
 */
import path from "node:path";
import { discoverCommonsCandidates } from "./commons.js";
import { pipelineRoot } from "./config.js";
import { CommonsCandidate, ImageClueSeed } from "./types.js";
import { mapLimit, readJson, writeJson } from "./utils.js";

type Group = {
  clue: ImageClueSeed;
  candidates: CommonsCandidate[];
  error?: string | null;
};

type Named = { id?: string; subject?: string; answer?: string; answer_hebrew?: string };

/**
 * subject|answer_hebrew|category|country
 * Household names whose Hebrew spelling is 5–8 letters and has no geresh.
 */
const ROWS = `
Omer Adam|עומר אדם|music|Israel
Eden Hason|עדן חסון|music|Israel
Noa Kirel|נועה קירל|music|Israel
Anna Zak|אנה זק|music|Israel
Sarit Hadad|שרית חדד|music|Israel
Aviv Geffen|אביב גפן|music|Israel
Shlomo Artzi|שלמה ארצי|music|Israel
Matti Caspi|מתי כספי|music|Israel
Shalom Hanoch|שלום חנוך|music|Israel
Ivri Lider|עברי לידר|music|Israel
Keren Peles|קרן פלס|music|Israel
Berry Sakharof|ברי סחרוף|music|Israel
Etti Ankri|אתי אנקרי|music|Israel
Dana Berger|דנה ברגר|music|Israel
Arik Sinai|אריק סיני|music|Israel
Arik Lavi|אריק לביא|music|Israel
Yoni Rechter|יוני רכטר|music|Israel
Shem Tov Levi|שם טוב לוי|music|Israel
Peer Tasi|פאר טסי|music|Israel
Kobi Peretz|קובי פרץ|music|Israel
Static|סטטיק|music|Israel
Margol|מרגול|music|Israel
Ofra Haza|עופרה חזה|music|Israel
Izhar Cohen|יזהר כהן|music|Israel
Shashi Keshet|ששי קשת|music|Israel
Zvika Pik|צביקה פיק|music|Israel
Danny Robas|דני רובס|music|Israel
Mazi Cohen|מזי כהן|music|Israel
Gabi Shoshan|גבי שושן|music|Israel
Meni Peer|מני פאר|television|Israel
Hanna Laszlo|חנה לסלאו|actors|Israel
Tiki Dayan|תיקי דיין|actors|Israel
Sandra Sade|סנדרה שדה|actors|Israel
Yossi Banai|יוסי בנאי|actors|Israel
Uri Zohar|אורי זוהר|actors|Israel
Yigal Bashan|יגאל בשן|music|Israel
Ze'ev Revach|זאב רווח|actors|Israel
Assi Dayan|אסי דיין|actors|Israel
Tzipi Shavit|ציפי שביט|actors|Israel
Dov Navon|דב נבון|actors|Israel
Keren Mor|קרן מור|actors|Israel
Assi Cohen|אסי כהן|comedy|Israel
Adir Miller|אדיר מילר|comedy|Israel
Yehuda Levi|יהודה לוי|actors|Israel
Aviv Alush|אביב אלוש|actors|Israel
Tzahi Halevi|צחי הלוי|actors|Israel
Naama Caspi|נעמה כספי|actors|Israel
Shani Cohen|שני כהן|actors|Israel
Tom Avni|תום אבני|actors|Israel
Oz Zehavi|עוז זהבי|actors|Israel
Magi Azarzar|מגי אזרזר|actors|Israel
Tzahi Grad|צחי גראד|actors|Israel
Alma Zak|עלמה זק|actors|Israel
Daniel Gal|דניאל גל|actors|Israel
Oshri Cohen|אושרי כהן|actors|Israel
Bar Refaeli|בר רפאלי|television|Israel
Danny Bassan|דני בסן|music|Israel
Erez Tal|ארז טל|television|Israel
Guy Pines|גיא פינס|television|Israel
Kobi Meidan|קובי מידן|television|Israel
Amit Segal|עמית סגל|television|Israel
Ben Caspit|בן כספית|television|Israel
Dana Weiss|דנה וייס|television|Israel
Ehud Yaari|אהוד יערי|television|Israel
Rafi Reshef|רפי רשף|television|Israel
Dudu Topaz|דודו טופז|television|Israel
Dan Shilon|דן שילון|television|Israel
Geula Even|גאולה אבן|television|Israel
Tam Aharon|תם אהרון|television|Israel
Sharon Gal|שרון גל|television|Israel
Yinon Magal|ינון מגל|television|Israel
Guy Lerer|גיא לרר|television|Israel
Hanoch Daum|חנוך דאום|television|Israel
Reshef Levi|רשף לוי|comedy|Israel
Asaf Harel|אסף הראל|comedy|Israel
Haim Yavin|חיים יבין|television|Israel
Yaacov Agam|יעקב אגם|art|Israel
Meir Shalev|מאיר שלו|literature|Israel
Etgar Keret|אתגר קרת|literature|Israel
Sami Michael|סמי מיכאל|literature|Israel
Yair Lapid|יאיר לפיד|politics|Israel
Benny Gantz|בני גנץ|politics|Israel
Ayelet Shaked|איילת שקד|politics|Israel
Naftali Bennett|נפתלי בנט|politics|Israel
Tzipi Livni|ציפי לבני|politics|Israel
Ehud Barak|אהוד ברק|politics|Israel
Moshe Dayan|משה דיין|politics|Israel
Shimon Peres|שמעון פרס|politics|Israel
Menachem Begin|מנחם בגין|politics|Israel
Yitzhak Shamir|יצחק שמיר|politics|Israel
Miri Regev|מירי רגב|politics|Israel
Gideon Saar|גדעון סער|politics|Israel
Yariv Levin|יריב לוין|politics|Israel
Zeev Elkin|זאב אלקין|politics|Israel
David Amsalem|דוד אמסלם|politics|Israel
Yoaz Hendel|יועז הנדל|politics|Israel
Matan Kahana|מתן כהנא|politics|Israel
Moshe Yaalon|משה יעלון|politics|Israel
Shaul Mofaz|שאול מופז|politics|Israel
Dan Halutz|דן חלוץ|politics|Israel
Herzi Halevi|הרצי הלוי|politics|Israel
Yoav Gallant|יואב גלנט|politics|Israel
Deni Avdija|דני אבדיה|basketball|Israel
Omri Casspi|עמרי כספי|basketball|Israel
Tamir Blatt|תמיר בלאט|basketball|Israel
Nadav Henefeld|נדב הנפלד|basketball|Israel
Beram Kayal|בירם כיאל|football|Israel
Abbas Suan|עבאס סואן|football|Israel
Gal Alberman|גל אלברמן|football|Israel
Barak Bachar|ברק בכר|football|Israel
Eli Dasa|אלי דסה|football|Israel
Eitan Tibi|איתן טיבי|football|Israel
Sharan Yeini|שרן ייני|football|Israel
Ronen Harazi|רונן חרזי|football|Israel
Tal Ben Haim|טל בן חיים|football|Israel
Ben Sahar|בן שהר|football|Israel
Yael Arad|יעל ארד|olympics|Israel
Rihanna|ריהאנה|music|Barbados
Beyonce|ביונסה|music|USA
Madonna|מדונה|music|USA
Elvis Presley|אלביס|music|USA
Prince|פרינס|music|USA
Sting|סטינג|music|UK
Eminem|אמינם|music|USA
Drake|דרייק|music|Canada
Ed Sheeran|אד שירן|music|UK
Kanye West|קניה ווסט|music|USA
Snoop Dogg|סנופ דוג|music|USA
Dua Lipa|דואה ליפה|music|UK
Katy Perry|קייטי פרי|music|USA
Mariah Carey|מריה קארי|music|USA
Celine Dion|סלין דיון|music|Canada
Shakira|שאקירה|music|Colombia
Ronaldo|רונאלדו|football|Portugal
Neymar|ניימאר|football|Brazil
Karim Benzema|בנזמה|football|France
Kylian Mbappe|אמבפה|football|France
Erling Haaland|האלנד|football|Norway
Luka Modric|מודריץ|football|Croatia
Zlatan Ibrahimovic|זלאטן|football|Sweden
Zinedine Zidane|זידאן|football|France
Jose Mourinho|מוריניו|football|Portugal
Carlo Ancelotti|אנצלוטי|football|Italy
Alex Ferguson|פרגוסון|football|UK
LeBron James|לברון|basketball|USA
Kevin Durant|דוראנט|basketball|USA
Larry Bird|לארי בירד|basketball|USA
Stephen Curry|סטף קרי|basketball|USA
`.trim();

const dataDir = path.join(pipelineRoot, "data");
const outPath = path.join(dataDir, "candidates_pool.json");
const DRY = process.argv.includes("--dry");

function hebrewLetters(value: string): string {
  return value.replace(/[^\u05D0-\u05EA]/g, "");
}

function normSubject(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function subjectWords(value: string): string[] {
  return normSubject(value).split(" ").filter((word) => word.length >= 4);
}

function clue(partial: Pick<ImageClueSeed, "id" | "subject" | "answer_hebrew" | "category" | "country">): ImageClueSeed {
  const israeli = partial.country === "Israel";
  return {
    type: "person",
    recognition: 5,
    difficulty: 1,
    israeli_relevance: israeli ? 5 : 2,
    global_relevance: israeli ? 3 : 5,
    aliases_hebrew: "",
    image_source: "",
    source_url: "",
    author: "",
    license: "",
    s3_key: "",
    active: true,
    notes: "pool refresh — verify Hebrew spelling and face match",
    ...partial,
  };
}

function parseRows(): Array<Pick<ImageClueSeed, "subject" | "answer_hebrew" | "category" | "country">> {
  return ROWS.split("\n").map((line) => {
    const [subject, answer_hebrew, category, country] = line.split("|");
    return {
      subject: subject.trim(),
      answer_hebrew: answer_hebrew.trim(),
      category: category.trim(),
      country: country.trim(),
    };
  });
}

const [v1, v2, generated, processed, candidatesV1, candidatesV2, candidatesIsraeli] = await Promise.all([
  readJson<Named[]>(path.join(dataDir, "arrow_image_clues_500_v1.json")),
  readJson<Named[]>(path.join(dataDir, "arrow_image_clues_1000_v2.json")),
  readJson<Named[]>(path.resolve(pipelineRoot, "../../src/scripts/generators/imageClues.generated.json")),
  readJson<Named[]>(path.join(dataDir, "processed-catalog.json")),
  readJson<Group[]>(path.join(dataDir, "candidates.json")).catch(() => [] as Group[]),
  readJson<Group[]>(path.join(dataDir, "candidates_v2.json")).catch(() => [] as Group[]),
  readJson<Group[]>(path.join(dataDir, "candidates_israeli.json")).catch(() => [] as Group[]),
]);

const knownAnswers = new Set<string>();
const knownSubjects = new Set<string>();

function remember(subject: string | undefined, answer: string | undefined) {
  const letters = hebrewLetters(answer ?? "");
  if (letters) knownAnswers.add(letters);
  const key = normSubject(subject ?? "");
  if (key) knownSubjects.add(key);
}

for (const entry of [...v1, ...v2, ...generated, ...processed]) {
  remember(entry.subject, entry.answer_hebrew ?? entry.answer);
}
for (const group of [...candidatesV1, ...candidatesV2, ...candidatesIsraeli]) {
  remember(group.clue?.subject, group.clue?.answer_hebrew);
}

function alreadySeen(subject: string, answer: string): string | null {
  const letters = hebrewLetters(answer);
  if (letters.length < 5 || letters.length > 8) return `length ${letters.length}`;
  if (letters !== answer.replace(/\s+/g, "")) return "punctuation";
  if (knownAnswers.has(letters)) return "answer already used";
  const key = normSubject(subject);
  if (knownSubjects.has(key)) return "same person";
  const words = subjectWords(subject);
  // One shared token is not enough: Arik Sinai is not Arik Ze'evi.
  if (words.length >= 2) {
    for (const existing of knownSubjects) {
      const existingWords = new Set(existing.split(" ").filter((word) => word.length >= 4));
      if (words.every((word) => existingWords.has(word))) return `same person as ${existing}`;
    }
  }
  return null;
}

const maxId = [...v1, ...v2].reduce((max, entry) => {
  const n = Number(String(entry.id ?? "").replace(/\D/g, ""));
  return Number.isFinite(n) ? Math.max(max, n) : max;
}, 1600);

const seeds: ImageClueSeed[] = [];
let dropped = 0;
for (const row of parseRows()) {
  const reason = alreadySeen(row.subject, row.answer_hebrew);
  if (reason) {
    dropped += 1;
    console.log(`skip ${row.answer_hebrew} (${row.subject}): ${reason}`);
    continue;
  }
  const entry = clue({
    id: `img_${String(maxId + 1 + seeds.length).padStart(4, "0")}`,
    ...row,
  });
  knownAnswers.add(hebrewLetters(row.answer_hebrew));
  knownSubjects.add(normSubject(row.subject));
  seeds.push(entry);
}

console.log(`\n${seeds.length} new people, ${dropped} skipped`);
if (DRY || seeds.length === 0) {
  for (const entry of seeds) {
    console.log(`  ${hebrewLetters(entry.answer_hebrew).length} ${entry.answer_hebrew} — ${entry.subject}`);
  }
  process.exit(seeds.length === 0 ? 1 : 0);
}

console.log("Discovering Commons photos...");
const results = await mapLimit(seeds, 2, async (entry, index) => {
  try {
    const candidates = await discoverCommonsCandidates(entry, 6);
    const allowed = candidates.filter((candidate) => candidate.allowed).length;
    console.log(`[${index + 1}/${seeds.length}] ${entry.answer_hebrew}: ${allowed} reusable`);
    return { clue: entry, candidates, error: null };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[${index + 1}/${seeds.length}] ${entry.answer_hebrew}: ${message}`);
    return { clue: entry, candidates: [], error: message };
  }
});

await writeJson(outPath, results);
const ready = results.filter((group) => group.candidates.some((candidate) => candidate.allowed));
const short = ready.filter((group) => {
  const n = hebrewLetters(group.clue.answer_hebrew).length;
  return n >= 5 && n <= 8;
});
console.log(`Wrote ${outPath}`);
console.log(`${ready.length} people with a reusable photo, ${short.length} of them 5–8 letters`);
