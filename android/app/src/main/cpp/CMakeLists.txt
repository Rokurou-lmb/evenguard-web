cmake_minimum_required(VERSION 3.22)
project(evenguard CXX)

add_library(node SHARED IMPORTED)
set_target_properties(node PROPERTIES IMPORTED_LOCATION ${NODE_DIR}/${ANDROID_ABI}/libnode.so)

add_library(evenguard SHARED start.cpp)
target_link_libraries(evenguard node)
