import config from "@/config";
import axios from "axios";
import FormData from "form-data";
import fs from "fs";

/**
 * Remove background using remove.bg API
 * Docs: https://www.remove.bg/api
 */
export async function removeBackground(
  inputPath: string,
  outputPath: string
): Promise<void> {
  const apiKey = config.REMOVE_BG_API_KEY;

  if (!apiKey) {
    throw new Error("REMOVE_BG_API_KEY not configured");
  }

  const formData = new FormData();
  formData.append("image_file", fs.createReadStream(inputPath));
  formData.append("size", "auto"); // auto-detect best size
  formData.append("type", "person"); // optimize for people
  formData.append("format", "png"); // preserve transparency
  formData.append("add_shadow", "false");
  formData.append("semitransparency", "true"); // handle hair edges

  const response = await axios.post(
    "https://api.remove.bg/v1.0/removebg",
    formData,
    {
      headers: {
        "X-Api-Key": apiKey,
        ...formData.getHeaders(),
      },
      responseType: "arraybuffer",
      timeout: 30000,
      maxBodyLength: Infinity,
    }
  );

  if (response.status !== 200) {
    const errorBody = Buffer.from(response.data).toString("utf-8");
    throw new Error(`remove.bg API error ${response.status}: ${errorBody}`);
  }

  fs.writeFileSync(outputPath, Buffer.from(response.data));
}
