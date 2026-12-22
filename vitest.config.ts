import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: {
      "@": path.resolve("src"),
      // Fuera de Next.js ese paquete siempre falla, y las pruebas ya corren en el servidor.
      "server-only": path.resolve("tests/vacio.ts"),
    } },
  test: { include: ["tests/**/*.test.ts"] },
});
