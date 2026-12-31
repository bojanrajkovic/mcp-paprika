// The Swift getter isn't visible to Objective-C, so generate.swift looks up a pointer to it.
// Swift code can't call that pointer with `self` in the register that the getter reads, so
// this C function makes the call.
#include "shim.h"
typedef void *(*swift_self_getter)(void *selfObj __attribute__((swift_context)))
    __attribute__((swiftcall));
void *call_swift_self_getter(void *fn, void *selfObj) {
    swift_self_getter g = (swift_self_getter)fn;
    return g(selfObj);
}
