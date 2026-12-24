// The phone's ear against the app's own (src/utils/wakeWord.ts): the same sound in, the same rows and the same moments out.
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <iterator>
#include "../app/src/main/cpp/wake.h"

static std::vector<uint8_t> file(const char* name) { std::ifstream f(name, std::ios::binary); return {std::istreambuf_iterator<char>(f), {}}; }
int main(int argc, char** argv) {
  if (argc < 3) return 2;
  const auto raw = file(argv[1]), golden = file(argv[2]);
  wake::Model model;
  if (!model.read(raw.data(), raw.size())) { puts("ear.raw cannot be read"); return 1; }
  wake::Model broken;
  if (broken.read(raw.data(), raw.size() / 2)) { puts("half a file was taken"); return 1; }
  const uint8_t* at = golden.data();
  auto i32 = [&] { int32_t v; std::memcpy(&v, at, 4); at += 4; return v; };
  auto f32 = [&](size_t n) { std::vector<float> v(n); std::memcpy(v.data(), at, n * 4); at += n * 4; return v; };
  const int pieces = i32(), rows = i32(), templates = i32(), perTake = i32();
  const float limit = f32(1)[0];
  std::vector<int16_t> pcm(size_t(pieces) * wake::PIECE);
  std::memcpy(pcm.data(), at, pcm.size() * 2); at += pcm.size() * 2;
  const auto want = f32(size_t(rows) * wake::WIDE), near = f32(rows);
  std::vector<wake::Taught> takes;
  for (int i = 0; i < templates; i++) { const int n = i32(); if (i % perTake == 0) takes.emplace_back(); takes.back().push_back({n, f32(size_t(n) * wake::WIDE)}); }
  std::vector<uint8_t> heard(at, at + pieces);

  wake::Listener listener(model);
  wake::Matcher matcher(takes);
  double worst = 0, apart = 0;
  int r = 0;
  const auto t0 = std::chrono::steady_clock::now();
  for (int p = 0; p < pieces; p++) for (const auto& row : listener.push(&pcm[size_t(p) * wake::PIECE], wake::PIECE)) {
    if (r >= rows) { puts("too many rows"); return 1; }
    for (int i = 0; i < wake::WIDE; i++) worst = std::max(worst, std::fabs(double(row[i]) - want[size_t(r) * wake::WIDE + i]));
    apart = std::max(apart, std::fabs(matcher.push(row) - near[r]));
    r++;
  }
  const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
  wake::Wake ear(model, takes, limit);
  int odd = 0, yes = 0;
  for (int p = 0; p < pieces; p++) { const bool h = ear.push(&pcm[size_t(p) * wake::PIECE]); yes += h; odd += h != (heard[p] != 0); }
  printf("rows %d of %d, worst number %.5f, worst distance %.5f, heard %d pieces, different %d, %.1f ms for a second of sound\n", r, rows, worst, apart, yes, odd, ms / (pieces * 0.04));
  return r == rows && worst < 0.01 && apart < 0.01 && odd == 0 && yes > 0 ? 0 : 1;
}
