// ============================================================================
// Emscripten 绑定层：把 C++ 球形物理世界暴露为 WASM 导出函数，供 Vue/Three.js 调用。
// 若未安装 Emscripten，前端默认使用内置 JS 镜像物理（src/physics/wasmBridge.js），
// 接口签名与本文件完全一致，可无缝切换。
// ============================================================================
#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#else
#define EMSCRIPTEN_KEEPALIVE
#endif

#include "physics.h"
#include <vector>
#include <cstdlib>

using namespace lp;

static PhysicsWorld* g_world = nullptr;

extern "C" {

EMSCRIPTEN_KEEPALIVE
int world_create() {
    if (!g_world) g_world = new PhysicsWorld();
    return 0;
}

EMSCRIPTEN_KEEPALIVE
void world_set_planet(double cx, double cy, double cz, double radius, double gravity) {
    if (g_world) g_world->setPlanet(Vec3(cx, cy, cz), radius, gravity);
}

// 添加球体刚体，返回刚体索引
EMSCRIPTEN_KEEPALIVE
int body_add(double px, double py, double pz, double radius, double mass,
             double restitution, double friction, int tag) {
    if (!g_world) return -1;
    Body b;
    b.position = Vec3(px, py, pz);
    b.radius = radius;
    b.mass = mass;
    b.invMass = mass > 0 ? 1.0 / mass : 0.0;
    b.restitution = restitution;
    b.friction = friction;
    b.tag = tag;
    return g_world->addBody(b);
}

EMSCRIPTEN_KEEPALIVE
void body_impulse(int idx, double ix, double iy, double iz) {
    if (g_world) g_world->applyImpulse(idx, Vec3(ix, iy, iz));
}

EMSCRIPTEN_KEEPALIVE
void body_reset(int idx, double x, double y, double z) {
    if (g_world) g_world->resetBody(idx, Vec3(x, y, z));
}

EMSCRIPTEN_KEEPALIVE
void world_step(double dt) {
    if (g_world) g_world->step(dt);
}

EMSCRIPTEN_KEEPALIVE
void world_export(float* buf) {
    if (g_world) g_world->exportState(buf);
}

EMSCRIPTEN_KEEPALIVE
int world_count() {
    return g_world ? g_world->bodyCount() : 0;
}

EMSCRIPTEN_KEEPALIVE
double planet_height(double x, double y, double z) {
    return PhysicsWorld::surfaceHeight(Vec3(x, y, z));
}

}
