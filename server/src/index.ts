import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import path from "path";
import { uploadRouter } from "@/routes/upload.routes";
import { processRouter } from "@/routes/process.routes";
import { cropRouter } from "@/routes/crop.routes";
import { gridRouter } from "@/routes/grid.routes";
import { downloadRouter } from "@/routes/download.routes";
import { errorHandler } from "@/middlewares/errorHandler";
import loggerMiddleware from "@/middlewares/loggerMiddleware";
import config from "./config";

const app = express();

const PORT = config.PORT || 3001;

// Logger
app.use(loggerMiddleware);

// Security & Middleware
app.use(
  helmet({
    crossOriginResourcePolicy: {
      policy: "cross-origin",
    },
  })
);
app.use(
  cors({
    origin: config.CLIENT_URL || "http://localhost:5173",
    credentials: true,
  })
);
app.use(
  express.json({
    limit: "50mb",
  })
);
app.use(
  express.urlencoded({
    extended: true,
    limit: "50mb",
  })
);

// Static uploads
app.use("/uploads", express.static(path.join(__dirname, "../uploads")));
app.use("/outputs", express.static(path.join(__dirname, "../outputs")));
app.use(express.static("public"));

// API Routes
app.use("/api/upload", uploadRouter);
app.use("/api/process", processRouter);
app.use("/api/crop", cropRouter);
app.use("/api/generate-grid", gridRouter);
app.use("/api/download", downloadRouter);

// Health check
app.get("/api/health", (_req, res) => {
  res.json({
    status: "ok",
    timestamp: new Date().toISOString(),
  });
});

// Error handler
app.use(errorHandler);

app.listen(PORT, () => {
  console.log(`🚀 Server running on http://localhost:${PORT}`);
  console.log(
    `📷 Remove.bg: ${config.REMOVE_BG_API_KEY ? "✓ Configured" : "✗ Missing"}`
  );
  console.log(
    `☁️  Cloudinary: ${config.CLOUDINARY_CLOUD_NAME ? "✓ Configured" : "✗ Missing"}`
  );
});

export default app;
