import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import { requireAuth } from "./auth.js";
import type { DB } from "./db.js";
import { errorHandler } from "./errors.js";
import { authRoutes } from "./routes/auth.js";
import { expenseRoutes } from "./routes/expenses.js";
import { exportRoutes } from "./routes/export.js";
import { groupRoutes } from "./routes/groups.js";
import { settlementRoutes } from "./routes/settlements.js";

// express 4 doesn't forward rejected promises / sync throws from nested routers on its own
// for async handlers, so wrap every route handler once here.
type Handler = (req: Request, res: Response, next: NextFunction) => unknown;
function safe(router: express.Router): express.Router {
  for (const layer of router.stack as { route?: { stack: { handle: Handler }[] } }[]) {
    for (const l of layer.route?.stack ?? []) {
      const fn = l.handle;
      l.handle = (req, res, next) => {
        try {
          const out = fn(req, res, next);
          if (out instanceof Promise) out.catch(next);
        } catch (e) {
          next(e);
        }
      };
    }
  }
  return router;
}

export function createApp(db: DB) {
  const app = express();
  app.disable("x-powered-by");
  app.use(helmet());
  app.use(cors({ origin: process.env.CORS_ORIGIN?.split(",") ?? true }));
  app.use(express.json({ limit: "100kb" }));

  app.get("/api/health", (_req, res) => {
    db.prepare("SELECT 1").get();
    res.json({ status: "ok" });
  });

  app.use("/api/auth", safe(authRoutes(db)));
  app.use("/api/groups", requireAuth, safe(groupRoutes(db)));
  app.use("/api/groups/:groupId/expenses", requireAuth, safe(expenseRoutes(db)));
  app.use("/api/groups/:groupId/settlements", requireAuth, safe(settlementRoutes(db)));
  app.use("/api/groups/:groupId/export", requireAuth, safe(exportRoutes(db)));

  app.use("/api", (_req, res) => res.status(404).json({ error: "not found" }));
  app.use(errorHandler);
  return app;
}
