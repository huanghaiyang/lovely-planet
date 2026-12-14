// ============================================================================
// Lovely Planet · 球形星球刚体物理引擎（纯 C++17）
// 模型：中心引力（指向行星球心）+ 球面径向碰撞 + 球-球冲量求解。
// 能力：重力积分、子步进防穿透、法向回弹、库仑切向摩擦、接地判定、
//       接触休眠、冲量施加、越界回出生点、状态批量导出。
// 编译：Emscripten -> WebAssembly；也可原生单测。
// ============================================================================
#pragma once

#include <vector>
#include <array>
#include <cmath>
#include <cstdint>

namespace lp {

constexpr int MAX_BODIES = 256;

struct Vec3 {
    double x = 0, y = 0, z = 0;
    Vec3() = default;
    Vec3(double a, double b, double c) : x(a), y(b), z(c) {}

    Vec3 operator+(const Vec3& o) const { return {x + o.x, y + o.y, z + o.z}; }
    Vec3 operator-(const Vec3& o) const { return {x - o.x, y - o.y, z - o.z}; }
    Vec3 operator*(double s) const { return {x * s, y * s, z * s}; }
    Vec3& operator+=(const Vec3& o) { x += o.x; y += o.y; z += o.z; return *this; }
    Vec3& operator-=(const Vec3& o) { x -= o.x; y -= o.y; z -= o.z; return *this; }

    double dot(const Vec3& o) const { return x * o.x + y * o.y + z * o.z; }
    double norm() const { return std::sqrt(x * x + y * y + z * z); }
    Vec3 normalized() const {
        double n = norm();
        return n > 1e-9 ? *this * (1.0 / n) : Vec3(0, 1, 0);
    }
};

struct Body {
    Vec3 position;
    Vec3 velocity;
    Vec3 spawn;
    double radius = 0.3;
    double mass = 1.0;
    double invMass = 1.0;
    double restitution = 0.3;
    double friction = 0.6;
    bool   active = true;
    bool   grounded = false;
    int    sleepTicks = 0;
    int    tag = 0;
};

class PhysicsWorld {
public:
    PhysicsWorld();

    void setPlanet(const Vec3& center, double radius, double gravity);
    int  addBody(const Body& b);
    Body&       body(int i)       { return bodies[i]; }
    const Body& body(int i) const { return bodies[i]; }
    int  bodyCount() const { return count; }

    void applyImpulse(int i, const Vec3& impulse);
    void resetBody(int i, const Vec3& pos);
    void step(double dt);
    void exportState(float* out) const;

    // 球面隆起高度（与前端 sphereSurface.js 的 BLOBS 保持一致）
    static double surfaceHeight(const Vec3& dir);
    double surfaceRadius(const Vec3& dir) const;

private:
    void integrate(double dt);
    void collidePlanet();
    void collideBodies();
    void sleepCheck();

    std::vector<Body> bodies;
    Vec3 center{0, 0, 0};
    double planetRadius = 3.0;
    double gravity = 6.0;
    int count = 0;
};

} // namespace lp
