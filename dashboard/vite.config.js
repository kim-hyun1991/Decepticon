import build from "@hono/vite-build/cloudflare-pages";
export default { plugins: [build({ entry: "src/index.js" })] };
