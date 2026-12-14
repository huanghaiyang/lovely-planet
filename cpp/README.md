# C++ 物理引擎（lovely-physics）

纯 C++17 微型刚体引擎，编译为 WebAssembly 供前端调用。

## 能力
- 中心引力（指向球心）积分、半隐式欧拉、4 次子步进防穿透
- 球面碰撞：径向法线、法向回弹、切向库仑摩擦、接地判定
- 球-球碰撞：法向冲量求解 + 位置修正 + 库仑摩擦
- 接触休眠、冲量施加（点击抛出）、越界回出生点
- 状态批量导出为扁平浮点数组给渲染层

## 目录
- `physics.h / physics.cpp`：引擎本体（与平台无关，可原生单测）
- `bindings.cpp`：`extern "C"` 导出，Emscripten 绑定层
- `CMakeLists.txt`：原生静态库 + WASM 双构建

## 编译为 WASM（需要 Emscripten SDK）
```bash
emcmake cmake -S cpp -B cpp/build
cmake --build cpp/build --target lovely-physics
# 产物拷贝到 public/wasm/
```

## 未安装 emcc 时
前端 `src/physics/wasmBridge.js` 内置同接口的 JS 镜像实现，
会自动探测 `public/wasm/lovely-physics.wasm`：存在则走 C++ WASM，
缺失则回退镜像，玩法与调试不受影响。

## 地形一致性
`physics.cpp` 中的 `kBlobs` 球面色块参数与前端 `src/planet/sphereSurface.js`
的 `BLOBS` 必须保持一致，否则物理球面与视觉网格会错位。
