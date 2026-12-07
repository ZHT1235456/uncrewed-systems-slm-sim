import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  base: './',
  server: { host: '127.0.0.1', port: 1420, strictPort: true,
    watch: { ignored: ['**/src-tauri/target/**', '**/experiments/**', '**/.local/**', '**/ml/runs/**'] } },
  optimizeDeps: { include: ['onnxruntime-web/wasm', 'three/addons/controls/OrbitControls.js',
    'three/addons/loaders/HDRLoader.js', 'three/addons/utils/BufferGeometryUtils.js',
    'three/addons/geometries/RoundedBoxGeometry.js', 'three/addons/objects/Reflector.js', 'three/addons/lines/Line2.js',
    'three/addons/lines/LineGeometry.js', 'three/addons/lines/LineMaterial.js'] },
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 680, rollupOptions: { output: { manualChunks(id) {
    if (id.includes('/node_modules/three/')) return 'three';
  } } } },
});
