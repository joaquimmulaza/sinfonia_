import { createHash } from "crypto"
import fs from "fs"
import path from "path"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

// Puts a hash of the built files in the service worker's version. Browsers only see a new worker when
// its bytes change, so without this a deploy would go unnoticed until someone bumped the number.
export function stampServiceWorker() {
  let outDir = ""
  return {
    name: "stamp-service-worker",
    apply: "build",
    configResolved(config) { outDir = path.resolve(config.root, config.build.outDir) },
    writeBundle(_, bundle) {
      const file = path.join(outDir, "sw.js")
      if (!fs.existsSync(file)) return
      const hash = createHash("sha256").update(Object.keys(bundle).sort().join("\n")).digest("hex").slice(0, 8)
      const source = fs.readFileSync(file, "utf8")
      const stamped = source.replace(/const VERSION = '([^']+)'/, `const VERSION = '$1-${hash}'`)
      if (stamped === source) throw new Error("sw.js has no VERSION to stamp")
      fs.writeFileSync(file, stamped)
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), stampServiceWorker()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return undefined
          if (id.includes("/framer-motion/") || id.includes("/motion-dom/") || id.includes("/motion-utils/")) return "motion"
          return undefined
        },
      },
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: './src/test/setup.js',
  },
})
