"use client";

import { useRef, useState, useEffect, DragEvent, ChangeEvent } from "react";
import { VideoIcon } from "lucide-react";

type UploadZoneProps = {
  onFileSelect: (file: File) => void;
  resetKey?: number; // increment to clear the zone
};

export function UploadZone({ onFileSelect, resetKey }: UploadZoneProps) {
  const [isDragOver, setIsDragOver] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Clear state when parent signals a reset
  useEffect(() => {
    if (resetKey === undefined) return;
    setSelectedFile(null);
    setPreview(null);
    if (inputRef.current) inputRef.current.value = "";
  }, [resetKey]);

  function handleFile(file: File) {
    setSelectedFile(file);
    onFileSelect(file);
    if (file.type.startsWith("image/")) {
      setPreview(URL.createObjectURL(file));
    } else {
      setPreview(null);
    }
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  }

  function handleDragOver(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragOver(true);
  }

  function handleChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) handleFile(file);
  }

  return (
    <div
      onClick={() => inputRef.current?.click()}
      onDrop={handleDrop}
      onDragOver={handleDragOver}
      onDragLeave={() => setIsDragOver(false)}
      className={`flex min-h-36 cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed transition-colors ${
        isDragOver
          ? "border-primary bg-primary/5"
          : "border-border hover:border-primary/50 hover:bg-muted/30"
      }`}
    >
      <input
        ref={inputRef}
        type="file"
        accept="image/*,video/*"
        className="hidden"
        onChange={handleChange}
      />

      {selectedFile ? (
        <div className="flex w-full flex-col items-center gap-2 p-4">
          {preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={preview}
              alt="Preview"
              className="max-h-32 max-w-full rounded-md object-contain"
            />
          ) : (
            <VideoIcon className="h-10 w-10 text-muted-foreground" />
          )}
          <div className="text-center">
            <p className="text-sm font-medium">{selectedFile.name}</p>
            <p className="text-xs text-muted-foreground">
              {formatBytes(selectedFile.size)} &middot;{" "}
              {selectedFile.type || "unknown"}
            </p>
          </div>
          <p className="text-xs text-muted-foreground">Click or drop to change</p>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-2 p-6 text-center">
          <p className="text-sm font-medium">
            <span className="text-primary">Click to upload</span> or drag and drop
          </p>
          <p className="text-xs text-muted-foreground">Images and videos</p>
        </div>
      )}
    </div>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}
