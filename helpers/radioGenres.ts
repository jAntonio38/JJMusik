export interface Genre {
  id: string;
  label: string;
  /** Etiqueta con la que se busca en el directorio. */
  tag: string;
  /** Reconoce el género en las etiquetas (muy variadas) de cada emisora. */
  match: RegExp;
}

export const GENRES: Genre[] = [
  { id: "pop", label: "Pop", tag: "pop", match: /\bpop\b|top ?40|\bhits\b/ },
  { id: "rock", label: "Rock", tag: "rock", match: /rock/ },
  { id: "regional", label: "Regional mexicana", tag: "regional mexican", match: /regional|grupera|\bbanda\b|norte[nñ]|ranchera|mariachi/ },
  { id: "latina", label: "Latina", tag: "latin", match: /latin/ },
  { id: "reggaeton", label: "Reggaetón", tag: "reggaeton", match: /reggaet|urbano|perreo/ },
  { id: "cumbia", label: "Cumbia", tag: "cumbia", match: /cumbia|sonidera/ },
  { id: "salsa", label: "Salsa", tag: "salsa", match: /salsa|tropical/ },
  { id: "bachata", label: "Bachata", tag: "bachata", match: /bachata|merengue/ },
  { id: "romantica", label: "Romántica", tag: "romantic", match: /rom[aá]ntic|balada|\blove\b/ },
  { id: "electronica", label: "Electrónica", tag: "electronic", match: /electr[oó]ni|\bedm\b|house|techno|trance|\bdance\b/ },
  { id: "hiphop", label: "Hip-hop", tag: "hip hop", match: /hip.?hop|\brap\b|\btrap\b/ },
  { id: "rnb", label: "R&B y soul", tag: "soul", match: /r&b|\brnb\b|soul|funk/ },
  { id: "jazz", label: "Jazz", tag: "jazz", match: /jazz|\bswing\b/ },
  { id: "blues", label: "Blues", tag: "blues", match: /blues/ },
  { id: "clasica", label: "Clásica", tag: "classical", match: /classical|m[uú]sica cl[aá]sica|[oó]pera|orchestr/ },
  { id: "lofi", label: "Lo-fi y chill", tag: "chillout", match: /lo-?fi|chill|ambient|lounge|relax/ },
  { id: "indie", label: "Alternativa", tag: "alternative", match: /indie|alternativ/ },
  { id: "metal", label: "Metal", tag: "metal", match: /metal/ },
  { id: "reggae", label: "Reggae", tag: "reggae", match: /reggae\b|\bska\b/ },
  { id: "country", label: "Country", tag: "country", match: /\bcountry\b|bluegrass/ },
  { id: "kpop", label: "K-pop y J-pop", tag: "kpop", match: /[kj]-?pop|anime/ },
  { id: "80s", label: "Años 80", tag: "80s", match: /80'?s|1980/ },
  { id: "90s", label: "Años 90", tag: "90s", match: /90'?s|1990/ },
  { id: "recuerdo", label: "Del recuerdo", tag: "oldies", match: /oldies|recuerdo|retro|cl[aá]sicos/ },
  { id: "noticias", label: "Noticias", tag: "news", match: /\bnews\b|noticia|informativ/ },
  { id: "hablada", label: "Hablada", tag: "talk", match: /\btalk\b|hablada|podcast/ },
  { id: "deportes", label: "Deportes", tag: "sports", match: /sport|deporte|f[uú]tbol/ },
  { id: "cultural", label: "Cultural", tag: "culture", match: /cultur|universi|college/ },
  { id: "cristiana", label: "Cristiana", tag: "christian", match: /christian|cristian|cat[oó]lic|gospel/ },
  { id: "infantil", label: "Infantil", tag: "kids", match: /\bkids\b|infantil|children|ni[nñ]os/ },
];

export const genreById = (id: string) => GENRES.find((g) => g.id === id);

export function genresOf(tags: string): string[] {
  const t = tags.toLowerCase();
  return GENRES.filter((g) => g.match.test(t)).map((g) => g.id);
}
