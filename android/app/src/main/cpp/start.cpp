#include <jni.h>

#include <cstdio>
#include <string>
#include <vector>

namespace node {
int Start(int argc, char* argv[]);
}

/** Runs Node.js until it ends. It can only be started once per process. */
extern "C" JNIEXPORT jint JNICALL
Java_io_github_rokurou_1lmb_evenguard_Server_runNode(JNIEnv* env, jclass, jobjectArray arguments, jstring log) {
  const char* logPath = env->GetStringUTFChars(log, nullptr);
  freopen(logPath, "w", stdout);
  freopen(logPath, "a", stderr);
  env->ReleaseStringUTFChars(log, logPath);

  // Node.js needs all arguments in one piece of memory.
  std::string all;
  std::vector<size_t> starts;
  const jsize count = env->GetArrayLength(arguments);
  for (jsize i = 0; i < count; i++) {
    auto argument = static_cast<jstring>(env->GetObjectArrayElement(arguments, i));
    const char* text = env->GetStringUTFChars(argument, nullptr);
    starts.push_back(all.size());
    all.append(text).push_back('\0');
    env->ReleaseStringUTFChars(argument, text);
  }
  std::vector<char*> argv;
  for (size_t start : starts) argv.push_back(&all[start]);
  argv.push_back(nullptr);
  return node::Start(count, argv.data());
}
