get_filename_component(mote "${CMAKE_CURRENT_LIST_DIR}/../../../../../runtime" ABSOLUTE)
set(adapter "${mote}/pocketjs")

idf_component_register(
    SRCS "src/mote_plugin.c"
         "${adapter}/bridge.c"
         "${mote}/scene.c"
         "${mote}/actors.c"
         "${mote}/raster.c"
         "${mote}/asset.c"
    INCLUDE_DIRS "include"
    PRIV_INCLUDE_DIRS "${mote}" "${adapter}"
    REQUIRES pocket_runtime
    PRIV_REQUIRES pocket_guest_quickjs esp_timer
)
target_compile_definitions(${COMPONENT_LIB} PRIVATE MOTE_LIBRARY MOTE_SIZE=256)
if(CONFIG_MOTE_MAX_POINTS AND CONFIG_MOTE_MAX_CELLS)
    target_compile_definitions(${COMPONENT_LIB} PRIVATE
        MAX_POINTS=${CONFIG_MOTE_MAX_POINTS} MAX_CELLS=${CONFIG_MOTE_MAX_CELLS})
endif()
target_compile_options(${COMPONENT_LIB} PRIVATE -O3 -fno-math-errno -fno-trapping-math)
# Inline fminf/fmaxf in the hot raster and skinning loops on Xtensa while
# keeping strict IEEE checks in asset.c and the JS bridge.
set_source_files_properties(
    "${mote}/scene.c" "${mote}/actors.c" "${mote}/raster.c"
    PROPERTIES COMPILE_OPTIONS "-ffinite-math-only;-fno-signed-zeros"
)
