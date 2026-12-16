cmake_minimum_required(VERSION 3.22)
set(IDF_TARGET esp32s3)
include($ENV{IDF_PATH}/tools/cmake/project.cmake)
get_filename_component(pocket_components "$ENV{POCKETJS_ROOT}/platforms/esp-idf" ABSOLUTE)
list(APPEND EXTRA_COMPONENT_DIRS
    "$ENV{M5STACK_ROOT}/platforms/esp-idf/m5_bsp_stopwatch"
    "${pocket_components}/pocket_runtime"
    "${pocket_components}/pocket_display_esp_lcd"
    "${pocket_components}/pocket_input_touch"
    "${pocket_components}/pocket_guest_quickjs")
set(POCKETJS_RUST_FROM_SOURCE ON CACHE BOOL "Build PocketJS for Xtensa")
if(EXISTS "$ENV{HOME}/.rustup/toolchains/esp/bin/cargo")
    set(POCKETJS_CARGO "$ENV{HOME}/.rustup/toolchains/esp/bin/cargo" CACHE FILEPATH "Xtensa cargo")
endif()
# IDF records the path to the external PocketJS checkout in the lock file.
idf_build_set_property(DEPENDENCIES_LOCK "${POCKET_GENERATED}/dependencies.lock")
idf_build_set_property(MINIMAL_BUILD ON)
project(mote_stopwatch)
