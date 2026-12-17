<script setup>
import { ref, onMounted, onUnmounted } from 'vue'
import { PlanetScene } from './planet/PlanetScene.js'

const canvasRef = ref(null)
const backendLabel = ref('加载物理引擎中…')
let scene = null

onMounted(async () => {
  scene = new PlanetScene(canvasRef.value)
  await scene.init()
  backendLabel.value = scene.physics.backend === 'cpp-wasm'
    ? '物理引擎：C++ WASM'
    : '物理引擎：JS 镜像（未检测到 WASM，可按 cpp/README.md 编译切换）'
  scene.start()
})

onUnmounted(() => scene?.dispose())
</script>

<template>
  <div class="planet-wrap">
    <canvas ref="canvasRef" class="planet-canvas"></canvas>
    <div class="hud">
      <span class="title">Lovely Planet</span>
      <span class="hint">右键拖动旋转 · 滚轮 / 双指缩放 · 风带掠过绒毛</span>
      <span class="backend">{{ backendLabel }}</span>
    </div>
  </div>
</template>

<style scoped>
.planet-wrap { position: relative; width: 100%; height: 100%; }
.planet-canvas { width: 100%; height: 100%; }
.hud {
  position: absolute; left: 20px; top: 18px;
  display: flex; flex-direction: column; gap: 6px;
  font-family: 'PingFang SC', 'Microsoft YaHei', sans-serif;
  color: #3a5a80; pointer-events: none;
}
.title { font-size: 20px; font-weight: 700; letter-spacing: 2px; }
.hint { font-size: 13px; opacity: 0.8; }
.backend { font-size: 12px; opacity: 0.6; }
</style>
