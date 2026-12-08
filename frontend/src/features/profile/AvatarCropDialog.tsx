import { ZoomIn, ZoomOut } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';

/** Side of the square crop window in CSS pixels. */
const VIEW = 256;
/** Largest avatar the server keeps (contract: re-encoded to ≤ 512 px). */
const OUTPUT_MAX = 512;
const MAX_ZOOM = 4;

interface Offset {
  x: number;
  y: number;
}

/**
 * Square crop + downscale in the browser, so a 12-megapixel phone photo becomes a
 * ≤ 512 px JPEG before it is uploaded. Drag (or arrow keys) to move, slider to zoom.
 */
export function AvatarCropDialog({
  file,
  onClose,
  onCropped,
  onUnreadable,
  saving,
}: {
  /** The picked image; `null` closes the dialog. */
  file: File | null;
  onClose: () => void;
  onCropped: (file: File) => void;
  onUnreadable: () => void;
  saving: boolean;
}) {
  const { t } = useTranslation();
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState<Offset>({ x: 0, y: 0 });
  const drag = useRef<{ id: number; startX: number; startY: number; origin: Offset } | null>(null);

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    let cancelled = false;
    img.onload = () => {
      if (cancelled) return;
      const base = VIEW / Math.min(img.naturalWidth, img.naturalHeight);
      setZoom(1);
      setOffset({
        x: (VIEW - img.naturalWidth * base) / 2,
        y: (VIEW - img.naturalHeight * base) / 2,
      });
      setImage(img);
    };
    img.onerror = () => {
      if (!cancelled) onUnreadable();
    };
    img.src = url;
    return () => {
      cancelled = true;
      setImage(null);
      URL.revokeObjectURL(url);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only when the file changes
  }, [file]);

  const base = image ? VIEW / Math.min(image.naturalWidth, image.naturalHeight) : 1;
  const scale = base * zoom;
  const width = (image?.naturalWidth ?? 0) * scale;
  const height = (image?.naturalHeight ?? 0) * scale;

  const clamp = (o: Offset, w = width, h = height): Offset => ({
    x: Math.min(0, Math.max(VIEW - w, o.x)),
    y: Math.min(0, Math.max(VIEW - h, o.y)),
  });

  /** Zoom around the centre of the crop window. */
  const changeZoom = (next: number) => {
    if (!image) return;
    const z = Math.min(MAX_ZOOM, Math.max(1, next));
    const ratio = z / zoom;
    const c = VIEW / 2;
    setZoom(z);
    setOffset((o) =>
      clamp(
        { x: c - (c - o.x) * ratio, y: c - (c - o.y) * ratio },
        image.naturalWidth * base * z,
        image.naturalHeight * base * z,
      ),
    );
  };

  const save = () => {
    if (!image) return;
    const side = VIEW / scale; // crop side in source pixels
    const out = Math.max(1, Math.min(OUTPUT_MAX, Math.round(side)));
    const canvas = document.createElement('canvas');
    canvas.width = out;
    canvas.height = out;
    const ctx = canvas.getContext('2d');
    if (!ctx) return onUnreadable();
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, out, out);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, -offset.x / scale, -offset.y / scale, side, side, 0, 0, out, out);
    canvas.toBlob(
      (blob) => {
        if (!blob) return onUnreadable();
        onCropped(new File([blob], 'avatar.jpg', { type: 'image/jpeg' }));
      },
      'image/jpeg',
      0.9,
    );
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 24 : 8;
    const moves: Record<string, Offset> = {
      ArrowLeft: { x: step, y: 0 },
      ArrowRight: { x: -step, y: 0 },
      ArrowUp: { x: 0, y: step },
      ArrowDown: { x: 0, y: -step },
    };
    const move = moves[e.key];
    if (move) {
      e.preventDefault();
      setOffset((o) => clamp({ x: o.x + move.x, y: o.y + move.y }));
    } else if (e.key === '+' || e.key === '=') changeZoom(zoom + 0.2);
    else if (e.key === '-') changeZoom(zoom - 0.2);
  };

  return (
    <Dialog
      open={file !== null}
      onOpenChange={(next) => !next && !saving && onClose()}
      title={t('settings:avatar.crop.title')}
      description={t('settings:avatar.crop.text')}
      dismissible={!saving}
      footer={
        <>
          <Button onClick={onClose} disabled={saving}>
            {t('common:cancel')}
          </Button>
          <Button variant="primary" onClick={save} disabled={!image} loading={saving}>
            {t('settings:avatar.crop.save')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col items-center gap-4">
        <div
          role="img"
          tabIndex={0}
          aria-label={t('settings:avatar.crop.area')}
          onKeyDown={onKeyDown}
          onPointerDown={(e) => {
            if (!image) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { id: e.pointerId, startX: e.clientX, startY: e.clientY, origin: offset };
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d || d.id !== e.pointerId) return;
            setOffset(
              clamp({
                x: d.origin.x + e.clientX - d.startX,
                y: d.origin.y + e.clientY - d.startY,
              }),
            );
          }}
          onPointerUp={() => (drag.current = null)}
          onPointerCancel={() => (drag.current = null)}
          onWheel={(e) => changeZoom(zoom - e.deltaY * 0.002)}
          className="bg-subtle relative cursor-grab touch-none overflow-hidden rounded-xl select-none active:cursor-grabbing"
          style={{ width: VIEW, height: VIEW }}
        >
          {image && (
            <img
              src={image.src}
              alt=""
              draggable={false}
              className="pointer-events-none absolute top-0 left-0 max-w-none"
              style={{
                width,
                height,
                transform: `translate3d(${offset.x}px, ${offset.y}px, 0)`,
              }}
            />
          )}
          {/* Round guide: avatars are shown as circles. */}
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 rounded-full shadow-[0_0_0_999px_var(--overlay)] ring-2 ring-white/80"
          />
        </div>
        <label className="flex w-full max-w-64 items-center gap-3">
          <span className="sr-only">{t('settings:avatar.crop.zoom')}</span>
          <ZoomOut aria-hidden className="text-muted size-4 shrink-0" />
          <input
            type="range"
            min={1}
            max={MAX_ZOOM}
            step={0.01}
            value={zoom}
            disabled={!image}
            onChange={(e) => changeZoom(Number(e.target.value))}
            className="accent-brand h-6 min-w-0 flex-1 cursor-pointer"
          />
          <ZoomIn aria-hidden className="text-muted size-4 shrink-0" />
        </label>
      </div>
    </Dialog>
  );
}
