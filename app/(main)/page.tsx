"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { MediaFile } from "@/types/media";
import { UploadZone } from "@/components/media/upload-zone";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { HelpCircle } from "lucide-react";
import { listBuckets, BucketInfo } from "./actions";
import { createClient as createBrowserClient } from "@/lib/supabase/client";

const STORAGE_LIMIT_BYTES = 100 * 1024 * 1024; // 100 MB

type UploadState =
  | { status: "idle" }
  | { status: "uploading"; progress: number }
  | { status: "processing" }
  | { status: "done" }
  | { status: "error"; message: string };

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

const POLICY_SQL = (bucketName = "your-bucket-name") => `-- Run in Supabase Dashboard → SQL Editor
-- Replace '${bucketName}' with your actual bucket name

-- Allow anyone to read files (public bucket)
create policy "Allow public read on ${bucketName}"
  on storage.objects for select
  using (bucket_id = '${bucketName}');

-- Allow authenticated users to upload to their own folder
create policy "Allow authenticated upload to ${bucketName}"
  on storage.objects for insert
  with check (
    bucket_id = '${bucketName}'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

-- Allow users to update their own files
create policy "Allow owner update on ${bucketName}"
  on storage.objects for update
  using (
    bucket_id = '${bucketName}'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

-- Allow users to delete their own files
create policy "Allow owner delete on ${bucketName}"
  on storage.objects for delete
  using (
    bucket_id = '${bucketName}'
    and auth.uid()::text = (storage.foldername(name))[1]
  );`;

