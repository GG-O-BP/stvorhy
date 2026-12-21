cmake_minimum_required(VERSION 3.22.1)
project(capture LANGUAGES CXX)
find_package(oboe REQUIRED CONFIG)
add_library(stvorhy_capture SHARED capture.cpp)
target_compile_features(stvorhy_capture PRIVATE cxx_std_17)
target_link_libraries(stvorhy_capture PRIVATE oboe::oboe)
# NDK 27 still defaults to 4 KiB pages for newly linked libraries.
target_link_options(stvorhy_capture PRIVATE "-Wl,-z,max-page-size=16384")
