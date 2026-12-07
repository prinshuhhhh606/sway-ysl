import { useState } from 'react';
import { Check, RotateCw, X } from 'lucide-react';
import { resolveMediaUrl } from '../../utils/mediaUrl';

interface ImageCropRotateModalProps {
  imageUrl: string;
  onClose: () => void;
  onSaveFile: (file: File) => Promise<void>;
}

type AspectMode = 'original' | 'square' | '4:3' | '16:9';

export function ImageCropRotateModal({
  imageUrl,
  onClose,
  onSaveFile,
}: ImageCropRotateModalProps) {
  const [rotation, setRotation] = useState(0);
  const [aspect, setAspect] = useState<AspectMode>('original');
  const [saving, setSaving] = useState(false);

  const handleApply = async () => {
    setSaving(true);
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Image load error'));
        img.src = resolveMediaUrl(imageUrl);
      });

      const rad = (rotation * Math.PI) / 180;
      const rotatedSideways = rotation % 180 !== 0;
      const rotW = rotatedSideways ? img.height : img.width;
      const rotH = rotatedSideways ? img.width : img.height;

      const rotCanvas = document.createElement('canvas');
      rotCanvas.width = rotW;
      rotCanvas.height = rotH;
      const rctx = rotCanvas.getContext('2d');
      if (!rctx) throw new Error('Canvas unavailable');
      rctx.translate(rotW / 2, rotH / 2);
      rctx.rotate(rad);
      rctx.drawImage(img, -img.width / 2, -img.height / 2);

      let cropW = rotW;
      let cropH = rotH;
      if (aspect === 'square') {
        const s = Math.min(rotW, rotH);
        cropW = s;
        cropH = s;
      } else if (aspect === '4:3') {
        if (rotW / rotH > 4 / 3) cropW = Math.round((rotH * 4) / 3);
        else cropH = Math.round((rotW * 3) / 4);
      } else if (aspect === '16:9') {
        if (rotW / rotH > 16 / 9) cropW = Math.round((rotH * 16) / 9);
        else cropH = Math.round((rotW * 9) / 16);
      }

      const sx = Math.floor((rotW - cropW) / 2);
      const sy = Math.floor((rotH - cropH) / 2);

      const outCanvas = document.createElement('canvas');
      const maxDim = 1400;
      const scale = Math.min(1, maxDim / Math.max(cropW, cropH));
      outCanvas.width = Math.round(cropW * scale);
      outCanvas.height = Math.round(cropH * scale);
      const octx = outCanvas.getContext('2d');
      if (!octx) throw new Error('Canvas unavailable');
      octx.drawImage(rotCanvas, sx, sy, cropW, cropH, 0, 0, outCanvas.width, outCanvas.height);

      const blob = await new Promise<Blob>((resolve, reject) => {
        outCanvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Compression failed'))),
          'image/jpeg',
          0.86
        );
      });
      const editedFile = new File([blob], `edited-${Date.now()}.jpg`, { type: 'image/jpeg' });
      await onSaveFile(editedFile);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
      <div className="seller-card w-full max-w-lg overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
          <h3 className="font-bold text-gray-900">Crop & Rotate Product Image</h3>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-gray-900">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          <div className="flex h-64 items-center justify-center overflow-hidden rounded-xl bg-slate-100">
            <img
              src={resolveMediaUrl(imageUrl)}
              alt="Preview"
              style={{ transform: `rotate(${rotation}deg)` }}
              className="max-h-56 max-w-full rounded-lg object-contain transition-transform duration-200"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setRotation((r) => (r + 90) % 360)}
              className="seller-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold"
            >
              <RotateCw className="h-3.5 w-3.5" />
              <span>Rotate 90° ({rotation}°)</span>
            </button>

            <div className="flex items-center gap-1.5">
              {(['original', 'square', '4:3', '16:9'] as AspectMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setAspect(mode)}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                    aspect === mode
                      ? 'border-orange-500 bg-orange-500 text-white'
                      : 'border-slate-200 bg-white text-slate-700'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="seller-btn-secondary rounded-xl px-4 py-2 text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleApply}
              disabled={saving}
              className="seller-btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold"
            >
              <Check className="h-3.5 w-3.5" />
              <span>{saving ? 'Applying...' : 'Apply & Upload'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
