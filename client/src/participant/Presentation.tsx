// The lunch presentation on guests' phones: the big-screen slides on a scaled 16:9 canvas.
// Opens at the time set in Settings (default 1:30pm). Results only appear once revealed; no download links.
import { useEffect, useRef, useState } from 'react';
import { Empty, Loading } from '../components/ui';
import { fmtTime } from '../lib/format';
import { SlideView } from '../present/slides';
import { PageHeader } from './bits';
import { usePhoneDeck, type PState } from './data';

const W = 1920;
const H = 1080;

/** Fixed 1920×1080 slide scaled to the width of its box. */
function PhoneStage({ children }: { children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.2);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setScale(Math.min(el.clientWidth / W, (window.innerHeight * 0.8) / H));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    window.addEventListener('resize', fit);
    return () => { ro.disconnect(); window.removeEventListener('resize', fit); };
  }, []);
  return (
    <div ref={box} className="relative w-full overflow-hidden rounded-2xl bg-black" style={{ height: H * scale }}>
      <div className="grain absolute left-1/2 top-0 overflow-hidden bg-ink text-fg" style={{ width: W, height: H, transform: `translateX(-50%) scale(${scale})`, transformOrigin: 'top center' }}>
        {children}
      </div>
    </div>
  );
}

export function PresentationPage({ st }: { st: PState }) {
  const deck = usePhoneDeck();
  const [i, setI] = useState(0);
  const touch = useRef<number | null>(null);
  const header = <PageHeader eyebrow="Lunch" title="The presentation" />;
  if (deck.isLoading) return <Loading />;
  const d = deck.data;
  if (!d?.enabled) return <div>{header}<div className="px-5"><Empty title="The presentation isn’t on phones today" /></div></div>;
  if (!d.open) return <div>{header}<div className="px-5"><Empty icon="🎬" title={`Opens at ${fmtTime(d.opensAt)}`} body="Every team’s challenges, on your phone — once lunch is underway." /></div></div>;
  const slides = d.slides;
  if (!slides.length) return <div>{header}<div className="px-5"><Empty title="Nothing to show yet" /></div></div>;
  const idx = Math.min(i, slides.length - 1);
  const go = (n: number) => setI(Math.max(0, Math.min(slides.length - 1, n)));
  return (
    <div>
      {header}
      <div className="space-y-3 px-3">
        <div
          onTouchStart={(e) => { touch.current = e.touches[0].clientX; }}
          onTouchEnd={(e) => {
            if (touch.current === null) return;
            const dx = e.changedTouches[0].clientX - touch.current;
            touch.current = null;
            if (Math.abs(dx) > 40) go(idx + (dx < 0 ? 1 : -1));
          }}
        >
          <PhoneStage>
            <SlideView key={idx} slide={slides[idx] as never} logoUrl={d.logoUrl ?? '/brand/wndrr-logo-white.png'} trophyFallback={d.trophyUrl ?? null} />
          </PhoneStage>
        </div>
        <div className="flex items-center justify-between gap-3">
          <button onClick={() => go(idx - 1)} disabled={idx === 0} className="h-12 w-20 rounded-2xl bg-white/10 text-xl font-bold disabled:opacity-30" aria-label="Previous slide">←</button>
          <div className="text-sm font-bold tabular text-mute">{idx + 1} / {slides.length}</div>
          <button onClick={() => go(idx + 1)} disabled={idx === slides.length - 1} className="h-12 w-20 rounded-2xl bg-gold text-xl font-bold text-ink disabled:opacity-30" aria-label="Next slide">→</button>
        </div>
        <div className="text-center text-xs text-mute">Swipe or tap the arrows · turn your phone sideways for a bigger view{st.event.resultsRevealed ? '' : ' · results appear once they’re revealed'}</div>
      </div>
    </div>
  );
}
