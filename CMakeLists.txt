cmake_minimum_required(VERSION 3.5)

project(StepMania)

if(NOT EMSCRIPTEN)
  message(FATAL_ERROR "This port requires Emscripten. See README.md for the emcmake command.")
endif()

include(StepmaniaCore.cmake)

# The external libraries need to be included.
add_subdirectory(extern)

# The internal libraries and eventual executable to be used.
add_subdirectory(src)
