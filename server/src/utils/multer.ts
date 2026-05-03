import multer from "multer";
import path from "node:path";
import { v4 as uuidv4 } from "uuid";

// Multer config — store to disk with UUID filename
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, "./public/uploads"),

  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${uuidv4()}${ext}`);
  },
});

export const upload = multer({
  storage,

  limits: {
    fileSize: 25 * 1024 * 1024,
  }, // 25MB

  fileFilter: (_req, file, cb) => {
    const allowed = [
      "image/jpeg",
      "image/jpg",
      "image/png",
      "image/webp",
      "image/tiff",
    ];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error("Only JPEG, PNG, WebP, and TIFF images are allowed"));
    }
  },
});
