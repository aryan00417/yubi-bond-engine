import { createServer } from "./app.js";

const port = Number(process.env.PORT ?? 3000);
createServer().listen(port, () => console.log(`Bond engine API listening on http://localhost:${port}  (try GET /api/health)`));
