import React from 'react';
import type { StageAlignmentGuide } from './stageAlignmentUtils';

interface StageAlignmentGuidesOverlayProps {
  guides: StageAlignmentGuide[];
}

export const StageAlignmentGuidesOverlay: React.FC<StageAlignmentGuidesOverlayProps> = ({
  guides,
}) => {
  if (guides.length === 0) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-30 overflow-hidden"
    >
      {guides.map((guide) => {
        const isAligned = guide.state === 'aligned';
        if (guide.orientation === 'vertical') {
          const isCenter = guide.scope === 'stage_center';
          const topPct = guide.y1 * 100;
          const heightPct = Math.max(0.5, (guide.y2 - guide.y1) * 100);
          return (
            <React.Fragment key={guide.id}>
              {isAligned ? (
                <div
                  style={{
                    left: `${guide.x * 100}%`,
                    top: `${topPct}%`,
                    height: `${heightPct}%`,
                  }}
                  className={`absolute w-px -translate-x-1/2 ${
                    isCenter
                      ? 'bg-cyan-400/95 shadow-[0_0_6px_rgba(0,0,0,0.95)]'
                      : 'bg-rose-400/90 shadow-[0_0_6px_rgba(0,0,0,0.95)]'
                  }`}
                />
              ) : (
                <div
                  style={{
                    left: `${guide.x * 100}%`,
                    top: `${topPct}%`,
                    height: `${heightPct}%`,
                  }}
                  className={`absolute w-0 -translate-x-1/2 border-l border-dashed ${
                    isCenter
                      ? 'border-cyan-300/85 drop-shadow-[0_0_4px_rgba(0,0,0,0.95)]'
                      : 'border-rose-300/85 drop-shadow-[0_0_4px_rgba(0,0,0,0.95)]'
                  }`}
                />
              )}
              {isAligned &&
                !isCenter &&
                guide.gapY1 !== undefined &&
                guide.gapY2 !== undefined && (
                  <div
                    style={{
                      left: `${guide.x * 100}%`,
                      top: `${guide.gapY1 * 100}%`,
                      height: `${Math.max(0.5, (guide.gapY2 - guide.gapY1) * 100)}%`,
                    }}
                    className="absolute w-[2px] -translate-x-1/2 bg-rose-400 shadow-[0_0_6px_rgba(244,63,94,0.6)]"
                  />
                )}
              {isAligned && !isCenter && (
                <>
                  <div
                    style={{ left: `${guide.x * 100}%`, top: `${topPct}%` }}
                    className="absolute h-px w-2 -translate-x-1/2 bg-rose-400 shadow-[0_0_4px_rgba(0,0,0,0.9)]"
                  />
                  <div
                    style={{
                      left: `${guide.x * 100}%`,
                      top: `${guide.y2 * 100}%`,
                    }}
                    className="absolute h-px w-2 -translate-x-1/2 -translate-y-px bg-rose-400 shadow-[0_0_4px_rgba(0,0,0,0.9)]"
                  />
                </>
              )}
            </React.Fragment>
          );
        }

        const isCenter = guide.scope === 'stage_center';
        const leftPct = guide.x1 * 100;
        const widthPct = Math.max(0.5, (guide.x2 - guide.x1) * 100);
        return (
          <React.Fragment key={guide.id}>
            {isAligned ? (
              <div
                style={{
                  top: `${guide.y * 100}%`,
                  left: `${leftPct}%`,
                  width: `${widthPct}%`,
                }}
                className={`absolute h-px -translate-y-1/2 ${
                  isCenter
                    ? 'bg-cyan-400/95 shadow-[0_0_6px_rgba(0,0,0,0.95)]'
                    : 'bg-rose-400/90 shadow-[0_0_6px_rgba(0,0,0,0.95)]'
                }`}
              />
            ) : (
              <div
                style={{
                  top: `${guide.y * 100}%`,
                  left: `${leftPct}%`,
                  width: `${widthPct}%`,
                }}
                className={`absolute h-0 -translate-y-1/2 border-t border-dashed ${
                  isCenter
                    ? 'border-cyan-300/85 drop-shadow-[0_0_4px_rgba(0,0,0,0.95)]'
                    : 'border-rose-300/85 drop-shadow-[0_0_4px_rgba(0,0,0,0.95)]'
                }`}
              />
            )}
            {isAligned &&
              !isCenter &&
              guide.gapX1 !== undefined &&
              guide.gapX2 !== undefined && (
                <div
                  style={{
                    top: `${guide.y * 100}%`,
                    left: `${guide.gapX1 * 100}%`,
                    width: `${Math.max(0.5, (guide.gapX2 - guide.gapX1) * 100)}%`,
                  }}
                  className="absolute h-[2px] -translate-y-1/2 bg-rose-400 shadow-[0_0_6px_rgba(244,63,94,0.6)]"
                />
              )}
            {isAligned && !isCenter && (
              <>
                <div
                  style={{ top: `${guide.y * 100}%`, left: `${leftPct}%` }}
                  className="absolute h-2 w-px -translate-y-1/2 bg-rose-400 shadow-[0_0_4px_rgba(0,0,0,0.9)]"
                />
                <div
                  style={{
                    top: `${guide.y * 100}%`,
                    left: `${guide.x2 * 100}%`,
                  }}
                  className="absolute h-2 w-px -translate-x-px -translate-y-1/2 bg-rose-400 shadow-[0_0_4px_rgba(0,0,0,0.9)]"
                />
              </>
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
};
