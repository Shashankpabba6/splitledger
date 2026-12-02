import { createApp } from "./app.js";
import { openDb } from "./db.js";

const port = Number(process.env.PORT ?? 4000);
if (!process.env.JWT_SECRET) {
  console.error("JWT_SECRET must be set");
  process.exit(1);
}

const db = openDb(process.env.DATABASE_PATH ?? "data/splitledger.db");
const server = createApp(db).listen(port, () => console.log(`splitledger api listening on :${port}`));

const shutdown = () => {
  server.close(() => {
    db.close();
    process.exit(0);
  });
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
