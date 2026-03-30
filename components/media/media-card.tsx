"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { MediaFile } from "@/types/media";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  ImageIcon,
  VideoIcon,
  CopyIcon,
  Trash2Icon,
  CheckIcon,
} from "lucide-react";

type MediaCardProps = {
  file: MediaFile;
  onDelete: (id: string) => void;
  onCopyLink: (url: string) => void;
};

export function MediaCard({ file, onDelete, onCopyLink }: MediaCardProps) {
  const [copying, setCopying] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [thumbnailError, setThumbnailError] = useState(false);

  const supabase = createClient();

  async function handleCopyLink() {
    setCopying(true);
    try {
      let url: string;

      if (file.is_public) {
        const { data } = supabase.storage
          .from(file.bucket_name)
          .getPublicUrl(file.bucket_path);
        url = data.publicUrl;
      } else {
        const { data, error } = await supabase.storage
          .from(file.bucket_name)
          .createSignedUrl(file.bucket_path, 3600);
        if (error || !data) throw error;
        url = data.signedUrl;
      }

      await navigator.clipboard.writeText(url);
      onCopyLink(url);
    } catch {
      // ignore
    } finally {
      setTimeout(() => setCopying(false), 1500);
    }
  }

  async function handleDelete() {
    setDeleting(true);
    try {
      await supabase.storage
        .from(file.bucket_name)
        .remove([file.bucket_path]);

      if (file.thumbnail_path) {
        await supabase.storage
          .from(file.bucket_name)
          .remove([file.thumbnail_path]);
      }

      const { error } = await supabase
        .from("media_files")
        .delete()
        .eq("id", file.id);

      if (error) throw error;
      onDelete(file.id);
    } catch {
      setDeleting(false);
    }
  }

  function getThumbnailUrl(): string | null {
    if (!file.thumbnail_path || thumbnailError) return null;
    const { data } = supabase.storage
      .from(file.bucket_name)
      .getPublicUrl(file.thumbnail_path);
    return data.publicUrl;
  }

  const thumbnailUrl = getThumbnailUrl();

  return (
    <Card className="overflow-hidden">
      <div className="relative aspect-video bg-muted">
        {thumbnailUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={thumbnailUrl}
            alt={file.file_name}
            className="h-full w-full object-cover"
            onError={() => setThumbnailError(true)}
          />
        ) : (
          <div className="flex h-full items-center justify-center">
            {file.file_type === "image" ? (
              <ImageIcon className="h-10 w-10 text-muted-foreground" />
            ) : (
              <VideoIcon className="h-10 w-10 text-muted-foreground" />
            )}
          </div>
        )}
        <div className="absolute right-2 top-2 flex gap-1">
          <Badge variant={file.is_public ? "default" : "secondary"}>
            {file.is_public ? "Public" : "Private"}
          </Badge>
          <Badge variant="outline" className="bg-background/80">
            {file.file_type}
          </Badge>
        </div>
      </div>

      <CardContent className="p-3">
        <p
          className="truncate text-sm font-medium"
          title={file.file_name}
        >
          {file.file_name}
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {formatBytes(file.size_bytes)}
        </p>

        <div className="mt-3 flex gap-2">
          <Button
            size="sm"
            variant="outline"
            className="flex-1"
            onClick={handleCopyLink}
            disabled={copying}
          >
            {copying ? (
              <CheckIcon className="mr-1 h-3 w-3" />
            ) : (
              <CopyIcon className="mr-1 h-3 w-3" />
            )}
            {copying ? "Copied!" : "Copy link"}
          </Button>
          <Button
            size="sm"
            variant="destructive"
            onClick={handleDelete}
            disabled={deleting}
          >
            <Trash2Icon className="h-3 w-3" />
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}
