'use client';

import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import { Reorder, motion, useDragControls } from 'motion/react';
import { ClipboardPaste, GripVertical, ImagePlus, RotateCw, Scissors, Star, Undo2, Wand2, X } from 'lucide-react';
import { toast } from 'sonner';
import { api, uploadFiles, errorMessage } from '@/lib/api';
import { uploadLoader } from '@/lib/media';
import type { UploadedAsset } from '@/lib/admin-types';
import { cn } from '@/lib/utils';
import { Spinner } from '@/components/ui/Button';
import { useT } from '@/components/providers/LocaleProvider';

export type EditorPhoto = {
  assetId: string;
  url: string;
  blurDataUrl: string | null;
  transparent: boolean;
  color: string | null;
  alt: string | null;
  /** The upload this cut-out was made from (this session only), so "Original" can switch back. */
  original?: { assetId: string; url: string; blurDataUrl: string | null } | null;
  /** Background removal running for this photo. */
  working?: boolean;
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
  cutout = false,
}: {
  photos: EditorPhoto[];
  onChange: (next: EditorPhoto[]) => void;
  colors: string[];
  onUploaded?: (assets: UploadedAsset[]) => void;
  disabled?: boolean;
  /** Background removal is available on the server. */
  cutout?: boolean;
}) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(0);
  const [dragOver, setDragOver] = useState(false);
  const latest = useRef(photos);
  latest.current = photos;
  // "Remove backgrounds automatically", remembered per browser.
  const [autoCutout, setAutoCutout] = useState(true);
  useEffect(() => {
    try {
      if (localStorage.getItem('krama.autoCutout') === 'off') setAutoCutout(false);
    } catch {}
  }, []);
  const changeAutoCutout = (on: boolean) => {
    setAutoCutout(on);
    try {
      localStorage.setItem('krama.autoCutout', on ? 'on' : 'off');
    } catch {}
  };

  /** Update one photo by its current asset id, against the latest list (uploads and cut-outs finish out of order). */
  const patchPhoto = (assetId: string, patch: Partial<EditorPhoto>) => {
    latest.current = latest.current.map((p) => (p.assetId === assetId ? { ...p, ...patch } : p));
    onChange(latest.current);
  };

  /** Make a cut-out: the server returns a new transparent asset; the original is kept for "Original". */
  const removeBackground = async (assetId: string, quiet = false, redo = false): Promise<UploadedAsset | null> => {
    const photo = latest.current.find((p) => p.assetId === assetId);
    if (!photo || (photo.transparent && !redo) || photo.working) return null;
    patchPhoto(assetId, { working: true });
    try {
      const r = await api<{ asset: UploadedAsset; unchanged?: boolean }>(`/admin/uploads/${assetId}/cutout`, { method: 'POST', body: redo ? { redo: true } : {} });
      const a = r.asset;
      patchPhoto(assetId, {
        assetId: a.id,
        url: a.url,
        blurDataUrl: a.blurDataUrl,
        transparent: a.transparent,
        working: false,
        // A redo keeps pointing at the same original; a first cut-out remembers the photo it came from.
        original: r.unchanged || redo ? photo.original : { assetId: photo.assetId, url: photo.url, blurDataUrl: photo.blurDataUrl },
      });
      return a;
    } catch (e) {
      patchPhoto(assetId, { working: false });
      if (!quiet || !(e instanceof Error && /couldn.t find/i.test(e.message))) toast.error(errorMessage(e));
      return null;
    }
  };

  /** Back to the uploaded photo; the cut-out file is cleaned up (the API keeps it if a saved product uses it). */
  const restoreOriginal = (photo: EditorPhoto) => {
    if (!photo.original) return;
    const cut = photo.assetId;
    patchPhoto(cut, { ...photo.original, transparent: false, original: null });
    api(`/admin/uploads/${cut}`, { method: 'DELETE' }).catch(() => undefined);
  };

  const removeAll = async () => {
    for (const p of latest.current.filter((x) => !x.transparent && !x.working)) await removeBackground(p.assetId);
  };

  /** Replace one flat-lay with one cut-out for every separate item the AI can see. */
  const splitItems = async (photo: EditorPhoto, quiet = false): Promise<UploadedAsset[] | null> => {
    if (photo.working) return null;
    patchPhoto(photo.assetId, { working: true });
    try {
      const r = await api<{ assets: UploadedAsset[] }>(`/admin/uploads/${photo.assetId}/split-items`, { method: 'POST' });
      const items: EditorPhoto[] = r.assets.map((a) => ({ assetId: a.id, url: a.url, blurDataUrl: a.blurDataUrl, transparent: true, color: null, alt: null, original: { assetId: photo.assetId, url: photo.url, blurDataUrl: photo.blurDataUrl } }));
      if (latest.current.length - 1 + items.length > MAX_PHOTOS) throw new Error(t('admin.photos.max', { max: MAX_PHOTOS }));
      latest.current = latest.current.flatMap((p) => (p.assetId === photo.assetId ? items : [p]));
      onChange(latest.current);
      if (!quiet) toast.success(t('admin.photos.found', { count: items.length }));
      return r.assets;
    } catch (e) {
      patchPhoto(photo.assetId, { working: false });
      if (!quiet) toast.error(errorMessage(e));
      return null;
    }
  };

  const addFiles = async (list: FileList | File[]) => {
    const files = [...list].filter((f) => {
      if (!f.type.startsWith('image/')) {
        toast.error(t('admin.photos.notImage', { name: f.name }));
        return false;
      }
      if (f.size > MAX_BYTES) {
        toast.error(t('admin.photos.tooBig', { name: f.name }));
        return false;
      }
      return true;
    });
    const room = MAX_PHOTOS - latest.current.length;
    if (files.length > room) toast.error(t('admin.photos.max', { max: MAX_PHOTOS }));
    const queue = files.slice(0, Math.max(0, room));
    if (!queue.length) return;
    setPending(queue.length);
    const uploaded: UploadedAsset[] = [];
    for (const file of queue) {
      try {
        const { assets } = await uploadFiles<{ assets: UploadedAsset[] }>('/admin/uploads', [file]);
        const a = assets[0]!;
        const added: EditorPhoto = { assetId: a.id, url: a.url, blurDataUrl: a.blurDataUrl, transparent: a.transparent, color: null, alt: null };
        latest.current = [...latest.current, added];
        onChange(latest.current);
        // One pasted flat-lay becomes one tile per item automatically. A normal single-product photo
        // simply falls back to the usual background removal without showing an unnecessary error.
        if (cutout && autoCutout && !a.transparent) {
          const items = await splitItems(added, true);
          if (items) {
            uploaded.push(...items);
            toast.success(t('admin.photos.separated', { count: items.length, name: file.name }));
          } else {
            const cut = await removeBackground(a.id, true);
            uploaded.push(cut ?? a);
          }
        } else uploaded.push(a);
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
      toast.info(images.length === 1 ? t('admin.photos.pastedOne') : t('admin.photos.pasted', { count: images.length }));
      addRef.current(images.map((f, i) => (f.name && f.name !== 'image.png' ? f : new File([f], `pasted-${Date.now()}-${i}.${f.type.split('/')[1] ?? 'png'}`, { type: f.type }))));
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [disabled, t]);

  /** The Paste button: reads the clipboard directly (the browser asks for permission the first time). */
  const pasteFromClipboard = async () => {
    try {
      const items = await navigator.clipboard.read();
      const files: File[] = [];
      for (const item of items) {
        const type = item.types.find((t) => t.startsWith('image/'));
        if (type) files.push(new File([await item.getType(type)], `pasted-${Date.now()}-${files.length}.${type.split('/')[1]}`, { type }));
      }
      if (!files.length) return toast.error(t('admin.photos.noClipboard'));
      addFiles(files);
    } catch {
      toast.error(t('admin.photos.clipboardBlocked'));
    }
  };

  const remove = (photo: EditorPhoto) => {
    onChange(photos.filter((p) => p.assetId !== photo.assetId));
    // Clean up the stored files if no saved product uses them (the API keeps them otherwise).
    for (const id of [photo.assetId, photo.original?.assetId]) if (id) api(`/admin/uploads/${id}`, { method: 'DELETE' }).catch(() => undefined);
  };
  const withBackground = photos.filter((p) => !p.transparent && !p.working).length;
  const working = photos.filter((p) => p.working).length;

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
        <p className="text-[14px] font-medium">{t('admin.photos.drop')}</p>
        <p className="text-[12px] text-stone">
          {t('admin.photos.formats')}
          {cutout ? ` · ${t('admin.photos.autoCutoutNote')}` : ''}
        </p>
        <div className="mt-1 flex flex-wrap justify-center gap-2">
          <button type="button" onClick={() => input.current?.click()} className="h-9 rounded-full bg-ink px-4 text-[13px] font-medium text-paper hover:bg-black disabled:opacity-40">
            {t('admin.photos.choose')}
          </button>
          <button type="button" onClick={pasteFromClipboard} className="flex h-9 items-center gap-1.5 rounded-full border border-ink/15 bg-white/70 px-4 text-[13px] font-medium hover:bg-white disabled:opacity-40">
            <ClipboardPaste className="h-4 w-4" /> {t('admin.photos.paste')}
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

      {cutout && !disabled && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-1 text-[12px] text-stone">
          <label className="flex cursor-pointer items-center gap-2">
            <button
              type="button"
              role="switch"
              aria-checked={autoCutout}
              onClick={() => changeAutoCutout(!autoCutout)}
              className={cn('relative h-5 w-9 shrink-0 rounded-full transition-colors', autoCutout ? 'bg-sage' : 'bg-ink/15')}
            >
              <span className={cn('absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all duration-300', autoCutout ? 'left-[18px]' : 'left-0.5')} />
            </button>
            {t('admin.photos.autoCutout')}
          </label>
          {withBackground > 0 && (
            <button
              type="button"
              onClick={removeAll}
              disabled={working > 0}
              className="group flex h-8 items-center gap-1.5 rounded-full bg-ink px-3 font-medium text-paper transition hover:-translate-y-0.5 hover:bg-black disabled:opacity-50"
            >
              <Wand2 className="h-3.5 w-3.5 transition-transform group-hover:-rotate-12" />
              {withBackground === 1 ? t('admin.photos.removeBg') : t('admin.photos.removeAllBg', { count: withBackground })}
            </button>
          )}
        </div>
      )}

      {(photos.length > 0 || pending > 0) && (
        <Reorder.Group axis="x" values={photos} onReorder={onChange} className="no-scrollbar -mx-1 mt-3 flex gap-3 overflow-x-auto px-1 pb-2 pt-1" aria-label={t('admin.photos.list')}>
          {photos.map((p, i) => (
            <PhotoTile
              key={p.assetId}
              photo={p}
              main={i === 0}
              colors={colors}
              cutout={cutout && !disabled}
              onChange={(patch) => onChange(photos.map((x) => (x.assetId === p.assetId ? { ...x, ...patch } : x)))}
              onRemove={() => remove(p)}
              onMakeMain={() => onChange([p, ...photos.filter((x) => x !== p)])}
              onCutout={() => removeBackground(p.assetId)}
              onRedo={() => removeBackground(p.assetId, false, true)}
              onSplit={() => splitItems(p)}
              onOriginal={() => restoreOriginal(p)}
            />
          ))}
          {Array.from({ length: pending }).map((_, i) => (
            <li key={`pending-${i}`} className="flex aspect-[4/5] w-36 shrink-0 flex-col items-center justify-center gap-2 rounded-2xl bg-white/60 text-[12px] text-stone">
              <Spinner className="h-5 w-5" />
              {t('admin.photos.processing')}
            </li>
          ))}
        </Reorder.Group>
      )}
    </div>
  );
}

