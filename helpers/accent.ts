// Distingue los golpes fuertes de los normales, comparando cada uno con los de alrededor.

/** Cuántos golpes recientes se recuerdan (unos 10 s de música). */
const MEMORY = 24;

/**
 * Devuelve una función que recibe la fuerza de cada golpe y dice si de verdad destaca:
 * - sobresale de los demás (un acento), o
 * - llega después de una parte tranquila (cuando «entra» la canción).
 * Con un ritmo parejo, donde ninguno destaca, solo marca uno cada varios segundos.
 */
export function createAccent() {
  const hits: number[] = [];
  let lastHit = -1e9;
  let lastStrong = -1e9;
  return (force: number, now: number): boolean => {
    const quiet = now - lastHit;
    lastHit = now;
    const sorted = [...hits].sort((a, b) => a - b);
    const typical = sorted[sorted.length >> 1] ?? 0;
    const top = sorted[sorted.length - 1] ?? 0;
    hits.push(force);
    if (hits.length > MEMORY) hits.shift();
    const since = now - lastStrong;
    // Los primeros golpes solo sirven para saber cómo es la canción.
    if (sorted.length < 4 || since < 1100) return false;
    const standsOut = force >= typical * 1.22 && force >= top * 0.88;
    const entrance = quiet > 2200 && force >= typical * 0.95;
    const steady = since > 4500 && force >= top * 0.94;
    if (!standsOut && !entrance && !steady) return false;
    lastStrong = now;
    return true;
  };
}
