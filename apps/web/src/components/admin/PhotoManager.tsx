'use client';

import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import { Reorder, useDragControls } from 'motion/react';
import { ClipboardPaste, GripVertical, ImagePlus, Star, X } from 'lucide-react';
import { toast } from 'sonner';
import { api, uploadFiles, errorMessage } from '@/lib/api';
import { uploadLoader } from '@/lib/media';
import type { UploadedAsset } from '@/lib/admin-types';
import { cn } from '@/lib/utils';
import { Spinner } from '@/components/ui/Button';

export type EditorPhoto = {
  assetId: string;
  url: string;
  blurDataUrl: string | null;
  transparent: boolean;
  color: string | null;
  alt: string | null;
};

const MAX_BYTES = 12 * 1024 * 1024;
const MAX_PHOTOS = 12;

/**
 * Upload, order and colour-tag product photos. Drag the grip (or use "Make main") to reorder;
 * the first photo is the main one. Uploads run one file at a time so each tile shows its own progress.
 * Photos can also be pasted (Ctrl/Cmd+V anywhere on the page, or the Paste button).
 */
export function PhotoManager({
  photos,
  onChange,
  colors,
  onUploaded,
  disabled,
}: {
  photos: EditorPhoto[];
  onChange: (next: EditorPhoto[]) => void;
  colors: string[];
  onUploaded?: (assets: UploadedAsset[]) => void;
  disabled?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(0);
  const [dragOver, setDragOver] = useState(false);
  const latest = useRef(photos);
  latest.current = photos;

  const addFiles = async (list: FileList | File[]) => {
    const files = [...list].filter((f) => {
      if (!f.type.startsWith('image/')) {
        toast.error(`${f.name} is not an image`);
        return false;
      }
      if (f.size > MAX_BYTES) {
        toast.error(`${f.name} is larger than 12 MB`);
        return false;
      }
      return true;
    });
    const room = MAX_PHOTOS - latest.current.length;
    if (files.length > room) toast.error(`A product can have up to ${MAX_PHOTOS} photos`);
    const queue = files.slice(0, Math.max(0, room));
    if (!queue.length) return;
    setPending(queue.length);
    const uploaded: UploadedAsset[] = [];
    for (const file of queue) {
      try {
        const { assets } = await uploadFiles<{ assets: UploadedAsset[] }>('/admin/uploads', [file]);
        const a = assets[0]!;
        uploaded.push(a);
        latest.current = [...latest.current, { assetId: a.id, url: a.url, blurDataUrl: a.blurDataUrl, transparent: a.transparent, color: null, alt: null }];
        onChange(latest.current);
      } catch (e) {
        toast.error(`${file.name}: ${errorMessage(e)}`);
      } finally {
        setPending((n) => n - 1);
      }
    }
    if (uploaded.length) onUploaded?.(uploaded);
  };

  // Paste anywhere on the page: screenshots, or images copied from a website or Photos.
  const addRef = useRef(addFiles);
  addRef.current = addFiles;
  useEffect(() => {
    if (disabled) return;
    const onPaste = (e: ClipboardEvent) => {
      const images = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
      if (!images.length) return; // plain text pastes into fields as usual
      e.preventDefault();
      toast.info(images.length === 1 ? 'Pasted image, uploading…' : `Pasted ${images.length} images, uploading…`);
      addRef.current(images.map((f, i) => (f.name && f.name !== 'image.png' ? f : new File([f], `pasted-${Date.now()}-${i}.${f.type.split('/')[1] ?? 'png'}`, { type: f.type }))));
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [disabled]);

  /** The Paste button: reads the clipboard directly (the browser asks for permission the first time). */
  const pasteFromClipboard = async () => {
    try {
      const items = await navigator.clipboard.read();
      const files: File[] = [];
      for (const item of items) {
        const type = item.types.find((t) => t.startsWith('image/'));
        if (type) files.push(new File([await item.getType(type)], `pasted-${Date.now()}-${files.length}.${type.split('/')[1]}`, { type }));
      }
      if (!files.length) return toast.error('There’s no image on your clipboard. Copy an image first, then paste.');
      addFiles(files);
    } catch {
      toast.error('Your browser blocked clipboard access. Click on the page and press Ctrl+V (Cmd+V on Mac) instead.');
    }
  };

  const remove = (photo: EditorPhoto) => {
    onChange(photos.filter((p) => p.assetId !== photo.assetId));
    // Clean up the stored file if no saved product uses it (the API keeps it otherwise).
    api(`/admin/uploads/${photo.assetId}`, { method: 'DELETE' }).catch(() => undefined);
  };

  return (
    <div>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
        }}
        className={cn(
          'flex flex-col items-center justify-center gap-2 rounded-[22px] border-2 border-dashed px-6 py-7 text-center transition-colors',
          dragOver ? 'border-sage bg-sage/10' : 'border-ink/15 bg-white/50',
        )}
      >
        <ImagePlus className="h-6 w-6 text-stone" />
        <p className="text-[14px] font-medium">Drop product photos here, or paste with Ctrl+V</p>
        <p className="text-[12px] text-stone">JPG, PNG, WebP or AVIF · up to 12 MB each · a plain or transparent background looks best</p>
        <div className="mt-1 flex flex-wrap justify-center gap-2">
          <button type="button" onClick={() => input.current?.click()} className="h-9 rounded-full bg-ink px-4 text-[13px] font-medium text-paper hover:bg-black disabled:opacity-40">
            Choose photos
          </button>
          <button type="button" onClick={pasteFromClipboard} className="flex h-9 items-center gap-1.5 rounded-full border border-ink/15 bg-white/70 px-4 text-[13px] font-medium hover:bg-white disabled:opacity-40">
            <ClipboardPaste className="h-4 w-4" /> Paste image
          </button>
        </div>
        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/avif"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files) addFiles(e.target.files);
            e.target.value = '';
          }}
        />
      </div>

      {(photos.length > 0 || pending > 0) && (
        <Reorder.Group axis="x" values={photos} onReorder={onChange} className="no-scrollbar -mx-1 mt-3 flex gap-3 overflow-x-auto px-1 pb-2 pt-1" aria-label="Product photos">
          {photos.map((p, i) => (
            <PhotoTile key={p.assetId} photo={p} main={i === 0} colors={colors} onChange={(patch) => onChange(photos.map((x) => (x.assetId === p.assetId ? { ...x, ...patch } : x)))} onRemove={() => remove(p)} onMakeMain={() => onChange([p, ...photos.filter((x) => x !== p)])} />
          ))}
          {Array.from({ length: pending }).map((_, i) => (
            <li key={`pending-${i}`} className="flex aspect-[4/5] w-36 shrink-0 flex-col items-center justify-center gap-2 rounded-2xl bg-white/60 text-[12px] text-stone">
              <Spinner className="h-5 w-5" />
              Processing…
            </li>
          ))}
        </Reorder.Group>
      )}
    </div>
  );
}

