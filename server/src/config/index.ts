const _config = {
  PORT: process.env.PORT,
  NODE_ENV: process.env.NODE_ENV || "development",
  CLIENT_URL: process.env.CLIENT_URL || "http://localhost:5173",

  LOG_LEVEL: process.env.LOG_LEVEL,

  REMOVE_BG_API_KEY: process.env.REMOVE_BG_API_KEY,

  CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME,
  CLOUDINARY_API_KEY: process.env.CLOUDINARY_API_KEY,
  CLOUDINARY_API_SECRET: process.env.CLOUDINARY_API_SECRET,
} as const;

const config = Object.freeze(_config);

export default config;
