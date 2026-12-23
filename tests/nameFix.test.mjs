// node --test "tests/*.test.mjs"   (Node 24 lee TypeScript directamente)
import test from "node:test";
import assert from "node:assert/strict";
import { guessNames, worthFixing, plainKey, versionMark, searchTitle } from "../helpers/nameFix.ts";

const U = "Artista desconocido";
const fix = (title, artist, album = "", known = []) => guessNames({ title, artist, album }, new Set(known.map(plainKey)));

const cases = [
  // Las cinco muestras
  ["Siento Luego existo -Porta", "DvnBazZ", "DvnBazZ", "Siento Luego Existo", "Porta", ""],
  ["90sflav - call me (8D AUDIO)", U, "90sflav - call me (8D AUDIO)", "Call Me (8D)", "90sflav", ""],
  ["Arráncame la vida - Melodico (Video Oficial)", "Melodico", "Melodico", "Arráncame la Vida", "Melodico", ""],
  ["Andas En Mi Cabeza ft. Daddy Yankee", "| LETRA/LYRIC | Chino y Nacho", "", "Andas En Mi Cabeza (ft. Daddy Yankee)", "Chino y Nacho", ""],
  ["Arsenal de Rimas Mi Corazón Late", "Arsenal DE RIMAS", "Arsenal DE RIMAS", "Mi Corazón Late", "Arsenal de Rimas", ""],
  // Otros nombres típicos
  ["Luis Fonsi - Despacito ft. Daddy Yankee (Official Video) [HD]", "LuisFonsiVEVO", "", "Despacito (ft. Daddy Yankee)", "Luis Fonsi", ""],
  ["Queen – Bohemian Rhapsody (Official Video Remastered)", "Queen Official", "", "Bohemian Rhapsody (Remastered)", "Queen", ""],
  ["Zoé - Labios Rotos (Letra)", U, "", "Labios Rotos", "Zoé", ""],
  ["CAFÉ TACVBA - ERES (VIDEO OFICIAL)", U, "", "Eres", "Café Tacvba", ""],
  ["Coldplay - Yellow | Lyrics", "7clouds", "7clouds", "Yellow", "Coldplay", ""],
  ["Feid, Young Miko - Classy 101 (Official Video)", U, "", "Classy 101", "Feid, Young Miko", ""],
  ["Avicii - Levels [dQw4w9WgXcQ]", U, "", "Levels", "Avicii", ""],
  ["Porta \"Dragon Ball Rap\"", U, "", "Dragon Ball Rap", "Porta", ""],
  ["Alan Walker - Faded (Remix) (Official Audio)", "NCS", "", "Faded (Remix)", "Alan Walker", ""],
  ["El Tri - Triste Canción de Amor (En Vivo)", U, "", "Triste Canción de Amor (En Vivo)", "El Tri", ""],
  ["Eminem - Without Me (Official Music Video)", "EminemVEVO", "", "Without Me", "Eminem", ""],
  ["AC/DC - BACK IN BLACK (OFFICIAL VIDEO)", U, "", "Back in Black", "AC/DC", ""],
  ["Banda MS de Sergio Lizárraga - Mi Razón de Ser | Video Oficial", "Banda MS", "Banda MS", "Mi Razón de Ser", "Banda MS de Sergio Lizárraga", ""],
  ["Rels B - A Mí | Flakk Daniel's LP", "Rels B", "", "A Mí", "Rels B", ""],
  ["Knife Party - 404 (HQ)", U, "", "404", "Knife Party", ""],
  ["twenty one pilots: Stressed Out [OFFICIAL VIDEO]", "twenty one pilots", "twenty one pilots", "Stressed Out", "Twenty One Pilots", ""],
];
for (const [title, artist, album, t, a, al] of cases)
  test(`arregla: ${title}`, () => {
    const g = fix(title, artist, album);
    assert.deepEqual([g.title, g.artist, g.album], [t, a, al]);
    assert.ok(worthFixing({ title, artist, album }, g));
  });

// Canciones bien etiquetadas: no se tocan
for (const [title, artist, album] of [
  ["Never Look Back (feat. Alice Berg)", "Tom & Jame", "Never Look Back (feat. Alice Berg) - Single"],
  ["Here Comes the Sun - Remastered 2009", "The Beatles", "Abbey Road"],
  ["Above the Clouds", "Robin Schulz", "Uncovered"],
  ["Siddhartha", "Siddhartha", "Siddhartha"],
  ["00:00", "Siddhartha", "00:00"],
  ["Titanium (feat. Sia)", "David Guetta", "Nothing but the Beat"],
  ["Symphony No. 5 in C Minor, Op. 67: I. Allegro con brio", "Ludwig van Beethoven", "Sinfonías"],
  ["Hotel California - Live", "Eagles", "Hell Freezes Over"],
  ["Video Killed the Radio Star", "The Buggles", "The Age of Plastic"],
  ["Letra y Música", "Alguien", "Un disco"],
  ["8Fifty", "Hardwell & Thomas Newson", "8Fifty"],
  ["Anti-Hero", "Taylor Swift", "Midnights"],
  ["Mr. Brightside", "The Killers", "Hot Fuss"],
  ["Wake Me Up - Radio Edit", "Avicii", "Wake Me Up"],
  ["The Fault in Our Stars - Movement", "Orquesta", "Banda sonora"],
])
  test(`no toca: ${title}`, () => {
    const g = fix(title, artist, album);
    assert.equal(worthFixing({ title, artist, album }, g), false, JSON.stringify(g));
  });

test("la biblioteca ayuda a saber quién es el artista", () => {
  const g = fix("La Flaca - Jarabe De Palo", "Canal X", "Canal X", ["Jarabe de Palo"]);
  assert.deepEqual([g.title, g.artist, g.unsure], ["La Flaca", "Jarabe De Palo", false]);
});
test("si no está claro, lo dice", () => assert.equal(fix("Caifanes - Afuera", U).unsure, true));
test("título vacío: usa el archivo", () => {
  const g = guessNames({ title: "-", artist: "SonidosMp3Gratis.com/Ringtones", album: "" }, undefined, "Tono de llamada.mp3");
  assert.deepEqual([g.title, g.artist], ["Tono de Llamada", U]);
});
test("versión y búsqueda", () => {
  assert.equal(versionMark("Call Me (8D) (ft. X)"), "(8D)");
  assert.equal(searchTitle("Andas En Mi Cabeza (ft. Daddy Yankee)"), "Andas En Mi Cabeza");
});
