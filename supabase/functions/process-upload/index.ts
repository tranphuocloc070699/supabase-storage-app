import { createClient } from "jsr:@supabase/supabase-js@2";
import Sharp from "npm:sharp";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const { bucketName, bucketPath, fileType, mimeType } = await req.json();

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SECRET_KEY")!;

    const supabase = createClient(supabaseUrl, serviceRoleKey);

    // Download the file
    const { data: fileData, error: downloadError } = await supabase.storage
      .from(bucketName)
      .download(bucketPath);

    if (downloadError || !fileData) {
      throw new Error(`Failed to download file: ${downloadError?.message}`);
    }

    let thumbnailPath: string | null = null;

    if (mimeType.startsWith("image/")) {
      const arrayBuffer = await fileData.arrayBuffer();
      const buffer = new Uint8Array(arrayBuffer);

      // Resize and convert to WebP
      const optimized = await Sharp(buffer)
        .resize({ width: 1920, withoutEnlargement: true })
        .webp({ quality: 80 })
        .toBuffer();

      // Re-upload optimized image (overwrite)
      const { error: uploadOptimizedError } = await supabase.storage
        .from(bucketName)
        .upload(bucketPath, optimized, {
          contentType: "image/webp",
          upsert: true,
        });

      if (uploadOptimizedError) {
        throw new Error(
          `Failed to upload optimized image: ${uploadOptimizedError.message}`,
        );
      }

      // Generate thumbnail (400x300)
      const thumbnail = await Sharp(buffer)
        .resize({ width: 400, height: 300, fit: "cover" })
        .webp({ quality: 80 })
        .toBuffer();

      thumbnailPath = `thumbnails/${bucketPath}`;

      const { error: thumbnailUploadError } = await supabase.storage
        .from(bucketName)
        .upload(thumbnailPath, thumbnail, {
          contentType: "image/webp",
          upsert: true,
        });

      if (thumbnailUploadError) {
        throw new Error(
          `Failed to upload thumbnail: ${thumbnailUploadError.message}`,
        );
      }
    }
    // For video: skip processing, thumbnail_path stays null

    // Update media_files row
    const { error: updateError } = await supabase
      .from("media_files")
      .update({ thumbnail_path: thumbnailPath })
      .eq("bucket_path", bucketPath)
      .eq("bucket_name", bucketName);

    if (updateError) {
      throw new Error(`Failed to update media_files: ${updateError.message}`);
    }

    return new Response(
      JSON.stringify({ success: true, thumbnail_path: thumbnailPath }),
      {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 200,
      },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return new Response(JSON.stringify({ success: false, error: message }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 500,
    });
  }
});
