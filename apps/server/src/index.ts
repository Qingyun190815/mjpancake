import { createApp } from "./app.js";

const port = Number.parseInt(process.env.PORT ?? "4310", 10);
const app = createApp();
const server = app.listen(port, "0.0.0.0", () => {
  console.log(`MJPancake Web server listening on http://localhost:${port}`);
});

const shutdown = () => server.close(() => process.exit(0));
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
