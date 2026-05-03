import config from "@/config";
import { v2 as cloudinary } from "cloudinary";

// Configure Cloudinary
cloudinary.config({
  cloud_name: config.CLOUDINARY_CLOUD_NAME,
  api_key: config.CLOUDINARY_API_KEY,
  api_secret: config.CLOUDINARY_API_SECRET,
  secure: true,
});

export async function enhanceWithCloudinary(
  inputPath: string,
  sessionId: string
): Promise<string> {
  // Upload to Cloudinary
  const uploadResult = await cloudinary.uploader.upload(inputPath, {
    public_id: `passport-studio/${sessionId}`,
    folder: "passport-studio",
    resource_type: "image",
    overwrite: true,
    tags: ["passport", "auto-enhanced"],
  });

  // Apply enhancement transformations via URL
  // Cloudinary transformation chain for passport photo quality
  const enhancedUrl = cloudinary.url(uploadResult.public_id, {
    transformation: [
      // Auto improve: brightness, contrast, saturation
      { effect: "auto_brightness" },
      { effect: "auto_contrast" },
      { effect: "auto_color" },
      // Sharpen for print quality
      { effect: "sharpen:80" },
      // Vibrance boost for skin tones
      { effect: "vibrance:20" },
      // Output format and quality
      { quality: "auto:best", fetch_format: "jpg" },
    ],
    secure: true,
  });

  return enhancedUrl;
}

export async function deleteFromCloudinary(publicId: string): Promise<void> {
  await cloudinary.uploader.destroy(publicId);
}
