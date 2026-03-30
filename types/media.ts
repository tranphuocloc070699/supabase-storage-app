export type MediaFile = {
  id: string;
  user_id: string;
  file_name: string;
  file_type: "image" | "video";
  mime_type: string;
  size_bytes: number;
  bucket_name: string;
  bucket_path: string;
  thumbnail_path: string | null;
  is_public: boolean;
  created_at: string;
};
