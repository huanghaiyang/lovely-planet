cmake_minimum_required(VERSION 3.16)
project(lovely_physics CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# 原生构建（供单元测试 / 调试）
add_library(lovely-physics STATIC physics.cpp bindings.cpp)
target_include_directories(lovely-physics PUBLIC ${CMAKE_CURRENT_SOURCE_DIR})

# Emscripten WASM 构建：
# emcmake cmake -S cpp -B cpp/build && cmake --build cpp/build
# 产物 public/wasm/lovely-physics.wasm + .js 由 emcc 链接生成。
if(EMSCRIPTEN)
  add_executable(lovely-physics wasm-entry.cpp)
  target_sources(lovely-physics PRIVATE physics.cpp bindings.cpp)
  set_target_properties(lovely-physics PROPERTIES
    SUFFIX ".js"
    LINK_FLAGS "-s EXPORTED_FUNCTIONS=_world_create,_world_set_planet,_body_add,_body_impulse,_body_reset,_world_step,_world_export,_world_count,_planet_height -s EXPORTED_RUNTIME_METHODS=[] -s ALLOW_MEMORY_GROWTH=1")
endif()
