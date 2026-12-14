#include "physics.h"
#include <cmath>
#include <algorithm>

namespace lp {

// ---------------------------------------------------------------------------
// 球面色块山丘：方向、隆起高度、角宽。必须与 sphereSurface.js 的 BLOBS 一致。
// ---------------------------------------------------------------------------
struct Blob { Vec3 dir; double h; double spread; };

static const Blob kBlobs[] = {
    {{-0.72,  0.08,  0.69}, 0.42, 0.28},
    {{ 0.72,  0.14,  0.68}, 0.44, 0.28},
    {{-0.28, -0.42,  0.86}, 0.12, 0.20},
    {{ 0.30, -0.44,  0.85}, 0.12, 0.20}
};

double PhysicsWorld::surfaceHeight(const Vec3& dir) {
    Vec3 d = dir.normalized();
    double h = 0;
    for (const auto& b : kBlobs) {
        double dot = d.dot(b.dir.normalized());
        double w = std::exp((dot - 1.0) / b.spread);
        h += b.h * w;
    }
    return std::min(std::max(h, 0.0), 0.46);
}

double PhysicsWorld::surfaceRadius(const Vec3& dir) const {
    return planetRadius + surfaceHeight(dir);
}

// ---------------------------------------------------------------------------
PhysicsWorld::PhysicsWorld() {
    bodies.reserve(MAX_BODIES);
}

void PhysicsWorld::setPlanet(const Vec3& c, double radius, double g) {
    center = c;
    planetRadius = radius;
    gravity = g;
}

int PhysicsWorld::addBody(const Body& b) {
    if (count >= MAX_BODIES) return -1;
    bodies.push_back(b);
    bodies[count].invMass = b.mass > 0 ? 1.0 / b.mass : 0.0;
    bodies[count].spawn = b.position;
    return count++;
}

void PhysicsWorld::applyImpulse(int i, const Vec3& impulse) {
    if (i < 0 || i >= count) return;
    Body& b = bodies[i];
    if (b.invMass > 0) b.velocity += impulse * b.invMass;
    b.sleepTicks = 0;
}

void PhysicsWorld::resetBody(int i, const Vec3& pos) {
    if (i < 0 || i >= count) return;
    Body& b = bodies[i];
    b.position = pos;
    b.velocity = Vec3();
}

void PhysicsWorld::integrate(double dt) {
    for (auto& b : bodies) {
        if (b.invMass == 0) continue;
        // 指向球心的引力
        Vec3 toCenter = center - b.position;
        double d = toCenter.norm();
        if (d < 1e-9) continue;
        Vec3 g = toCenter * (gravity / d);
        b.velocity += g * dt;
        b.position += b.velocity * dt;
    }
}

void PhysicsWorld::collidePlanet() {
    for (auto& b : bodies) {
        if (b.invMass == 0) continue;
        Vec3 rel = b.position - center;
        double d = rel.norm();
        if (d < 1e-9) continue;
        Vec3 n = rel * (1.0 / d);
        double limit = surfaceRadius(n) + b.radius;
        b.grounded = false;

        if (d < limit) {
            double pen = limit - d;
            b.position += n * pen;

            double vn = b.velocity.dot(n);
            if (vn < 0.0) {
                // 法向回弹
                double jn = -(1.0 + b.restitution) * vn;
                b.velocity += n * (jn * b.invMass);
                // 切向摩擦
                Vec3 vTan = b.velocity - n * b.velocity.dot(n);
                double damp = std::max(0.0, 1.0 - b.friction * 0.08);
                b.velocity = n * b.velocity.dot(n) + vTan * damp;
            }
            b.grounded = true;
        }
    }
}

void PhysicsWorld::collideBodies() {
    for (int i = 0; i < count; ++i) {
        for (int j = i + 1; j < count; ++j) {
            Body& A = bodies[i];
            Body& B = bodies[j];
            if (A.invMass == 0 || B.invMass == 0) continue;

            Vec3 d = B.position - A.position;
            double dist = d.norm();
            double rSum = A.radius + B.radius;
            if (dist >= rSum || dist < 1e-9) continue;

            Vec3 n = d * (1.0 / dist);
            double pen = rSum - dist;
            double totalInv = A.invMass + B.invMass;
            if (totalInv <= 0) continue;

            Vec3 corr = n * (pen / totalInv);
            A.position -= corr * A.invMass;
            B.position += corr * B.invMass;

            Vec3 relVel = B.velocity - A.velocity;
            double vn = relVel.dot(n);
            if (vn > 0) continue;

            double e = std::min(A.restitution, B.restitution);
            double jn = -(1.0 + e) * vn / totalInv;
            Vec3 nImp = n * jn;
            A.velocity -= nImp * A.invMass;
            B.velocity += nImp * B.invMass;

            // 库仑切向摩擦冲量
            Vec3 vt = relVel - n * relVel.dot(n);
            double vtLen = vt.norm();
            if (vtLen > 1e-6) {
                Vec3 t = vt * (1.0 / vtLen);
                double mu = std::min(A.friction, B.friction);
                double jt = std::clamp(-vtLen / totalInv, -mu * jn, mu * jn);
                Vec3 fImp = t * jt;
                A.velocity -= fImp * A.invMass;
                B.velocity += fImp * B.invMass;
            }
        }
    }
}

void PhysicsWorld::sleepCheck() {
    for (auto& b : bodies) {
        if (b.invMass == 0) continue;
        double v2 = b.velocity.dot(b.velocity);
        if (v2 < 0.004 && b.grounded) {
            if (++b.sleepTicks > 40) b.velocity = Vec3();
        } else {
            b.sleepTicks = 0;
        }
    }
}

void PhysicsWorld::step(double dt) {
    const int sub = 4;
    double h = dt / sub;
    for (int s = 0; s < sub; ++s) {
        integrate(h);
        collidePlanet();
        collideBodies();
    }
    sleepCheck();
}

void PhysicsWorld::exportState(float* out) const {
    for (int i = 0; i < count; ++i) {
        const Body& b = bodies[i];
        size_t o = (size_t)i * 8;
        out[o + 0] = (float)b.position.x;
        out[o + 1] = (float)b.position.y;
        out[o + 2] = (float)b.position.z;
        out[o + 3] = (float)b.velocity.x;
        out[o + 4] = (float)b.velocity.y;
        out[o + 5] = (float)b.velocity.z;
        out[o + 6] = (float)b.radius;
        out[o + 7] = b.active ? 1.0f : 0.0f;
    }
}

} // namespace lp
