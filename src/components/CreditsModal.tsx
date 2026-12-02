import React, { useState } from 'react';
import { Check, Coins, Plus, X } from 'lucide-react';

interface CreditsModalProps {
  open: boolean;
  credits: number;
  onAddCredits: (amount: number) => void;
  onClose: () => void;
}

const CREDIT_PRESETS = [
  { amount: 50, label: 'Pacote Inicial', detail: 'Ideal para clipes avulsos e legendas' },
  { amount: 200, label: 'Pacote Criador', detail: 'Cortes semanais e dublagem multilíngue' },
  { amount: 500, label: 'Pacote Estúdio', detail: 'Produção contínua e múltiplas versões' },
];

export function CreditsModal({
  open,
  credits,
  onAddCredits,
  onClose,
}: CreditsModalProps) {
  const [selectedAmount, setSelectedAmount] = useState<number>(200);
  const [customAmount, setCustomAmount] = useState<string>('');
  const [addedNotice, setAddedNotice] = useState<string | null>(null);

  if (!open) return null;

  const parsedCustom = Number(customAmount);
  const effectiveAmount =
    customAmount.trim() !== '' && Number.isFinite(parsedCustom) && parsedCustom > 0
      ? Math.min(10000, Math.round(parsedCustom))
      : selectedAmount;

  const handleConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (effectiveAmount <= 0) return;
    onAddCredits(effectiveAmount);
    setAddedNotice(`${effectiveAmount} créditos adicionados ao saldo.`);
    setCustomAmount('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="credits-modal-title"
    >
      <div className="w-full max-w-md rounded-xl border border-zinc-800 bg-[#111114] p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800/80 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600/20 text-indigo-400">
              <Coins className="h-4 w-4" />
            </div>
            <div>
              <h2
                id="credits-modal-title"
                className="text-base font-semibold text-zinc-100"
              >
                Adicionar Créditos
              </h2>
              <p className="text-xs text-zinc-400 tabular-nums">
                Saldo atual: {credits} créditos
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setAddedNotice(null);
              onClose();
            }}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 transition-colors cursor-pointer"
            aria-label="Fechar janela"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleConfirm} className="mt-5 space-y-4">
          <div className="space-y-2">
            {CREDIT_PRESETS.map((preset) => {
              const active =
                customAmount.trim() === '' && selectedAmount === preset.amount;
              return (
                <button
                  key={preset.amount}
                  type="button"
                  onClick={() => {
                    setCustomAmount('');
                    setSelectedAmount(preset.amount);
                    setAddedNotice(null);
                  }}
                  className={`flex w-full items-center justify-between rounded-lg border px-4 py-3 text-left transition-colors cursor-pointer ${
                    active
                      ? 'border-indigo-500 bg-indigo-950/30 text-white'
                      : 'border-zinc-800 bg-[#09090B] text-zinc-300 hover:border-zinc-700'
                  }`}
                >
                  <div>
                    <p className="text-sm font-medium text-zinc-100">
                      {preset.label}
                    </p>
                    <p className="text-xs text-zinc-400">{preset.detail}</p>
                  </div>
                  <span className="font-mono text-sm font-semibold text-indigo-300 tabular-nums">
                    +{preset.amount}
                  </span>
                </button>
              );
            })}
          </div>

          <div>
            <label
              htmlFor="custom-credits-input"
              className="mb-1.5 block text-xs font-medium text-zinc-400"
            >
              Ou informe uma quantidade personalizada
            </label>
            <input
              id="custom-credits-input"
              type="number"
              min={1}
              max={10000}
              value={customAmount}
              onChange={(e) => {
                setCustomAmount(e.target.value);
                setAddedNotice(null);
              }}
              placeholder="Ex.: 100"
              className="w-full rounded-lg border border-zinc-800 bg-[#09090B] px-3.5 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none tabular-nums"
            />
          </div>

          {addedNotice && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-800/60 bg-emerald-950/30 px-3.5 py-2.5 text-xs text-emerald-300">
              <Check className="h-4 w-4 shrink-0 text-emerald-400" />
              <span>{addedNotice}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => {
                setAddedNotice(null);
                onClose();
              }}
              className="rounded-lg border border-zinc-800 px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-900 transition-colors cursor-pointer"
            >
              Fechar
            </button>
            <button
              type="submit"
              disabled={effectiveAmount <= 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50 transition-colors cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Adicionar +{effectiveAmount}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
