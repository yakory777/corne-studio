if(CONFIG_CORNE_TOOL)
  target_sources(app PRIVATE src/proto.c)
  target_sources_ifdef(CONFIG_CORNE_TOOL_DISPLAY app PRIVATE src/screen.c)
endif()

if(CONFIG_ZMK_SPLIT AND CONFIG_ZMK_RGB_UNDERGLOW AND CONFIG_BT)
  target_sources(app PRIVATE src/split_rgb.c)
endif()
