// Arregla los nombres de canciones descargadas de YouTube: quita «(Official Video)», «LETRA»,
// «HD»…, separa artista y título y descarta los álbumes falsos (el nombre del canal).
// Todo se hace en el teléfono; la búsqueda en internet está aparte (songLookup.ts).

export interface NameTags {
  title: string;
  artist: string;
  album: string;
}

export interface FixGuess extends NameTags {
  /** Cambia algo respecto a lo que hay. */
  changed: boolean;
  /** Tiene pinta de venir de YouTube (y no de un disco bien etiquetado). */
  suspect: boolean;
  /** No está claro cuál lado es el artista y cuál el título. */
  unsure: boolean;
}

export const UNKNOWN = "Artista desconocido";
const isUnknown = (a: string) => /^(|-+|artista desconocido|desconocido|unknown( artist)?|<unknown>|various artists|varios artistas)$/i.test(a.trim());

export const plainKey = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Palabras que solo describen el video. */
const JUNK_WORD =
  /^(official|oficial|officiel|video|videos|videoclip|videolyric|clip|music|musica|audio|lyrics?|lyric|letras?|con|with|subtitulad[oa]s?|subtitulos?|sub|subs|español|espanol|ingles|english|hd|hq|uhd|4k|8k|1080p?|720p?|480p?|60fps|visuali[sz]er|visualizador|mv|m v|full|completa?o?|original|song|version|estreno|premiere|new|nuevo|nueva|exclusiv[eo]|free|download|descargar?|gratis|mp3|320|kbps|alta|calidad|high|quality|link|en|y|and|la|el|the|by|karaoke video|prod|remastered hd|topic|vevo|tik ?tok|viral|\d{4})$/;
/** Al menos una de estas debe aparecer para que un trozo cuente como relleno. */
const JUNK_CORE =
  /^(official|oficial|officiel|video|videos|videoclip|videolyric|clip|audio|lyrics?|lyric|letras?|subtitulad[oa]s?|subtitulos?|hd|hq|uhd|4k|8k|1080p?|720p?|visuali[sz]er|visualizador|mv|premiere|estreno|download|descargar?|gratis|mp3|vevo)$/;
/** Otra versión de la canción: esto se conserva. */
const VERSION =
  /(remaster|remix|\bmix\b|\blive\b|en vivo|en directo|\bedit\b|versi[oó]n|acoustic|ac[uú]stic|\bdemo\b|instrumental|karaoke|sped ?up|speed ?up|slowed|nightcore|reverb|\bcover\b|\b8d\b|\b16d\b|bass ?boost|extended|unplugged|soundtrack|\bost\b|\bintro\b|\boutro\b|interlude|reprise|bootleg|mashup|rework|\bvip\b|\bpart[e]?\b|\bpt\.?\b|\bvol\b|bonus|session|sesi[oó]n|\bfrom\b|\bsingle\b|\bmono\b|\bst[eé]reo\b|\bradio\b|\bop(us)?\b|\bno\.|mov(ement|imiento))/i;

const words = (s: string) => plainKey(s).split(" ").filter(Boolean);
const isJunk = (s: string) => {
  const w = words(s);
  return w.length > 0 && w.every((x) => JUNK_WORD.test(x)) && w.some((x) => JUNK_CORE.test(x));
};

const URLISH = /\b(?:https?:\/\/)?(?:www\.)?[\w-]+\.(?:com|net|org|info|mx|es|me|to|cc|co|tv|io)(?:\/\S*)?/gi;
const TAIL =
  /[\s,:;-]+(?:\(?\b(?:official|oficial)\s+(?:music\s+|lyrics?\s+|hd\s+)?(?:video(?:clip)?|audio|visuali[sz]er)\b\)?|\bvideo\s*(?:clip)?\s+oficial\b|\baudio\s+oficial\b|\blyrics?\s+video\b|\bvideo\s+lyrics?\b|\b(?:con|with)\s+(?:letra|lyrics)\b|\bletra\s*\/\s*lyrics?\b|\blyrics?\b|\b(?:hd|hq|4k|1080p|720p)\b)\s*$/i;

