"use client";

import React, { useRef, useState } from "react";
import { uploadImageFile } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Upload, Trash2, RefreshCw, AlertCircle, ImageIcon } from "lucide-react";

interface ImageUploadFieldProps {
  label: string;
  purpose: "avatar" | "screenshot";
  value: string;
  onChange: (url: string) => void;
  previewClassName?: string;
}

export function ImageUploadField({
  label,
  purpose,
  value,
  onChange,
  previewClassName = "w-full h-32 object-cover rounded-xl",
}: ImageUploadFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setError("");
    setUploading(true);
    setProgress(0);

    try {
      const res = await uploadImageFile(file, purpose, setProgress);
      onChange(res.url);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-300">{label}</span>
        <span className="text-[11px] text-slate-500">PNG, JPEG, WebP · max 5 MB</span>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={handleFileChange}
        className="hidden"
      />

      {value ? (
        <div className="space-y-2">
          <div className="relative overflow-hidden rounded-xl border border-white/15 bg-slate-950/60 p-1">
            <img src={value} alt={label} className={previewClassName} />
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={uploading}
              onClick={() => inputRef.current?.click()}
              className="border-white/20 text-white hover:bg-white/10 text-xs cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
              Replace
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={uploading}
              onClick={() => onChange("")}
              className="border-rose-500/30 text-rose-300 hover:bg-rose-500/15 text-xs cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5 mr-1.5" />
              Remove
            </Button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          disabled={uploading}
          onClick={() => inputRef.current?.click()}
          className="w-full border border-dashed border-white/20 hover:border-blue-400/60 bg-white/5 hover:bg-white/10 rounded-xl p-4 flex flex-col items-center justify-center gap-1.5 text-slate-300 transition-colors cursor-pointer disabled:opacity-50"
        >
          {uploading ? (
            <Upload className="w-5 h-5 text-blue-400 animate-bounce" />
          ) : (
            <ImageIcon className="w-5 h-5 text-blue-400" />
          )}
          <span className="text-xs font-medium">
            {uploading ? `Uploading... ${progress}%` : "Click to upload image"}
          </span>
        </button>
      )}

      {uploading && (
        <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
          <div
            className="h-full bg-blue-500 transition-all duration-200"
            style={{ width: `${progress}%` }}
          />
        </div>
      )}

      {error && (
        <p className="text-xs text-rose-400 flex items-center gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}
