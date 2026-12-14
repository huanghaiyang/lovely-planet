# Lovely Planet · 球形迷你星球

极简治愈系 3D 球形星球：**Vue 3 + Three.js** 渲染，**C++ 刚体物理引擎**（中心引力 + 球面碰撞）编译为 WebAssembly 驱动交互。

## 画面
- 完整球形星球：球面高斯色块隆起成蓝 / 紫 / 草绿绒面山丘
- 中央发光圆润小幽灵（奶白柔光、豆豆眼、粉腮红）沿球面法线贴附、呼吸漂浮
- 粉白雏菊、柠檬黄小花、圆绒绿灌木沿球面法线生长
- 表面密集短绒毛轮廓（沿球面法线的短线簇 + 顶点色过渡）
- 星球缓慢自转；配色：天蓝、亮蓝、青草绿、浅粉、奶白、柠檬黄

## 技术栈
| 层 | 技术 | 位置 |
| --- | --- | --- |
| 前端框架 | Vue 3 + Vite 5 | `src/` |
| 渲染 | Three.js 0.169 | `src/planet/` |
| 物理引擎 | 纯 C++17，Emscripten → WASM | `cpp/` |
| 桥接 | WASM 优先，缺失时回退同接口 JS 镜像 | `src/physics/wasmBridge.js` |
| 球面模型 | 半径 / 隆起 / 配色 / 贴附朝向，物理与渲染共用 | `src/planet/sphereSurface.js` |

## 运行
```bash
npm install
npm run dev       # 开发服务器（端口占用自动顺延）
npm run build      # 生产构建到 dist/
npm run preview    # 预览构建产物
npm run phycheck   # 无头跑物理：验证小球贴住球面、冲量后落回
```

## 物理引擎（C++，球形中心引力模型）
- **中心引力**：加速度始终指向行星球心，而非固定向下
- 半隐式欧拉积分 + 4 次子步进防穿透
- **球面碰撞**：径向法线（位置方向）、法向回弹、切向库仑摩擦、接地判定
- 球-球碰撞：法向冲量求解、位置按质量权重分摊、库仑切向摩擦
- 接触休眠、瞬时冲量（点击沿法线 + 切向抛出）、越界回出生点
- 状态批量导出为扁平浮点数组（位置 / 速度 / 半径 / 激活）给渲染层

### 编译为 WASM（可选）
本机未装 Emscripten 时，前端自动使用内置 JS 镜像物理，接口与行为一致。
```bash
# 需要 Emscripten SDK（emcmake）
emcmake cmake -S cpp -B cpp/build
cmake --build cpp/build --target lovely-physics
# 把产物拷贝到 public/wasm/，桥接层检测到后自动切换到 C++ WASM
```

## 目录
```
lovely-planet/
├── cpp/                         # C++ 物理引擎 + Emscripten 绑定
│   ├── physics.h / physics.cpp # 中心引力 + 球面/球-球碰撞求解
│   ├── bindings.cpp             # extern "C" 导出
│   └── CMakeLists.txt
├── scripts/phycheck.mjs         # 无头物理自检脚本
├── public/wasm/                  # WASM 产物放置目录（编译后生成）
├── src/
│   ├── main.js
│   ├── LovelyPlanet.vue          # 页面壳 + HUD
│   ├── physics/wasmBridge.js      # WASM/JS 镜像双后端桥接
│   └── planet/
│       ├── PlanetScene.js        # 场景组装、渲染循环、点击拾取、物理同步、自转
│       ├── sphereSurface.js       # 球面半径/隆起/配色/贴附朝向（物理渲染共用）
│       ├── Ghost.js              # 发光小幽灵
│       ├── Flower.js              # 雏菊 / 灌木
│       └── fuzzy/planetSphere.js # 球形网格 + 表面绒毛
├── index.html
└── vite.config.js
```

## 交互
- 点击彩色小绒球：沿球面法线向外 + 随机切向抛出，受中心引力落回球面
- 星球缓慢自转；装饰随星球组一起转动

## 一致性约定
球面色块山丘参数在三处必须保持一致：`cpp/physics.cpp`（`kBlobs`）、`src/planet/sphereSurface.js`（`BLOBS`）。修改地形时同步两处。

## 已知限制 / 后续可扩展
- 当前默认运行 JS 镜像物理；编译 C++ WASM 后切换为原生引擎
- 绒毛为线条簇模拟，更密绒面可换毛发 shader / 实例化线段
- 刚体目前为球体线性动力学，未建模自旋转动惯量与滚动角速度
- 未做轨道相机拖拽、音效与移动端触控适配
