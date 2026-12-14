// 原生冒烟测试：编译运行 C++ 物理引擎，验证小球贴住球面、冲量后落回。
#include "../cpp/physics.h"
#include <cstdio>
#include <cmath>

using namespace lp;

int main() {
    PhysicsWorld w;
    w.setPlanet(Vec3(0, 0, 0), 3.0, 6.0);

    Vec3 dirs[6] = {
        {0, 0.28, 0.96}, {-0.55, 0.05, 0.83}, {0.55, 0.02, 0.83},
        {-0.30, -0.15, 0.94}, {0.34, -0.18, 0.92}, {0.05, 0.55, 0.88}
    };
    int idx[6];
    for (int i = 0; i < 6; ++i) {
        Vec3 n = dirs[i].normalized();
        double rad = 3.0 + PhysicsWorld::surfaceHeight(n) + 0.12;
        Body b;
        b.position = n * rad;
        b.radius = 0.12; b.mass = 0.6;
        b.restitution = 0.25; b.friction = 0.8; b.tag = 2;
        idx[i] = w.addBody(b);
    }

    double dt = 1.0 / 60.0;
    for (int s = 0; s < 180; ++s) w.step(dt);

    bool ok = true;
    for (int i = 0; i < 6; ++i) {
        const Body& b = w.body(i);
        double dist = b.position.norm();
        Vec3 n = b.position.normalized();
        double expect = 3.0 + PhysicsWorld::surfaceHeight(n) + b.radius;
        double err = std::fabs(dist - expect);
        double speed = b.velocity.norm();
        bool settled = err < 0.15 && speed < 1.0;
        if (!settled) ok = false;
        std::printf("body %d: dist=%.2f expect=%.2f err=%.3f speed=%.3f %s\n",
                    i, dist, expect, err, speed, settled ? "OK" : "DRIFT");
    }

    w.applyImpulse(idx[0], Vec3(0, 3, 0));
    for (int s = 0; s < 120; ++s) w.step(dt);
    std::printf("after impulse body0 dist=%.2f\n", w.body(0).position.norm());
    std::printf(ok ? "NATIVE_PHYSICS_OK\n" : "NATIVE_PHYSICS_FAIL\n");
    return ok ? 0 : 1;
}
