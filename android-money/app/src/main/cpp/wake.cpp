#include "wake.h"
#include <algorithm>
#include <cmath>
#include <cstring>

namespace wake {

namespace {
struct Turns {
  double c[SIZE / 2], s[SIZE / 2];
  Turns() { for (int i = 0; i < SIZE / 2; i++) { c[i] = std::cos(-2 * M_PI * i / SIZE); s[i] = std::sin(-2 * M_PI * i / SIZE); } }
};
const Turns turns;

void fourier(double* re, double* im) {
  for (int i = 1, j = 0; i < SIZE; i++) {
    int bit = SIZE >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { std::swap(re[i], re[j]); std::swap(im[i], im[j]); }
  }
  for (int len = 2; len <= SIZE; len <<= 1) {
    const int half = len >> 1, step = SIZE / len;
    for (int i = 0; i < SIZE; i += len) for (int k = 0; k < half; k++) {
      const int a = i + k, b = a + half;
      const double c = turns.c[k * step], s = turns.s[k * step], x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c;
      re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
    }
  }
}

/** `n` is a multiple of eight; the compiler makes it four or eight at a time (-ffast-math). */
inline float dot(const float* __restrict a, const float* __restrict b, int n) {
  float sum = 0;
  for (int i = 0; i < n; i++) sum += a[i] * b[i];
  return sum;
}

struct Reader {
  const uint8_t* at; const uint8_t* end; bool good = true;
  template <class T> std::vector<T> many(size_t n) {
    std::vector<T> v;
    if (!good || n > size_t(end - at) / sizeof(T)) { good = false; return v; }
    v.resize(n);
    std::memcpy(v.data(), at, n * sizeof(T));
    at += n * sizeof(T);
    return v;
  }
  template <class T> T one() { auto v = many<T>(1); return good ? v[0] : T(); }
};
}  // namespace

bool Model::read(const uint8_t* file, size_t size) {
  Reader r{file, file + size};
  if (r.one<int32_t>() != 0x31524145) return false;  // "EAR1"
  const int count = r.one<int32_t>();
  if (count < 1 || count > 64) return false;
  floor = r.one<float>();
  window = r.many<float>(SIZE);
  const auto mel = r.many<float>(size_t(HALF) * BANDS);
  mean = r.many<float>(WIDE);
  if (!r.good) return false;
  for (int b = 0; b < BANDS; b++) {
    int from = 0, to = HALF - 1;
    while (from < HALF - 1 && mel[from * BANDS + b] <= 0) from++;
    while (to > from && mel[to * BANDS + b] <= 0) to--;
    Band band{from, {}};
    for (int k = from; k <= to; k++) band.weights.push_back(mel[k * BANDS + b]);
    bands.push_back(std::move(band));
  }
  for (int i = 0; i < count; i++) {
    const auto h = r.many<int32_t>(5);
    if (!r.good) return false;
    Layer l{h[0] == 1, h[1], h[2], h[3], h[4], 0, {}, {}, i == count - 1};
    if (l.kt < 1 || l.kt > 16 || l.kf < 1 || l.kf > 16) return false;
    if (!l.pool) {
      if (l.out < 1 || l.out > 512 || l.inn < 1 || l.inn > 512) return false;
      const int real = l.inn * l.kt * l.kf;
      l.n = (real + 7) / 8 * 8;
      const float scale = r.one<float>();
      const auto raw = r.many<int16_t>(size_t(l.out) * real);
      l.bias = r.many<float>(l.out);
      if (!r.good) return false;
      l.weights.assign(size_t(l.out) * l.n, 0.f);
      for (int o = 0; o < l.out; o++) {
        float* to = &l.weights[size_t(o) * l.n];
        for (int t = 0; t < l.kt; t++) for (int f = 0; f < l.kf; f++) for (int c = 0; c < l.inn; c++) *to++ = raw[((size_t(o) * l.inn + c) * l.kt + t) * l.kf + f] * scale;
      }
    }
    layers.push_back(std::move(l));
  }
  return r.good && r.at == r.end;
}

const std::vector<Row>& Listener::push(const int16_t* piece, int count) {
  rows.clear();
  for (int i = 0; i < count;) {
    const int n = std::min(count - i, SIZE - filled);
    for (int k = 0; k < n; k++) pcm[filled + k] = piece[i + k];
    filled += n; i += n;
    if (filled < SIZE) break;
    moment();
    std::memmove(pcm, pcm + HOP, (SIZE - HOP) * sizeof(float));
    filled = SIZE - HOP;
  }
  return rows;
}

void Listener::moment() {
  double re[SIZE], im[SIZE] = {};
  for (int i = 0; i < SIZE; i++) re[i] = double(pcm[i]) * model.window[i];
  fourier(re, im);
  top -= 0.02f;
  Row row(BANDS);
  for (int b = 0; b < BANDS; b++) {
    const auto& band = model.bands[b];
    double sum = 0;
    for (size_t i = 0; i < band.weights.size(); i++) { const double x = re[band.from + i], y = im[band.from + i]; sum += band.weights[i] * (x * x + y * y); }
    row[b] = float(10 * std::log10(std::max(1e-10, sum)));
    top = std::max(top, row[b]);
  }
  for (float& v : row) v = std::max(v, top - 80) / 10 + 2;
  through(0, std::move(row), BANDS);
}

void Listener::through(size_t at, Row row, int bands) {
  if (at == model.layers.size()) {
    Row said(WIDE);
    double lengthOf = 0;
    for (int i = 0; i < WIDE; i++) { said[i] = row[i] - model.mean[i]; lengthOf += double(said[i]) * said[i]; }
    const float by = lengthOf > 0 ? float(1 / std::sqrt(lengthOf)) : 1.f;
    for (float& v : said) v *= by;
    rows.push_back(std::move(said));
    return;
  }
  const Layer& l = model.layers[at];
  auto& kept = held[at];
  if (l.pool) {
    const int deep = int(row.size()) / bands, less = bands / l.kf;
    Row next(size_t(less) * deep);
    for (int f = 0; f < less; f++) for (int c = 0; c < deep; c++) {
      float most = row[(f * l.kf) * deep + c];
      for (int k = 1; k < l.kf; k++) most = std::max(most, row[(f * l.kf + k) * deep + c]);
      next[f * deep + c] = most;
    }
    if (l.kt == 1) { through(at + 1, std::move(next), less); return; }
    kept.push_back(std::move(next));
    if (int(kept.size()) < l.kt) return;
    Row a = std::move(kept[0]);
    for (size_t r = 1; r < kept.size(); r++) for (size_t i = 0; i < a.size(); i++) a[i] = std::max(a[i], kept[r][i]);
    kept.clear();
    through(at + 1, std::move(a), less);
    return;
  }
  const int side = (l.kf - 1) / 2, span = l.kf * l.inn;
  if (side > 0) { Row wide(row.size() + 2 * size_t(side) * l.inn, 0.f); std::copy(row.begin(), row.end(), wide.begin() + side * l.inn); row = std::move(wide); }
  kept.push_back(std::move(row));
  if (int(kept.size()) < l.kt) return;
  std::vector<float> in(l.n, 0.f);
  Row next(size_t(bands) * l.out);
  for (int f = 0; f < bands; f++) {
    for (int t = 0; t < l.kt; t++) std::memcpy(&in[size_t(t) * span], &kept[t][size_t(f) * l.inn], span * sizeof(float));
    for (int o = 0; o < l.out; o++) {
      const float sum = dot(in.data(), &l.weights[size_t(o) * l.n], l.n) + l.bias[o];
      next[size_t(f) * l.out + o] = l.last ? sum : std::max(model.floor, sum < 0 ? sum * 0.2f : sum);
    }
  }
  kept.erase(kept.begin());
  through(at + 1, std::move(next), bands);
}

Matcher::Matcher(const std::vector<Taught>& all) {
  for (const auto& t : all) {
    std::vector<Follow> f;
    for (const auto& s : t) f.push_back({&s, std::vector<double>(s.rows, 9), std::vector<double>(s.rows, 9), std::vector<double>(s.rows, 0)});
    takes.push_back(std::move(f));
  }
}
double Matcher::Follow::push(const Row& row) {
  for (int i = 0; i < t->rows; i++)
    next[i] = 1 - double(dot(&t->data[size_t(i) * WIDE], row.data(), WIDE)) + (i == 0 ? 0 : std::min({one[i - 1], two[i - 1], next[i - 1]}));
  std::swap(two, one); std::swap(one, next);  // two = one, one = next, next = the old two
  return one[t->rows - 1] / t->rows;
}
double Matcher::push(const Row& row) {
  std::vector<double> all;
  for (auto& t : takes) { double best = 1e9; for (auto& f : t) best = std::min(best, f.push(row)); all.push_back(best); }
  std::sort(all.begin(), all.end());
  return all.size() > 1 ? (all[0] + all[1]) / 2 : all[0];
}

bool Wake::push(const int16_t* piece) {
  double sum = 0;
  for (int i = 0; i < PIECE; i++) { const double v = piece[i] / 32768.0; sum += v * v; }
  const double level = std::sqrt(sum / PIECE);
  quiet = level > std::max(0.0022, floor * 1.4) ? 0 : quiet + 1;
  floor += (level - floor) * (level < floor ? 0.25 : 0.005);
  if (quiet >= STAYS) {
    listener.reset(); matcher.reset();
    before.emplace_back(piece, piece + PIECE);
    if (int(before.size()) > HELD) before.erase(before.begin());
    return false;
  }
  if (!listener) { listener = std::make_unique<Listener>(model); matcher = std::make_unique<Matcher>(takes); }
  bool heard = false;
  before.emplace_back(piece, piece + PIECE);
  for (const auto& p : before) for (const auto& row : listener->push(p.data(), PIECE)) if (matcher->push(row) <= limit) heard = true;
  before.clear();
  return heard;
}

}  // namespace wake
