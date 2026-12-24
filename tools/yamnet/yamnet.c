// Motor mínimo de YAMNet (Google, licencia Apache 2.0) para WebAssembly, sin librerías.
// Recibe 0.975 s de sonido a 16 kHz y devuelve qué tan probable es cada clase de sonido.
// Se compila con compilar.sh; los pesos (yamnet.bin) los prepara extraer.py.
#include <stdint.h>
#include <wasm_simd128.h>

#define N 15600
#define FRAMES 96
#define MELS 64
#define BINS 257
#define MAXOUT 128

typedef struct { int kind, ch, in; float *w, *b; } Layer;

static float wave[N], feat[FRAMES * MELS], out[MAXOUT];
static float bufA[48 * 32 * 128], bufB[48 * 32 * 128];
static float mel[MELS * BINS], melOff, win[400], cosT[256], sinT[256];
static Layer layers[32];
static int count, classes;
extern unsigned char __heap_base;
static unsigned char *heap;

__attribute__((import_module("m"), import_name("log"))) extern double mlog(double);
__attribute__((import_module("m"), import_name("exp"))) extern double mexp(double);
__attribute__((import_module("m"), import_name("cos"))) extern double mcos(double);
__attribute__((import_module("m"), import_name("sin"))) extern double msin(double);

void *memcpy(void *d, const void *s, unsigned long n) { char *a = d; const char *b = s; while (n--) *a++ = *b++; return d; }
void *memset(void *d, int c, unsigned long n) { char *a = d; while (n--) *a++ = (char)c; return d; }

static void *take(unsigned size) {
  unsigned char *p = heap;
  heap += (size + 15) & ~15u;
  unsigned need = ((unsigned)heap + 65535) >> 16, have = __builtin_wasm_memory_size(0);
  if (need > have) __builtin_wasm_memory_grow(0, need - have);
  return p;
}

__attribute__((export_name("wave"))) float *wave_ptr(void) { return wave; }
__attribute__((export_name("out"))) float *out_ptr(void) { return out; }
__attribute__((export_name("reserve"))) void *reserve(unsigned size) { heap = (unsigned char *)(((unsigned)&__heap_base + 15) & ~15u); return take(size); }

// Prepara los pesos: vienen en enteros de 8 bits con una escala por canal.
__attribute__((export_name("init"))) int init(const uint8_t *p, unsigned size) {
  if (p[0] != 'J' || p[1] != 'J' || p[2] != 'Y' || p[3] != 'M') return 0;
  const uint8_t *end = p + size;
  count = *(const int32_t *)(p + 4);
  if (count > 32) return 0;
  p += 8;
  memcpy(mel, p, sizeof mel); p += sizeof mel;
  melOff = *(const float *)p; p += 4;
  int in = 1;
  for (int l = 0; l < count; l++) {
    const int32_t *h = (const int32_t *)p;
    int kind = h[0], ch = h[1], n = h[2];
    p += 12;
    const float *s = (const float *)p; p += ch * 4;
    float *b = take(ch * 4); memcpy(b, p, ch * 4); p += ch * 4;
    float *w = take(n * 4);
    const int8_t *q = (const int8_t *)p;
    for (int i = 0; i < n; i++) w[i] = q[i] * s[i % ch];
    p += (n + 3) & ~3;
    if (p > end) return 0;
    layers[l] = (Layer){ kind, ch, in, w, b };
    in = ch;
  }
  classes = in;
  for (int i = 0; i < 400; i++) win[i] = 0.5 - 0.5 * mcos(6.283185307179586 * i / 400);
  for (int i = 0; i < 256; i++) { cosT[i] = mcos(6.283185307179586 * i / 512); sinT[i] = -msin(6.283185307179586 * i / 512); }
  return classes;
}