function PhotoTile({
  photo,
  main,
  colors,
  onChange,
  onRemove,
  onMakeMain,
}: {
  photo: EditorPhoto;
  main: boolean;
  colors: string[];
  onChange: (patch: Partial<EditorPhoto>) => void;
  onRemove: () => void;
  onMakeMain: () => void;
}) {
  const controls = useDragControls();
  return (
    <Reorder.Item value={photo} dragListener={false} dragControls={controls} className="relative w-36 shrink-0 list-none" whileDrag={{ scale: 1.04, zIndex: 10 }}>
      <div className={cn('relative aspect-[4/5] overflow-hidden rounded-2xl bg-paper-deep', main && 'ring-2 ring-ink ring-offset-2 ring-offset-paper')}>
        <Image
          src={photo.url}
          alt={photo.alt ?? ''}
          fill
          sizes="144px"
          loader={uploadLoader}
          placeholder={photo.blurDataUrl ? 'blur' : 'empty'}
          blurDataURL={photo.blurDataUrl ?? undefined}
          className={photo.transparent ? 'object-contain p-2' : 'object-cover'}
          draggable={false}
        />
        <button
          type="button"
          onPointerDown={(e) => controls.start(e)}
          aria-label="Drag to reorder"
          className="glass absolute left-1.5 top-1.5 flex h-7 w-7 cursor-grab touch-none items-center justify-center rounded-full active:cursor-grabbing"
        >
          <GripVertical className="h-3.5 w-3.5" />
        </button>
        <button type="button" onClick={onRemove} aria-label="Remove photo" className="glass absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full hover:!bg-danger hover:text-white">
          <X className="h-3.5 w-3.5" />
        </button>
        {main ? (
          <span className="absolute bottom-1.5 left-1.5 rounded-full bg-ink px-2 py-0.5 text-[10px] font-semibold text-paper">Main photo</span>
        ) : (
          <button type="button" onClick={onMakeMain} className="glass absolute bottom-1.5 left-1.5 flex h-6 items-center gap-1 rounded-full px-2 text-[10px] font-semibold">
            <Star className="h-3 w-3" /> Make main
          </button>
        )}
        {photo.transparent && <span className="glass absolute bottom-1.5 right-1.5 rounded-full px-2 py-0.5 text-[10px] font-semibold">Cut-out</span>}
      </div>
      <select
        aria-label="Colour shown in this photo"
        value={photo.color ?? ''}
        onChange={(e) => onChange({ color: e.target.value || null })}
        className="mt-1.5 h-8 w-full rounded-full border border-ink/10 bg-white/80 px-2.5 text-[12px] outline-none"
      >
        <option value="">All colours</option>
        {colors.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
        {photo.color && !colors.includes(photo.color) && <option value={photo.color}>{photo.color}</option>}
      </select>
    </Reorder.Item>
  );
}
