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
 * People who are in the public eye now. Hebrew answers are 5–8 letters
 * and have no geresh, so they can sit in a daily photo slot.
 */
const ROWS = `
Odia|אודיה|music|Israel
Narkis|נרקיס|music|Israel
Osher Cohen|אושר כהן|music|Israel
Ella Lee Lahav|אלה לי להב|music|Israel
Adi Bity|עדי ביטי|music|Israel
Yuval Dayan|יובל דיין|music|Israel
Nathan Goshen|נתן גושן|music|Israel
Aharon Razel|אהרן רזאל|music|Israel
Akiva Turgeman|עקיבא|music|Israel
Ishay Levi|ישי לוי|music|Israel
Maor Cohen|מאור כהן|music|Israel
Arkadi Duchin|דוכין|music|Israel
Alon Oleartchik|אולארציק|music|Israel
Danny Sanderson|סנדרסון|music|Israel
Maayan Adam|מעיין אדם|television|Israel
Tzvika Hadar|צביקה הדר|television|Israel
Shahar Hasson|שחר חסון|comedy|Israel
Yuval Semo|יובל סמו|comedy|Israel
Guy Zohar|גיא זהר|television|Israel
Ohad Hamo|אוהד חמו|television|Israel
Nadav Eyal|נדב איל|television|Israel
Moav Vardi|מואב ורדי|television|Israel
Yair Sherki|יאיר שרקי|television|Israel
Bar Shem Ur|בר שם אור|television|Israel
Maya Dagan|מאיה דגן|actors|Israel
Dudu Erez|דודו ארז|comedy|Israel
Aki Avni|אקי אבני|actors|Israel
Lucy Ayoub|לוסי איוב|television|Israel
Dana Frider|דנה פרידר|television|Israel
Keren Neubach|קרן נויבך|television|Israel
Amos Harel|עמוס הראל|television|Israel
Nahum Barnea|נחום ברנע|television|Israel
Udi Segal|אודי סגל|television|Israel
Aryeh Golan|אריה גולן|television|Israel
Dani Kushmaro|קושמרו|television|Israel
Haim Levinson|לוינסון|television|Israel
Raviv Drucker|דרוקר|television|Israel
Guy Peleg|גיא פלג|television|Israel
Ayala Hasson|אילה חסון|television|Israel
Akiva Novick|נוביק|television|Israel
Lior Schleien|שליין|comedy|Israel
Shalom Assayag|אסייג|comedy|Israel
Israel Katorza|קטורזה|comedy|Israel
Agam Buhbut|בוחבוט|actors|Israel
Neta Elhamister|אלחמיסטר|television|Israel
Adi Ashkenazi|אשכנזי|comedy|Israel
Miki Geva|מיקי גבע|comedy|Israel
Yochai Sponder|ספונדר|comedy|Israel
Guy Hochman|גיא הוכמן|comedy|Israel
Jonathan Roshfeld|רושפלד|television|Israel
Yuval Scharf|יובל שרף|actors|Israel
Dana Ivgy|דנה איבגי|actors|Israel
Riki Blich|ריקי בליך|actors|Israel
Nelli Tagar|נלי תגר|actors|Israel
Yael Sharoni|יעל שרוני|actors|Israel
Chen Liberman|חן ליברמן|television|Israel
Rina Matzliah|מצליח|television|Israel
Amnon Abramovich|אברמוביץ|television|Israel
Shlomo Baraba|בראבא|actors|Israel
Ido Rosenblum|רוזנבלום|comedy|Israel
Dor Peretz|דור פרץ|football|Israel
Tomer Hemed|תומר חמד|football|Israel
Dia Saba|דיא סבע|football|Israel
Tai Baribo|תאי בריבו|football|Israel
Liel Abada|ליאל עבדה|football|Israel
Daniel Peretz|דניאל פרץ|football|Israel
Sapir Berman|ספיר ברמן|football|Israel
Yarden Shua|ירדן שועה|football|Israel
Eden Kartsev|עדן קרצב|football|Israel
Dean David|דין דוד|football|Israel
Neta Lavi|נטע לביא|football|Israel
Alon Hazan|אלון חזן|football|Israel
Munas Dabbur|דאבור|football|Israel
Omer Atzili|אצילי|football|Israel
Dor Turgeman|תורגמן|football|Israel
Osher Davida|דוידה|football|Israel
Bibras Natkho|ביברס|football|Israel
Shon Weissman|וייסמן|football|Israel
Anan Khalaili|חלאילי|football|Israel
Elyaniv Barda|אליניב|football|Israel
Lior Refaelov|רפאלוב|football|Israel
Dor Micha|דור מיכה|football|Israel
Tomer Ginat|תומר גינת|basketball|Israel
Jake Cohen|גייק כהן|basketball|Israel
Artem Dolgopyat|ארטיום|olympics|Israel
Tom Reuveny|ראובני|olympics|Israel
Golan Pollack|גולן פולק|olympics|Israel
Tal Flicker|טל פליקר|olympics|Israel
Yarden Gerbi|ירדן גרבי|olympics|Israel
Maru Teferi|מארו טפרי|olympics|Israel
Gilad Kariv|גלעד קריב|politics|Israel
Merav Cohen|מרב כהן|politics|Israel
Ram Ben Barak|רם בן ברק|politics|Israel
Yoav Kisch|יואב קיש|politics|Israel
Israel Katz|ישראל כץ|politics|Israel
Nir Barkat|ניר ברקת|politics|Israel
May Golan|מאי גולן|politics|Israel
Almog Cohen|אלמוג כהן|politics|Israel
Shlomo Karhi|שלמה קרעי|politics|Israel
Avi Maoz|אבי מעוז|politics|Israel
Moshe Arbel|משה ארבל|politics|Israel
Yaakov Margi|יעקב מרגי|politics|Israel
Meir Cohen|מאיר כהן|politics|Israel
Ofer Cassif|עופר כסיף|politics|Israel
Ron Katz|רון כץ|politics|Israel
Moshe Gafni|משה גפני|politics|Israel
Aryeh Deri|אריה דרעי|politics|Israel
Uri Maklev|אורי מקלב|politics|Israel
Meir Porush|מאיר פרוש|politics|Israel
Keti Shitrit|קטי שטרית|politics|Israel
Eti Atiya|אתי עטיה|politics|Israel
Eli Dallal|אלי דלל|politics|Israel
Dan Illouz|דן אילוז|politics|Israel
Amit Halevi|עמית הלוי|politics|Israel
Moshe Saada|משה סעדה|politics|Israel
Eyal Zamir|אייל זמיר|politics|Israel
Tomer Bar|תומר בר|politics|Israel
Ronen Bar|רונן בר|politics|Israel
David Barnea|דוד ברנע|politics|Israel
Naama Lazimi|לזימי|politics|Israel
Tali Gottlieb|גוטליב|politics|Israel
Chili Tropper|טרופר|politics|Israel
Cole Palmer|קול פאלמר|football|UK
Vinicius Junior|ויניסיוס|football|Brazil
Raphinha|רפיניה|football|Brazil
Arda Guler|ארדה גולר|football|Turkey
Lamine Yamal|לאמין|football|Spain
Alexander Isak|איסאק|football|Sweden
Viktor Gyokeres|גיוקרש|football|Sweden
Martin Odegaard|אודגורד|football|Norway
Jules Kounde|קונדה|football|France
Aurelien Tchouameni|צואמני|football|France
Eduardo Camavinga|קמאבינגה|football|France
Rodrygo|רודריגו|football|Brazil
Dani Olmo|אולמו|football|Spain
Ollie Watkins|וטקינס|football|UK
Endrick|אנדריק|football|Brazil
Casemiro|קאסמירו|football|Brazil
Anthony Edwards|אדוארדס|basketball|USA
Caitlin Clark|קלארק|basketball|USA
Jalen Brunson|ברנסון|basketball|USA
Tyrese Haliburton|הליברטון|basketball|USA
Rory McIlroy|מקילרוי|golf|UK
Oscar Piastri|פיאסטרי|racing|Australia
Elena Rybakina|ריבקינה|tennis|Kazakhstan
Leon Marchand|מרשאן|olympics|France
Jungkook|גונגקוק|music|South Korea
Hozier|הוזייר|music|Ireland
Troye Sivan|טרוי סיון|music|Australia
Tate McRae|טייט מקיי|music|Canada
Cynthia Erivo|סינתיה|actors|UK
Demi Moore|דמי מור|actors|USA
Robert Downey|דאוני|actors|USA
Peter Thiel|פיטר תיל|technology|USA
Pavel Durov|דורוב|technology|UAE
Mark Carney|מארק קרני|politics|Canada
Volodymyr Zelenskyy|זלנסקי|politics|Ukraine
Javier Milei|מיליי|politics|Argentina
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
