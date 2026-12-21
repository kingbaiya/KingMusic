// Start the packaged nodejs-mobile runtime once with a fixed, app-private entry point.
#include <jni.h>

extern int node_start(int, char **) __asm__("_ZN4node5StartEiPPc");

JNIEXPORT jint JNICALL Java_app_kingmusic_player_Netease_startNode(
    JNIEnv *env, jclass cls, jstring script) {
  static char data[4096] = "node";
  char *args[] = {data, data + 5, 0};
  jsize len = (*env)->GetStringUTFLength(env, script);
  if (len < 1 || len >= sizeof(data)-5) return -1;
  (*env)->GetStringUTFRegion(env,script,0,(*env)->GetStringLength(env,script),args[1]);
  args[1][len] = 0;
  return node_start(2,args);
}
