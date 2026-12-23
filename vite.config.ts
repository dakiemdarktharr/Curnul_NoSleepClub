import { defineConfig, type ViteDevServer, type PreviewServer } from "vite";
import handler from "./api/workspace";
function install(server: ViteDevServer | PreviewServer) {
  server.middlewares.use("/api/workspace", (req, res) => {
    void handler(req, res);
  });
}
export default defineConfig({
  plugins: [
    {
      name: "local-curnul-api",
      configureServer: install,
      configurePreviewServer: install,
    },
  ],
});
