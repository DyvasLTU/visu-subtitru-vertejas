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
	"errors"
	"path/filepath"
	"unsafe"
)

// The Android app (packaging/android) loads the program as a library and shows its page.

var phoneLocale string

func goText(e *C.JNIEnv, s C.jstring) string {
	c := C.chars(e, s)
	defer C.release(e, s, c)
	return C.GoString(c)
}

//export Java_lt_dovilismalinauskas_srtvertejas_MainActivity_serve
func Java_lt_dovilismalinauskas_srtvertejas_MainActivity_serve(e *C.JNIEnv, _ C.jclass, dir, locale C.jstring) C.jstring {
	phoneLocale = goText(e, locale)
	_, addr, err := serve(filepath.Join(goText(e, dir), "SRT-Vertejas"), nil)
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

// The app does not update itself; the page offers the download page instead.
func packKind() string { return "" }

func installPack([]byte, string) error { return errors.New("not available") }
