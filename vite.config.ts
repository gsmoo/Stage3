import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  server: {
    watch: {
      ignored: ["**/src-tauri/target/**", "**/.stage3/**"],
    },
  },
  optimizeDeps: {
    exclude: ["mind-ar", "mind-ar/dist/mindar-image-three.prod.js"],
  },
  plugins: [
    react(),
    {
      name: "mindar-modern-three-compatibility",
      transform(code, id) {
        if (!id.includes("mindar-image-three.prod.js")) return null;
        return code
          .replace("sRGBEncoding as Si", "SRGBColorSpace as Si")
          .replace("this.renderer.outputEncoding = Si", "this.renderer.outputColorSpace = Si");
      },
    },
  ],
});
