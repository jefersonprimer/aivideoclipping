import React from 'react';
import { Move, RotateCcw } from 'lucide-react';
import type { BorderImageTransform } from '../../types/studio';
import { sanitizeClientBorderImageTransform } from './pipOverlayUtils';

interface BorderTransformControlsProps {
  value?: Partial<BorderImageTransform> | null;
  accent?: 'indigo' | 'white';
  editingOnStage?: boolean;
  onToggleStageEdit?: () => void;
  onChange: (next: BorderImageTransform) => void;
}

export function BorderTransformControls({
  value,
  accent = 'indigo',
  editingOnStage = false,
  onToggleStageEdit,
  onChange,
}: BorderTransformControlsProps) {
  const tx = sanitizeClientBorderImageTransform(value);
  const accentSlider = accent === 'white' ? 'accent-white' : 'accent-indigo-500';
  const uniformScalePct = Math.round(((tx.width + tx.height) / 2) * 100);

  const patchTx = (partial: Partial<BorderImageTransform>) => {
    onChange(sanitizeClientBorderImageTransform({ ...tx, ...partial }));
  };

  const applyUniformScale = (nextScalePct: number) => {
    const targetScale = Math.max(0.2, Math.min(2.0, nextScalePct / 100));
    const avg = Math.max(0.1, (tx.width + tx.height) / 2);
    const ratio = targetScale / avg;
    const nextW = Math.max(0.2, Math.min(2.0, tx.width * ratio));
    const nextH = Math.max(0.2, Math.min(2.0, tx.height * ratio));
    const cx = tx.x + tx.width / 2;
    const cy = tx.y + tx.height / 2;
    patchTx({
      x: cx - nextW / 2,
      y: cy - nextH / 2,
      width: nextW,
      height: nextH,
    });
  };

  return (
    <div className="space-y-2.5 border-t border-zinc-800/80 pt-2.5">
      {onToggleStageEdit && (
        <button
          type="button"
          onClick={onToggleStageEdit}
          className={`flex w-full items-center justify-center gap-1.5 rounded-lg border py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
            editingOnStage
              ? accent === 'white'
                ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                : 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
              : 'border-zinc-700 bg-[#09090B] text-zinc-200 hover:border-zinc-500 hover:text-white'
          }`}
        >
          <Move className="h-3.5 w-3.5" />
          <span>
            {editingOnStage
              ? 'Editando borda no palco (clique para concluir)'
              : 'Ajustar no palco (Arrastar / Redimensionar)'}
          </span>
        </button>
      )}

      <div className="space-y-1">
        <div className="flex items-center justify-between text-[11px] text-zinc-400">
          <span>Escala da moldura</span>
          <span className="font-mono text-zinc-200 tabular-nums">{uniformScalePct}%</span>
        </div>
        <input
          type="range"
          min={50}
          max={150}
          step={1}
          value={Math.max(50, Math.min(150, uniformScalePct))}
          onChange={(e) => applyUniformScale(Number(e.target.value))}
          className={`w-full ${accentSlider} cursor-pointer`}
        />
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[10px] text-zinc-400">
            <span>Largura</span>
            <span className="font-mono text-zinc-200 tabular-nums">
              {Math.round(tx.width * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={50}
            max={160}
            step={1}
            value={Math.max(50, Math.min(160, Math.round(tx.width * 100)))}
            onChange={(e) => {
              const nextW = Number(e.target.value) / 100;
              const cx = tx.x + tx.width / 2;
              patchTx({ width: nextW, x: cx - nextW / 2 });
            }}
            className={`w-full ${accentSlider} cursor-pointer`}
          />
        </div>
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[10px] text-zinc-400">
            <span>Altura</span>
            <span className="font-mono text-zinc-200 tabular-nums">
              {Math.round(tx.height * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={50}
            max={160}
            step={1}
            value={Math.max(50, Math.min(160, Math.round(tx.height * 100)))}
            onChange={(e) => {
              const nextH = Number(e.target.value) / 100;
              const cy = tx.y + tx.height / 2;
              patchTx({ height: nextH, y: cy - nextH / 2 });
            }}
            className={`w-full ${accentSlider} cursor-pointer`}
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[10px] text-zinc-400">
            <span>Posição X</span>
            <span className="font-mono text-zinc-200 tabular-nums">
              {Math.round(tx.x * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={-50}
            max={50}
            step={1}
            value={Math.max(-50, Math.min(50, Math.round(tx.x * 100)))}
            onChange={(e) => patchTx({ x: Number(e.target.value) / 100 })}
            className={`w-full ${accentSlider} cursor-pointer`}
          />
        </div>
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[10px] text-zinc-400">
            <span>Posição Y</span>
            <span className="font-mono text-zinc-200 tabular-nums">
              {Math.round(tx.y * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={-50}
            max={50}
            step={1}
            value={Math.max(-50, Math.min(50, Math.round(tx.y * 100)))}
            onChange={(e) => patchTx({ y: Number(e.target.value) / 100 })}
            className={`w-full ${accentSlider} cursor-pointer`}
          />
        </div>
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between text-[10px] text-zinc-400">
          <span>Opacidade da moldura</span>
          <span className="font-mono text-zinc-200 tabular-nums">
            {Math.round((tx.opacity ?? 1) * 100)}%
          </span>
        </div>
        <input
          type="range"
          min={10}
          max={100}
          step={5}
          value={Math.round((tx.opacity ?? 1) * 100)}
          onChange={(e) => patchTx({ opacity: Number(e.target.value) / 100 })}
          className={`w-full ${accentSlider} cursor-pointer`}
        />
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={() =>
            patchTx({
              x: (1 - tx.width) / 2,
              y: (1 - tx.height) / 2,
            })
          }
          className="rounded-lg border border-zinc-800 bg-[#09090B] py-1 text-[10px] font-medium text-zinc-300 hover:bg-zinc-900 hover:text-white transition-colors cursor-pointer"
        >
          Centralizar
        </button>
        <button
          type="button"
          onClick={() =>
            onChange({ x: 0, y: 0, width: 1, height: 1, opacity: 1 })
          }
          className="inline-flex items-center justify-center gap-1 rounded-lg border border-zinc-800 bg-[#09090B] py-1 text-[10px] font-medium text-zinc-300 hover:bg-zinc-900 hover:text-white transition-colors cursor-pointer"
        >
          <RotateCcw className="h-3 w-3" />
          <span>Resetar 100%</span>
        </button>
      </div>
    </div>
  );
}
