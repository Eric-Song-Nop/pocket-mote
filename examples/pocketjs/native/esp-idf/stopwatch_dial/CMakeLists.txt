idf_component_register(
    SRCS "src/stopwatch_dial_plugin.c"
    INCLUDE_DIRS "include"
    REQUIRES m5_bsp_stopwatch pocket_guest_quickjs
    PRIV_REQUIRES esp_driver_gpio esp_timer
)
m5_strict_warnings(${COMPONENT_LIB})