/** Quita el relleno de un texto. Devuelve también si había algo que quitar. */
function strip(input: string): { text: string; junk: boolean } {
  let junk = false;
  const cut = (re: RegExp, by: string | ((m: string, ...g: string[]) => string)) => {
    const before = s;
    s = s.replace(re, by as string);
    if (s !== before) junk = true;
  };
  let s = input.replace(/\.(mp3|m4a|flac|wav|ogg|opus|webm|mp4|aac|wma)$/i, "").replace(/_/g, " ");
  cut(URLISH, " ");
  // Identificador del video al final: «[dQw4w9WgXcQ]».
  cut(/\s*[[(](?=[\w-]*\d)(?=[\w-]*[A-Za-z])[\w-]{11}[\])]\s*$/, "");
  cut(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]+/gu, " ");
  cut(/(^|\s)#[\p{L}\p{N}_]+(?=\s*(#|$))/gu, " ");
  // Paréntesis: fuera si es relleno; si además dice qué versión es, se queda solo la versión.
  s = s.replace(/\s*[([{【「]([^()[\]{}【】「」]*)[)\]}】」]/g, (m, inner: string) => {
    if (!inner.trim()) return " ";
    if (isJunk(inner)) {
      junk = true;
      return " ";
    }
    if (VERSION.test(inner) && !/\b(feat|ft)\b/i.test(inner)) {
      const kept = inner
        .split(/\s+/)
        .filter((w) => !JUNK_CORE.test(plainKey(w)) && !/^(official|oficial|music)$/i.test(w))
        .join(" ")
        .trim();
      if (kept && kept !== inner.trim()) {
        junk = true;
        return ` (${kept})`;
      }
    }
    return m;
  });
  for (let i = 0; i < 4; i++) {
    const m = TAIL.exec(s);
    if (!m || !s.slice(0, m.index).trim()) break;
    s = s.slice(0, m.index);
    junk = true;
  }
  s = s.replace(/\s+/g, " ").replace(/^[\s|•·~,;:-]+|[\s|•·~,;:-]+$/g, "").trim();
  return { text: s, junk };
}

const FEAT = /\s*[([]?\s*\b(?:feat\.?|ft\.?|featuring)\s+([^()[\]|]+?)\s*[)\]]?(?=$|\s[-–—|(]|\s*[)\]])/i;

function takeFeat(s: string): { text: string; feat: string } {
  const m = FEAT.exec(s);
  if (!m) return { text: s, feat: "" };
  return { text: `${s.slice(0, m.index)} ${s.slice(m.index + m[0].length)}`.replace(/\s+/g, " ").trim(), feat: m[1].trim() };
}

const SMALL = new Set(
  "a al con de del e el en la las lo los mi ni o para por que se sin su sus te tu un una y and at by for from in is it my of on or the to with vs".split(" "),
);
/** «call me» → «Call Me», «Arráncame la vida» → «Arráncame la Vida»; respeta lo ya escrito con mayúsculas. */
export function nice(s: string): string {
  const shout = s.length > 5 && /\p{Lu}/u.test(s) && s === s.toUpperCase() && /\s/.test(s);
  const base = shout ? s.toLowerCase() : s;
  let first = true;
  return base.replace(/[\p{L}\p{N}][\p{L}\p{N}'’.]*/gu, (w) => {
    const keep = !first && SMALL.has(w.toLowerCase()) && w === w.toLowerCase();
    first = false;
    if (shout && /^(8d|16d|dj|mc|ft)$/.test(w)) return w === "ft" ? w : w.toUpperCase();
    return keep ? w : w.charAt(0).toUpperCase() + w.slice(1);
  });
}

/** Trozos separados por guiones o barras; vale «Título -Artista» y también «Artista- Título». */
const split = (s: string) =>
  s
    .split(/\s+[-–—~|•]+\s*|\s*[-–—~|•]+\s+|\s*[|•]\s*/)
    .map((x) => x.trim())
    .filter(Boolean);

const cleanChannel = (a: string) =>
  a
    .replace(/\s*-\s*topic$/i, "")
    .replace(/\s*vevo$/i, "")
    .replace(/\s+(official|oficial)(\s+(channel|canal))?$/i, "")
    .trim();

