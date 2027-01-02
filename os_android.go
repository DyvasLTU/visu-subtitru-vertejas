package main

/*
#include <jni.h>
#include <stdlib.h>
static const char *chars(JNIEnv *e, jstring s) { return (*e)->GetStringUTFChars(e, s, 0); }
static void release(JNIEnv *e, jstring s, const char *c) { (*e)->ReleaseStringUTFChars(e, s, c); }
static jstring text(JNIEnv *e, const char *c) { return (*e)->NewStringUTF(e, c); }
*/
import "C"

import (
	"os"
	"path/filepath"
	"unsafe"
)

// The Android app (packaging/android) loads the program as a library and shows its page.

var phoneLocale, phoneDir string

func goText(e *C.JNIEnv, s C.jstring) string {
	c := C.chars(e, s)
	defer C.release(e, s, c)
	return C.GoString(c)
}

//export Java_lt_dovilismalinauskas_srtvertejas_MainActivity_serve
func Java_lt_dovilismalinauskas_srtvertejas_MainActivity_serve(e *C.JNIEnv, _ C.jclass, dir, locale C.jstring) C.jstring {
	phoneLocale = goText(e, locale)
	phoneDir = goText(e, dir)
	os.Remove(filepath.Join(phoneDir, "update.apk")) // left by the last update
	_, addr, err := serve(filepath.Join(phoneDir, "SRT-Vertejas"), nil)
	if err != nil {
		addr = ""
	}
	c := C.CString(addr)
	defer C.free(unsafe.Pointer(c))
	return C.text(e, c)
}

func systemLocale() (locale, region string) { return phoneLocale, "" }

func browsers() []string { return nil }

func openURL(string) {} // the page asks the app itself

// packKind is the end of the name of the installer that updates this installation.
func packKind() string { return ".apk" }

// installPack leaves the new app where MainActivity gives it to the system, which asks the user once more.
func installPack(pack []byte, _ string) error {
	return os.WriteFile(filepath.Join(phoneDir, "update.apk"), pack, 0o600)
}
