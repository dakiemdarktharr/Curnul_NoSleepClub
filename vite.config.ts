import { defineConfig, type ViteDevServer, type PreviewServer } from "vite";
import organizationHandler from "./api/organization/[action]";
import handler from "./api/workspace";
function install(server: ViteDevServer | PreviewServer) {
  server.middlewares.use("/api/organization", (req, res) => {
    const action = req.url?.split("?")[0].slice(1);
    void organizationHandler(req, res, action);
  });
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