const same = (a: string, b: string) => {
  const x = plainKey(a).replace(/ /g, "");
  const y = plainKey(b).replace(/ /g, "");
  return !!x && x === y;
};

/** Los nombres propios casi siempre van con mayúsculas; una frase, no. */
const looksLikeName = (s: string) => {
  const w = s.split(/\s+/).filter((x) => /\p{L}/u.test(x));
  if (w.length === 0) return 0;
  const lower = w.filter((x) => /^\p{Ll}/u.test(x) && !SMALL.has(x.toLowerCase())).length;
  return -lower - Math.max(0, w.length - 4) * 0.5 - (/[¿?¡!]/.test(s) ? 1 : 0);
};

/**
 * Propone el nombre limpio de una canción.
 * @param known artistas que ya hay en la biblioteca (plainKey), para saber qué lado es el artista.
 */
export function guessNames(m: NameTags, known?: ReadonlySet<string>, fileName = ""): FixGuess {
  const none: FixGuess = { ...m, changed: false, suspect: false, unsure: false };
  const rawTitle = /[\p{L}\p{N}]/u.test(m.title) ? m.title : fileName;
  if (!rawTitle) return none;

  // Artista de la etiqueta (puede ser el canal o traer relleno).
  const unknown = isUnknown(m.artist);
  const artistBits = unknown ? [] : split(m.artist.replace(/^\s*\|/, "")).map((x) => strip(x));
  const goodBits = artistBits.filter((x) => x.text && !isJunk(x.text)).map((x) => x.text);
  const artistJunk =
    !unknown && (/^\s*[|•]/.test(m.artist) || artistBits.some((x) => x.junk || isJunk(x.text)) || cleanChannel(m.artist) !== m.artist.trim());
  const tag = cleanChannel(goodBits.join(" - "));

  const t = strip(rawTitle);
  const { text: noFeat, feat } = takeFeat(t.text);
  const whole = split(noFeat);
  // «Artista - Título | Nombre del canal»: lo que va tras la barra, sin guion, sobra.
  const bars = noFeat.split(/\s*\|+\s*/).filter(Boolean);
  const dashed = bars.filter((b) => split(b).length > 1);
  const cutBars = bars.length > 1 && dashed.length === 1 && (unknown || !bars.some((b) => same(b, tag)));
  let parts = cutBars ? split(dashed[0]) : whole;
  const total = parts.length;
  // Lo que solo dice la versión («- Remix», «- 2011 Remaster») no es ni artista ni título.
  const versions: string[] = [];
  parts = parts.filter((p, i) => {
    if (isJunk(p) && parts.length > 1) return false;
    if (i > 0 && VERSION.test(p.replace(/\([^)]*\)/g, " ")) && !(tag && plainKey(p) === plainKey(tag))) {
      versions.push(p);
      return false;
    }
    return true;
  });
  const dropped = cutBars || total - parts.length - versions.length > 0;

  const fakeAlbum = !m.album.trim() || same(m.album, m.artist) || same(m.album, m.title) || (!!tag && same(m.album, tag)) || URLISH.test(m.album);
  URLISH.lastIndex = 0;
  const junk = t.junk || artistJunk || dropped;

  let title = parts.join(" - ");
  let artist = tag || UNKNOWN;
  let unsure = false;
  let split2 = false;

  const quoted = /^(.{2,}?)\s+["“«]([^"”»]{2,})["”»]$/.exec(noFeat);
  if (parts.length >= 2) {
    const at = tag ? parts.findIndex((p) => same(p, tag) || same(takeFeat(p).text, tag)) : -1;
    const inside = at === -1 && tag ? parts.findIndex((p) => ` ${plainKey(p)} `.includes(` ${plainKey(tag)} `) && plainKey(p) !== plainKey(tag)) : -1;
    if (at !== -1) {
      artist = parts[at];
      title = parts.filter((_, i) => i !== at).join(" - ");
      split2 = true;
    } else if (inside !== -1 && parts.length === 2 && (fakeAlbum || junk)) {
      // «Banda MS de Sergio Lizárraga - Título», con la etiqueta «Banda MS».
      artist = parts[inside];
      title = parts[1 - inside];
      split2 = true;
    } else if (unknown || fakeAlbum || junk) {
      // La etiqueta es el canal: hay que adivinar qué lado es el artista.
      const [a, b] = [parts[0], parts.slice(1).join(" - ")];
      const ka = known?.has(plainKey(a)) ?? false;
      const kb = known?.has(plainKey(b)) ?? false;
      const na = looksLikeName(a);
      const nb = looksLikeName(b);
      const second = ka !== kb ? kb : nb > na && a.split(/\s+/).length > b.split(/\s+/).length;
      artist = second ? b : a;
      title = second ? a : b;
      unsure = ka === kb;
      split2 = true;
    }
  } else if (quoted && (unknown || fakeAlbum || junk)) {
    artist = quoted[1];
    title = quoted[2];
    split2 = true;
  } else if (tag) {
    // Sin guion: «Arsenal de Rimas Mi Corazón», con la etiqueta «Arsenal DE RIMAS».
    const kt = plainKey(title);
    const ka = plainKey(tag);
    const n = ka.split(" ").length;
    const w = title.split(/\s+/);
    if ((fakeAlbum || junk) && kt !== ka && w.length > n) {
      if (kt.startsWith(`${ka} `) && plainKey(w.slice(0, n).join(" ")) === ka) {
        artist = w.slice(0, n).join(" ");
        title = w.slice(n).join(" ");
        split2 = true;
      } else if (n > 1 && kt.endsWith(` ${ka}`) && plainKey(w.slice(-n).join(" ")) === ka) {
        artist = w.slice(-n).join(" ");
        title = w.slice(0, -n).join(" ").replace(/\s+(de|by|por)$/i, "");
        split2 = true;
      }
    }
  }

  const suspect = junk || split2 || (rawTitle !== m.title && !!fileName);
  if (!suspect) return none;

  const fa = takeFeat(strip(artist).text);
  artist = fa.text || UNKNOWN;
  const guest = feat || fa.feat;
  // De dos formas de escribir el artista, la que no grita.
  if (tag && same(artist, tag) && /\p{Lu}{3,}/u.test(artist) && !/\p{Lu}{3,}/u.test(tag)) artist = tag;
  title = title.replace(/^["“«](.*)["”»]$/, "$1").trim() || t.text || m.title;
  // Todo el nombre en mayúsculas: también se bajan las palabras sueltas («ERES» → «Eres»).
  const shouting = rawTitle.length > 8 && /\p{Lu}/u.test(rawTitle) && rawTitle === rawTitle.toUpperCase();
  title = nice(shouting ? title.toLowerCase() : title);
  if (artist !== UNKNOWN && !/\p{Lu}/u.test(artist) && /\s/.test(artist)) artist = nice(artist);
  if (/\s/.test(artist) && artist.length > 5 && artist === artist.toUpperCase()) artist = nice(artist);
  if (guest && !new RegExp(`\\b(feat|ft)\\b`, "i").test(title)) title += ` (ft. ${guest})`;
  for (const v of versions) title += ` (${nice(v)})`;
  title = title.replace(/\((\d+)d(?: audio)?\)/gi, (_, n: string) => `(${n}D)`);

  const album = fakeAlbum ? "" : m.album;
  return { title, artist, album, changed: title !== m.title || artist !== m.artist || album !== m.album, suspect: true, unsure };
}

/** Lo que cambia es más que mayúsculas o espacios (para no llenar la lista de detalles). */
export const worthFixing = (m: NameTags, g: FixGuess) =>
  g.suspect && g.changed && (plainKey(g.title) !== plainKey(m.title) || plainKey(g.artist) !== plainKey(m.artist));

/** Datos que se mandan a buscar: sin versión ni invitados, que confunden al buscador. */
export const searchTitle = (title: string) =>
  title
    .replace(/\s*\([^)]*\)/g, " ")
    .replace(/\s+/g, " ")
    .trim() || title;

/** Marca de versión que debe conservarse al tomar el nombre de internet: «(8D)», «(Remix)». */
export function versionMark(title: string): string {
  const out: string[] = [];
  for (const m of title.matchAll(/\(([^)]*)\)/g)) if (VERSION.test(m[1]) && !/^\s*(feat|ft)\b/i.test(m[1])) out.push(`(${m[1]})`);
  return out.join(" ");
}
