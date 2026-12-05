import { defineConfig } from "vite";
import { resolve } from "node:path";

export default defineConfig({
    root: "src",

    server: {
        host: "127.0.0.1",
        port: 1420,
        strictPort: true,
    },

    build: {
        outDir: "../dist",
        emptyOutDir: true,
    },

    resolve: {
        alias: {
            "@": resolve(__dirname, "src"),
        },
    },
});