static void fft(float *re, float *im) {
  for (int i = 1, j = 0; i < 512; i++) {
    int bit = 256;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { float t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (int len = 2; len <= 512; len <<= 1) {
    int half = len >> 1, step = 512 / len;
    for (int i = 0; i < 512; i += len)
      for (int k = 0; k < half; k++) {
        float c = cosT[k * step], s = sinT[k * step];
        float xr = re[i + k + half] * c - im[i + k + half] * s, xi = re[i + k + half] * s + im[i + k + half] * c;
        re[i + k + half] = re[i + k] - xr; im[i + k + half] = im[i + k] - xi;
        re[i + k] += xr; im[i + k] += xi;
      }
  }
}

static void features(void) {
  static float re[512], im[512], mag[BINS + 3];
  for (int f = 0; f < FRAMES; f++) {
    memset(re, 0, sizeof re); memset(im, 0, sizeof im);
    for (int i = 0; i < 400; i++) re[i] = wave[f * 160 + i] * win[i];
    fft(re, im);
    for (int i = 0; i < BINS; i++) mag[i] = __builtin_sqrtf(re[i] * re[i] + im[i] * im[i]);
    for (int m = 0; m < MELS; m++) {
      float a = melOff;
      const float *w = mel + m * BINS;
      for (int i = 0; i < BINS; i++) a += w[i] * mag[i];
      feat[f * MELS + m] = (float)mlog(a);
    }
  }
}

static inline v128_t relu6(v128_t x) { return wasm_f32x4_pmin(wasm_f32x4_pmax(x, wasm_f32x4_splat(0)), wasm_f32x4_splat(6)); }

// Convolución 3×3: la primera capa mezcla el único canal; las demás van canal por canal.
static void conv3(const Layer *L, const float *x, float *y, int H, int W, int stride, int first) {
  int C = L->ch, oh = (H + stride - 1) / stride, ow = (W + stride - 1) / stride;
  int pad = stride == 1 ? 1 : 0;
  // Relleno de TensorFlow: con salto 2 y tamaño impar se reparte; con par, solo al final.
  int ph = stride == 2 && (H & 1) ? 1 : pad, pw = stride == 2 && (W & 1) ? 1 : pad;
  for (int i = 0; i < oh; i++)
    for (int j = 0; j < ow; j++, y += C) {
      for (int c = 0; c < C; c += 4) wasm_v128_store(y + c, wasm_v128_load(L->b + c));
      for (int a = 0; a < 3; a++) {
        int r = i * stride + a - ph;
        if (r < 0 || r >= H) continue;
        for (int b = 0; b < 3; b++) {
          int s = j * stride + b - pw;
          if (s < 0 || s >= W) continue;
          const float *w = L->w + (a * 3 + b) * C;
          if (first) {
            v128_t v = wasm_f32x4_splat(x[r * W + s]);
            for (int c = 0; c < C; c += 4) wasm_v128_store(y + c, wasm_f32x4_add(wasm_v128_load(y + c), wasm_f32x4_mul(v, wasm_v128_load(w + c))));
          } else {
            const float *q = x + (r * W + s) * C;
            for (int c = 0; c < C; c += 4) wasm_v128_store(y + c, wasm_f32x4_add(wasm_v128_load(y + c), wasm_f32x4_mul(wasm_v128_load(q + c), wasm_v128_load(w + c))));
          }
        }
      }
      for (int c = 0; c < C; c += 4) wasm_v128_store(y + c, relu6(wasm_v128_load(y + c)));
    }
}

// Convolución 1×1: mezcla los canales de cada punto. Es casi todo el trabajo.
static void conv1(const Layer *L, const float *x, float *y, int points) {
  int I = L->in, C = L->ch;
  for (int p = 0; p < points; p++, x += I, y += C) {
    for (int c = 0; c < C; c += 4) wasm_v128_store(y + c, wasm_v128_load(L->b + c));
    for (int i = 0; i < I; i += 4) {
      const float *w = L->w + i * C;
      if (x[i] == 0 && x[i + 1] == 0 && x[i + 2] == 0 && x[i + 3] == 0) continue;
      v128_t a = wasm_f32x4_splat(x[i]), b = wasm_f32x4_splat(x[i + 1]), d = wasm_f32x4_splat(x[i + 2]), e = wasm_f32x4_splat(x[i + 3]);
      for (int c = 0; c < C; c += 4) {
        v128_t s = wasm_v128_load(y + c);
        s = wasm_f32x4_add(s, wasm_f32x4_add(wasm_f32x4_mul(a, wasm_v128_load(w + c)), wasm_f32x4_mul(b, wasm_v128_load(w + C + c))));
        s = wasm_f32x4_add(s, wasm_f32x4_add(wasm_f32x4_mul(d, wasm_v128_load(w + 2 * C + c)), wasm_f32x4_mul(e, wasm_v128_load(w + 3 * C + c))));
        wasm_v128_store(y + c, s);
      }
    }
    for (int c = 0; c < C; c += 4) wasm_v128_store(y + c, relu6(wasm_v128_load(y + c)));
  }
}

__attribute__((export_name("run"))) int run(void) {
  // Salto de cada capa 3×3, en orden.
  static const uint8_t stride[14] = { 2, 1, 2, 1, 2, 1, 2, 1, 1, 1, 1, 1, 2, 1 };
  features();
  const float *x = feat;
  float *a = bufA, *b = bufB;
  int H = FRAMES, W = MELS, k = 0;
  for (int l = 0; l < count - 1; l++) {
    const Layer *L = &layers[l];
    if (l == 0 || L->kind == 1) {
      int s = stride[k++];
      conv3(L, x, a, H, W, s, l == 0);
      H = (H + s - 1) / s; W = (W + s - 1) / s;
    } else conv1(L, x, a, H * W);
    x = a; float *t = a; a = b; b = t;
  }
  const Layer *L = &layers[count - 1];
  int I = L->in, n = H * W;
  for (int c = 0; c < classes; c++) out[c] = L->b[c];
  for (int i = 0; i < I; i++) {
    float m = 0;
    for (int p = 0; p < n; p++) m += x[p * I + i];
    m /= n;
    if (m == 0) continue;
    const float *w = L->w + i * classes;
    for (int c = 0; c < classes; c++) out[c] += m * w[c];
  }
  for (int c = 0; c < classes; c++) out[c] = (float)(1.0 / (1.0 + mexp(-out[c])));
  return classes;
}