export default function HomePage() {
  const supabase = createClient();

  // --- Modals ---
  const [showIntro, setShowIntro] = useState(false);
  const [showPolicyHelp, setShowPolicyHelp] = useState(false);

  // --- Bucket list ---
  const [buckets, setBuckets] = useState<BucketInfo[]>([]);
  const [loadingBuckets, setLoadingBuckets] = useState(true);
  const [selectedBucketId, setSelectedBucketId] = useState<string>("");

  // --- Upload state ---
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadResetKey, setUploadResetKey] = useState(0);
  const [uploadState, setUploadState] = useState<UploadState>({ status: "idle" });
  const [files, setFiles] = useState<MediaFile[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(true);
  const xhrRef = useRef<XMLHttpRequest | null>(null);

  // --- Per-row actions ---
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const fetchBuckets = useCallback(async () => {
    setLoadingBuckets(true);
    const result = await listBuckets();
    if (result.success) {
      setBuckets(result.buckets);
      setSelectedBucketId((prev) =>
        prev && result.buckets.some((b) => b.id === prev)
          ? prev
          : (result.buckets[0]?.id ?? ""),
      );
    }
    setLoadingBuckets(false);
  }, []);

  const fetchFiles = useCallback(async () => {
    const { data } = await supabase
      .from("media_files")
      .select("*")
      .order("created_at", { ascending: false });
    setFiles((data as MediaFile[]) ?? []);
    setLoadingFiles(false);
  }, [supabase]);

  useEffect(() => {
    fetchBuckets();
    fetchFiles();
    const seen = localStorage.getItem("intro-seen");
    if (!seen) setShowIntro(true);
  }, [fetchBuckets, fetchFiles]);

  function dismissIntro() {
    localStorage.setItem("intro-seen", "1");
    setShowIntro(false);
  }

  const selectedBucket = buckets.find((b) => b.id === selectedBucketId) ?? null;

  // ---- Upload ----
  async function handleUpload() {
    if (!selectedFile || !selectedBucket) return;
    setUploadState({ status: "uploading", progress: 0 });

    try {
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError || !user) throw new Error("Not authenticated");

      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("No session");

      const bucketName = selectedBucket.name;
      const isPublic = selectedBucket.public;

      const ext = selectedFile.name.includes(".") ? selectedFile.name.split(".").pop() : "";
      const safeFileName = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}${ext ? `.${ext}` : ""}`;
      const bucketPath = `${user.id}/${safeFileName}`;

      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
      const uploadUrl = `${supabaseUrl}/storage/v1/object/${bucketName}/${bucketPath}`;

      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhrRef.current = xhr;
        xhr.open("POST", uploadUrl);
        xhr.setRequestHeader("Authorization", `Bearer ${session.access_token}`);
        xhr.setRequestHeader("Content-Type", selectedFile.type);
        xhr.setRequestHeader("x-upsert", "false");
        xhr.upload.addEventListener("progress", (e) => {
          if (e.lengthComputable) {
            setUploadState({ status: "uploading", progress: Math.round((e.loaded / e.total) * 100) });
          }
        });
        xhr.addEventListener("load", () => {
          xhr.status >= 200 && xhr.status < 300
            ? resolve()
            : reject(new Error(`Upload failed: ${xhr.status} ${xhr.responseText}`));
        });
        xhr.addEventListener("error", () => reject(new Error("Network error during upload")));
        xhr.send(selectedFile);
      });

      const fileType = selectedFile.type.startsWith("image/") ? "image" : "video";

      const { error: dbError } = await supabase.from("media_files").insert({
        user_id: user.id,
        file_name: selectedFile.name,
        file_type: fileType,
        mime_type: selectedFile.type,
        size_bytes: selectedFile.size,
        bucket_name: bucketName,
        bucket_path: bucketPath,
        is_public: isPublic,
        thumbnail_path: null,
      });
      if (dbError) throw dbError;

      setUploadState({ status: "processing" });

      await supabase.functions.invoke("process-upload", {
        body: { bucketName, bucketPath, fileType, mimeType: selectedFile.type },
      });

      setSelectedFile(null);
      setUploadResetKey((k) => k + 1);
      setUploadState({ status: "done" });
      await fetchFiles();
    } catch (error) {
      setUploadState({
        status: "error",
        message: error instanceof Error ? error.message : "Upload failed",
      });
    }
  }

  // ---- Copy link ----
  async function handleCopy(file: MediaFile) {
    const client = createBrowserClient();
    let url: string;
    if (file.is_public) {
      const { data } = client.storage.from(file.bucket_name).getPublicUrl(file.bucket_path);
      url = data.publicUrl;
    } else {
      const { data } = await client.storage
        .from(file.bucket_name)
        .createSignedUrl(file.bucket_path, 3600);
      url = data?.signedUrl ?? "";
    }
    await navigator.clipboard.writeText(url);
    setCopiedId(file.id);
    setTimeout(() => setCopiedId(null), 1500);
  }

  // ---- Delete ----
  async function handleDelete(file: MediaFile) {
    setDeletingId(file.id);
    const client = createBrowserClient();
    await client.storage.from(file.bucket_name).remove([file.bucket_path]);
    if (file.thumbnail_path) {
      await client.storage.from(file.bucket_name).remove([file.thumbnail_path]);
    }
    await client.from("media_files").delete().eq("id", file.id);
    setFiles((prev) => prev.filter((f) => f.id !== file.id));
    setDeletingId(null);
  }

  const totalBytes = files.reduce((sum, f) => sum + f.size_bytes, 0);
  const usagePct = Math.min((totalBytes / STORAGE_LIMIT_BYTES) * 100, 100);
  const isUploading = uploadState.status === "uploading" || uploadState.status === "processing";

  return (
    <>
      {/* Intro modal */}
      <Dialog open={showIntro} onOpenChange={(open) => { if (!open) dismissIntro(); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Welcome to Supabase Storage</DialogTitle>
            <DialogDescription asChild>
              <div className="space-y-3 text-sm text-muted-foreground">
                <p>
                  Before uploading, run this SQL once in your{" "}
                  <strong className="text-foreground">Supabase Dashboard → SQL Editor</strong>{" "}
                  to create the files table:
                </p>
                <pre className="overflow-x-auto rounded-md bg-muted p-3 text-xs leading-relaxed text-foreground">
{`create table if not exists public.media_files (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid references auth.users not null,
  file_name      text not null,
  file_type      text not null,
  mime_type      text not null,
  size_bytes     bigint not null,
  bucket_name    text not null,
  bucket_path    text not null,
  thumbnail_path text,
  is_public      boolean not null default false,
  created_at     timestamptz default now()
);
alter table public.media_files enable row level security;
create policy "select own" on public.media_files
  for select using (auth.uid() = user_id);
create policy "insert own" on public.media_files
  for insert with check (auth.uid() = user_id);
create policy "delete own" on public.media_files
  for delete using (auth.uid() = user_id);`}
                </pre>
                <p>
                  Create buckets in the Supabase dashboard. After creating one, click the{" "}
                  <strong className="text-foreground">
                    <HelpCircle className="inline h-3.5 w-3.5" /> Policy help
                  </strong>{" "}
                  button in &ldquo;Your Media&rdquo; to get the SQL needed to enable uploads for that bucket.
                </p>
              </div>
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end pt-2">
            <Button onClick={dismissIntro}>Got it</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Policy help modal */}
      <Dialog open={showPolicyHelp} onOpenChange={setShowPolicyHelp}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Bucket Upload Policies</DialogTitle>
            <DialogDescription asChild>
              <div className="space-y-3 text-sm text-muted-foreground">
                <p>
                  Buckets created in the Supabase dashboard have <strong className="text-foreground">0 policies</strong> by default,
                  which blocks all uploads with a 403 error. Run the SQL below in the{" "}
                  <strong className="text-foreground">SQL Editor</strong> for each bucket you want to use.
                  Replace <code className="rounded bg-muted px-1 text-foreground">your-bucket-name</code> with
                  your actual bucket name.
                </p>
                <pre className="overflow-x-auto rounded-md bg-muted p-3 text-xs leading-relaxed text-foreground">
                  {POLICY_SQL(selectedBucket?.name)}
                </pre>
                <p className="text-xs">
                  For a <strong className="text-foreground">private</strong> bucket, replace the first policy with one
                  that also checks the owner folder, or simply remove it to block public reads.
                </p>
              </div>
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end pt-2">
            <Button onClick={() => setShowPolicyHelp(false)}>Close</Button>
          </div>
        </DialogContent>
      </Dialog>

      <div className="h-full w-full overflow-y-auto px-4 py-6">
        <div className="mx-auto w-full max-w-4xl space-y-6">

          {/* Upload Media */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Upload Media</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <UploadZone onFileSelect={setSelectedFile} resetKey={uploadResetKey} />

              <div className="flex items-end gap-3">
                <div className="flex-1 space-y-1.5">
                  <Label>Bucket</Label>
                  {loadingBuckets ? (
                    <div className="h-9 animate-pulse rounded-md bg-muted" />
                  ) : (
                    <Select
                      value={selectedBucketId}
                      onValueChange={setSelectedBucketId}
                      disabled={buckets.length === 0}
                    >
                      <SelectTrigger>
                        <SelectValue
                          placeholder={
                            buckets.length === 0
                              ? "No buckets found"
                              : "Select a bucket"
                          }
                        />
                      </SelectTrigger>
                      <SelectContent>
                        {buckets.map((b) => (
                          <SelectItem key={b.id} value={b.id}>
                            <span className="flex items-center gap-2">
                              {b.name}
                              <span
                                className={`rounded-full px-1.5 py-0.5 text-xs font-medium ${
                                  b.public
                                    ? "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400"
                                    : "bg-muted text-muted-foreground"
                                }`}
                              >
                                {b.public ? "public" : "private"}
                              </span>
                            </span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>
                <Button
                  onClick={handleUpload}
                  disabled={!selectedFile || !selectedBucket || isUploading}
                  size="sm"
                  className="mb-0.5"
                >
                  {isUploading ? "Uploading..." : "Upload"}
                </Button>
              </div>

              {uploadState.status === "uploading" && (
                <div className="space-y-1">
                  <div className="flex justify-between text-xs text-muted-foreground">
                    <span>Uploading...</span>
                    <span>{uploadState.progress}%</span>
                  </div>
                  <Progress value={uploadState.progress} className="h-1.5" />
                </div>
              )}
              {uploadState.status === "processing" && (
                <p className="text-sm text-muted-foreground">Processing...</p>
              )}
              {uploadState.status === "done" && (
                <p className="text-sm text-green-600 dark:text-green-400">Uploaded successfully.</p>
              )}
              {uploadState.status === "error" && (
                <p className="text-sm text-destructive">{uploadState.message}</p>
              )}
            </CardContent>
          </Card>

          {/* Your Media — table */}
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <CardTitle className="text-base">Your Media</CardTitle>
                  <button
                    type="button"
                    onClick={() => setShowPolicyHelp(true)}
                    className="text-muted-foreground hover:text-foreground transition-colors"
                    title="Help: bucket upload policies"
                  >
                    <HelpCircle className="h-4 w-4" />
                  </button>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-xs text-muted-foreground">
                    {formatBytes(totalBytes)} / 100 MB
                  </span>
                  <Progress value={usagePct} className="h-1.5 w-24" />
                  <Badge variant="outline" className="text-xs">{files.length} files</Badge>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {loadingFiles ? (
                <div className="space-y-2 p-4">
                  {[...Array(3)].map((_, i) => (
                    <div key={i} className="h-9 animate-pulse rounded bg-muted" />
                  ))}
                </div>
              ) : files.length === 0 ? (
                <div className="flex h-32 items-center justify-center">
                  <p className="text-sm text-muted-foreground">No files uploaded yet</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b bg-muted/40 text-xs text-muted-foreground">
                        <th className="px-4 py-2 text-left font-medium">Name</th>
                        <th className="px-4 py-2 text-left font-medium">Bucket</th>
                        <th className="px-4 py-2 text-left font-medium">Type</th>
                        <th className="px-4 py-2 text-left font-medium">Size</th>
                        <th className="px-4 py-2 text-left font-medium">Visibility</th>
                        <th className="px-4 py-2 text-right font-medium">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {files.map((file) => (
                        <tr key={file.id} className="hover:bg-muted/20">
                          <td
                            className="max-w-[160px] truncate px-4 py-2.5 font-medium"
                            title={file.file_name}
                          >
                            {file.file_name}
                          </td>
                          <td className="px-4 py-2.5 text-muted-foreground">
                            {file.bucket_name}
                          </td>
                          <td className="px-4 py-2.5">
                            <Badge variant="secondary" className="text-xs capitalize">
                              {file.file_type}
                            </Badge>
                          </td>
                          <td className="px-4 py-2.5 text-muted-foreground">
                            {formatBytes(file.size_bytes)}
                          </td>
                          <td className="px-4 py-2.5">
                            <span
                              className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                                file.is_public
                                  ? "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400"
                                  : "bg-muted text-muted-foreground"
                              }`}
                            >
                              {file.is_public ? "public" : "private"}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <div className="flex items-center justify-end gap-2">
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-7 px-2 text-xs"
                                onClick={() => handleCopy(file)}
                                disabled={copiedId === file.id}
                              >
                                {copiedId === file.id ? "Copied!" : "Copy link"}
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-7 px-2 text-xs text-destructive hover:text-destructive"
                                onClick={() => handleDelete(file)}
                                disabled={deletingId === file.id}
                              >
                                {deletingId === file.id ? "Deleting..." : "Delete"}
                              </Button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

        </div>
      </div>
    </>
  );
}
