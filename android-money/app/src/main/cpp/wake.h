// "Hey Nidhi" outside the app: src/utils/wakeWord.ts (Listener, Matcher, Wake), the same steps and the same numbers. What is changed there has to be
// changed here; test/check.cpp compares the two (test/golden.bin is made by the TypeScript one).
#pragma once
#include <cstdint>
#include <cstddef>
#include <memory>
#include <vector>

namespace wake {

constexpr int WIDE = 96, HOP = 160, SIZE = 512, BANDS = 32, HALF = SIZE / 2 + 1, PIECE = 640;
using Row = std::vector<float>;

struct Layer { bool pool; int out, inn, kt, kf, n; std::vector<float> weights, bias; bool last; };
struct Model {
  std::vector<Layer> layers;
  float floor = 0;
  std::vector<float> window, mean;
  struct Band { int from; std::vector<float> weights; };
  std::vector<Band> bands;
  /** `ear.raw`, made by tools/make.mjs. False when it is not that. */
  bool read(const uint8_t* file, size_t size);
};

class Listener {
 public:
  explicit Listener(const Model& model) : model(model), held(model.layers.size()) {}
  /** The rows that became ready with these samples. */
  const std::vector<Row>& push(const int16_t* pcm, int count);
 private:
  const Model& model;
  std::vector<std::vector<Row>> held;
  float pcm[SIZE] = {};
  int filled = 0;
  float top = -100;
  std::vector<Row> rows;
  void moment();
  void through(size_t at, Row row, int bands);
};

struct Sound { int rows; std::vector<float> data; };
using Taught = std::vector<Sound>;

class Matcher {
 public:
  explicit Matcher(const std::vector<Taught>& takes);
  double push(const Row& row);
 private:
  struct Follow { const Sound* t; std::vector<double> one, two, next; double push(const Row& row); };
  std::vector<std::vector<Follow>> takes;
};

class Wake {
 public:
  Wake(const Model& model, std::vector<Taught> takes, double limit) : model(model), takes(std::move(takes)), limit(limit) {}
  /** 40 ms of the microphone (PIECE samples). True: that was the name. */
  bool push(const int16_t* piece);
 private:
  static constexpr int HELD = 13, STAYS = 16;
  const Model& model;
  std::vector<Taught> takes;
  double limit, floor = 0.004;
  int quiet = STAYS;
  std::vector<std::vector<int16_t>> before;
  std::unique_ptr<Listener> listener;
  std::unique_ptr<Matcher> matcher;
};

}  // namespace wake