/** Light checkerboard: shows that a cut-out's background is see-through. */
const CHECKER = 'bg-[length:14px_14px] [background-image:conic-gradient(rgba(0,0,0,.045)_90deg,transparent_90deg_180deg,rgba(0,0,0,.045)_180deg_270deg,transparent_270deg)]';

function PhotoTile({
  photo,
  main,
  colors,
  cutout,
  onChange,
  onRemove,
  onMakeMain,
  onCutout,
  onOriginal,
  onRedo,
  onSplit,
}: {
  photo: EditorPhoto;
  main: boolean;
  colors: string[];
  cutout: boolean;
  onChange: (patch: Partial<EditorPhoto>) => void;
  onRemove: () => void;
  onMakeMain: () => void;
  onCutout: () => void;
  onOriginal: () => void;
  onRedo: () => void;
  onSplit: () => void;
}) {
  const t = useT();
  const controls = useDragControls();
  return (
    <Reorder.Item value={photo} dragListener={false} dragControls={controls} className="group/tile relative w-36 shrink-0 list-none" whileDrag={{ scale: 1.04, zIndex: 10 }}>
      <div className={cn('relative aspect-[4/5] overflow-hidden rounded-2xl bg-paper-deep', photo.transparent && CHECKER, main && 'ring-2 ring-ink ring-offset-2 ring-offset-paper')}>
        <Image
          src={photo.url}
          alt={photo.alt ?? ''}
          fill
          sizes="144px"
          loader={uploadLoader}
          placeholder={photo.blurDataUrl ? 'blur' : 'empty'}
          blurDataURL={photo.blurDataUrl ?? undefined}
          className={cn(photo.transparent ? 'object-contain p-3 drop-shadow-[0_10px_10px_rgba(40,30,20,.22)]' : 'object-cover', 'transition-transform duration-500 group-hover/tile:scale-[1.04]')}
          draggable={false}
        />
        {/* Background removal in progress: a scan line sweeps the photo */}
        {photo.working && (
          <span className="absolute inset-0 flex items-end justify-center bg-white/35 pb-9 backdrop-blur-[1px]">
            <motion.span
              aria-hidden
              className="absolute inset-x-0 h-16 -translate-y-1/2 bg-[linear-gradient(180deg,transparent,rgba(125,140,110,.35)_45%,rgba(255,255,255,.95)_50%,rgba(125,140,110,.35)_55%,transparent)]"
              animate={{ top: ['0%', '100%'] }}
              transition={{ duration: 1.2, repeat: Infinity, repeatType: 'reverse', ease: 'easeInOut' }}
            />
            <span className="relative flex items-center gap-1.5 rounded-full bg-ink/80 px-2.5 py-1 text-[10px] font-semibold text-paper">
              <Spinner className="h-3 w-3" /> {t('admin.photos.removing')}
            </span>
          </span>
        )}
        <button
          type="button"
          onPointerDown={(e) => controls.start(e)}
          aria-label={t('admin.photos.drag')}
          className="glass absolute left-1.5 top-1.5 flex h-7 w-7 cursor-grab touch-none items-center justify-center rounded-full active:cursor-grabbing"
        >
          <GripVertical className="h-3.5 w-3.5" />
        </button>
        <button type="button" onClick={onRemove} aria-label={t('admin.photos.remove')} className="glass absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full hover:!bg-danger hover:text-white">
          <X className="h-3.5 w-3.5" />
        </button>
        {main ? (
          <span className="absolute bottom-1.5 left-1.5 max-w-[60%] truncate rounded-full bg-ink px-2 py-0.5 text-[10px] font-semibold text-paper">{t('admin.photos.main')}</span>
        ) : (
          <button type="button" onClick={onMakeMain} title={t('admin.photos.makeMain')} className="glass absolute bottom-1.5 left-1.5 flex h-6 max-w-[60%] items-center gap-1 rounded-full px-2 text-[10px] font-semibold">
            <Star className="h-3 w-3 shrink-0" /> <span className="truncate">{t('admin.photos.makeMain')}</span>
          </button>
        )}
        {!photo.working &&
          (photo.transparent ? (
            photo.original ? (
              <button
                type="button"
                onClick={onOriginal}
                title={t('admin.photos.useOriginal')}
                className="glass absolute bottom-1.5 right-1.5 flex h-6 items-center gap-1 rounded-full px-2 text-[10px] font-semibold transition hover:bg-white"
              >
                <Undo2 className="h-3 w-3" /> {t('admin.photos.original')}
              </button>
            ) : cutout ? (
              <button
                type="button"
                onClick={onRedo}
                title={t('admin.photos.redoHint')}
                className="glass absolute bottom-1.5 right-1.5 flex h-6 items-center gap-1 rounded-full px-2 text-[10px] font-semibold transition hover:bg-white"
              >
                <RotateCw className="h-3 w-3 transition-transform duration-500 hover:rotate-180" /> {t('admin.photos.redo')}
              </button>
            ) : (
              <span className="glass absolute bottom-1.5 right-1.5 rounded-full px-2 py-0.5 text-[10px] font-semibold">{t('admin.photos.cutout')}</span>
            )
          ) : (
            cutout && (
              <button
                type="button"
                onClick={onCutout}
                title={t('admin.photos.removeBg')}
                aria-label={t('admin.photos.removeBg')}
                className="absolute bottom-1.5 right-1.5 flex h-7 items-center gap-1 rounded-full bg-ink px-2 text-[10px] font-semibold text-paper shadow-[0_6px_14px_-6px_rgba(0,0,0,.5)] transition hover:-translate-y-0.5 hover:bg-black"
              >
                <Wand2 className="h-3 w-3" /> {t('admin.photos.removeBgShort')}
              </button>
            )
          ))}
        {/* Automatic separation handles normal uploads. Keep the manual action only for an unprocessed photo,
            so finished tiles stay clean and easy to understand. */}
        {!photo.working && !photo.transparent && cutout && (
          <button type="button" onClick={onSplit} title={t('admin.photos.splitHint')} className="glass absolute bottom-8 right-1.5 flex h-6 items-center gap-1 rounded-full px-2 text-[10px] font-semibold transition hover:bg-white">
            <Scissors className="h-3 w-3" /> {t('admin.photos.split')}
          </button>
        )}
      </div>
      <select
        aria-label={t('admin.photos.colourInPhoto')}
        value={photo.color ?? ''}
        onChange={(e) => onChange({ color: e.target.value || null })}
        className="mt-1.5 h-8 w-full rounded-full border border-ink/10 bg-white/80 px-2.5 text-[12px] outline-none"
      >
        <option value="">{t('admin.photos.allColours')}</option>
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
