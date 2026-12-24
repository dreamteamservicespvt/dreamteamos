#include <jni.h>
#include "wake.h"

namespace {
struct Ear { wake::Model model; std::unique_ptr<wake::Wake> wake; };
}

/** `rows`: the rows of each template; `data`: their numbers one after the other; `sizes`: how many templates each take has. 0 = could not be made. */
extern "C" JNIEXPORT jlong JNICALL Java_app_vercel_dtsmoney_Ear_make(JNIEnv* env, jclass, jbyteArray file, jintArray rows, jfloatArray data, jintArray sizes, jdouble limit) {
  auto ear = std::make_unique<Ear>();
  std::vector<uint8_t> raw(env->GetArrayLength(file));
  env->GetByteArrayRegion(file, 0, jsize(raw.size()), reinterpret_cast<jbyte*>(raw.data()));
  std::vector<jint> many(env->GetArrayLength(rows));
  env->GetIntArrayRegion(rows, 0, jsize(many.size()), many.data());
  std::vector<float> all(env->GetArrayLength(data));
  env->GetFloatArrayRegion(data, 0, jsize(all.size()), all.data());
  std::vector<jint> each(env->GetArrayLength(sizes));
  env->GetIntArrayRegion(sizes, 0, jsize(each.size()), each.data());
  if (!ear->model.read(raw.data(), raw.size()) || each.empty()) return 0;
  std::vector<wake::Taught> takes;
  size_t at = 0, i = 0;
  for (const jint size : each) {
    if (size < 1 || size_t(size) > many.size() - i) return 0;
    takes.emplace_back();
    for (jint k = 0; k < size; k++, i++) {
      const size_t n = many[i] > 0 ? size_t(many[i]) * wake::WIDE : 0;
      if (n == 0 || n > all.size() - at) return 0;
      takes.back().push_back({many[i], std::vector<float>(all.begin() + at, all.begin() + at + n)});
      at += n;
    }
  }
  ear->wake = std::make_unique<wake::Wake>(ear->model, std::move(takes), limit);
  return reinterpret_cast<jlong>(ear.release());
}
extern "C" JNIEXPORT jboolean JNICALL Java_app_vercel_dtsmoney_Ear_push(JNIEnv* env, jclass, jlong ear, jshortArray piece) {
  jshort pcm[wake::PIECE];
  env->GetShortArrayRegion(piece, 0, wake::PIECE, pcm);
  if (env->ExceptionCheck()) return JNI_FALSE;
  return reinterpret_cast<Ear*>(ear)->wake->push(pcm) ? JNI_TRUE : JNI_FALSE;
}
extern "C" JNIEXPORT void JNICALL Java_app_vercel_dtsmoney_Ear_free(JNIEnv*, jclass, jlong ear) { delete reinterpret_cast<Ear*>(ear); }
