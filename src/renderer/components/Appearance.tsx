// Settings → Appearance: the look (Aurora / Classic), the user's own colors and the app icon.
import { useEffect, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, ImagePlus, Maximize2, Palette, RotateCcw, Sparkles } from 'lucide-react';
import { useStore } from '../store';
import { Modal, Segmented, Toggle } from './ui';
import { COLOR_FIELDS, effectiveColors, PALETTES, THEMES, validHex } from '../lib/theme';
import type { ColorKey, CustomColors, ThemeId } from '../../shared/model';
import { APP_ICONS, type AppIconChoice } from '../../shared/icons';
import { ICON_ART } from '../lib/appIcons';

function ThemePreview({ id, colors }: { id: ThemeId; colors: Record<ColorKey, string> }) {
  return (
    <div
      className={`theme-preview ${id}`}
      style={{ ['--pv-accent' as any]: colors.accent, ['--pv-accent2' as any]: colors.accent2, ['--pv-bg' as any]: colors.background, ['--pv-surface' as any]: colors.surface }}
      aria-hidden
    >
      <div className="pv-side">
        <i className="on" />
        <i />
        <i />
        <i />
      </div>
      <div className="pv-main">
        <div className="pv-title" />
        <div className="pv-row">
          <div className="pv-card">
            <b />
          </div>
          <div className="pv-card">
            <b />
          </div>
          <div className="pv-card">
            <b />
          </div>
        </div>
        <div className="pv-row" style={{ gridTemplateColumns: '2fr 1fr' }}>
          <div className="pv-card">
            <b />
          </div>
          <div className="pv-card" />
        </div>
      </div>
    </div>
  );
}

const sameColors = (a: CustomColors, b: CustomColors) => {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((k) => (a as any)[k]?.toLowerCase() === (b as any)[k]?.toLowerCase());
};

function ColorField({ k, label, help, value, custom, onChange, onReset }: {
  k: ColorKey;
  label: string;
  help: string;
  value: string;
  custom: boolean;
  onChange: (v: string) => void;
  onReset: () => void;
}) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <div className="color-field">
      <label className="color-swatch" style={{ background: value }} title={`Pick a color for ${label.toLowerCase()}`}>
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} aria-label={`${label} color`} />
      </label>
      <div className="cf-text">
        <div className="cf-label">
          {label}
          {custom && (
            <button className="icon-btn" style={{ width: 22, height: 22 }} title="Back to the look's own color" aria-label={`Reset ${label}`} onClick={onReset}>
              <RotateCcw size={12} />
            </button>
          )}
        </div>
        <div className="cf-help">{help}</div>
      </div>
      <input
        className="input color-hex"
        value={text}
        spellCheck={false}
        maxLength={7}
        aria-label={`${label} hex`}
        data-key={k}
        onChange={(e) => {
          const v = e.target.value.trim();
          setText(v);
          const full = v.startsWith('#') ? v : `#${v}`;
          if (validHex(full)) onChange(full.toLowerCase());
        }}
        onBlur={() => setText(value)}
      />
    </div>
  );
}

const ICON_PX = 512;

function drawIcon(canvas: HTMLCanvasElement, img: HTMLImageElement, fit: 'fill' | 'fit', round: boolean) {
  const ctx = canvas.getContext('2d')!;
  canvas.width = ICON_PX;
  canvas.height = ICON_PX;
  ctx.clearRect(0, 0, ICON_PX, ICON_PX);
  ctx.save();
  if (round) {
    ctx.beginPath();
    ctx.roundRect(0, 0, ICON_PX, ICON_PX, ICON_PX * 0.22);
    ctx.clip();
  }
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const scale = fit === 'fill' ? Math.max(ICON_PX / w, ICON_PX / h) : Math.min(ICON_PX / w, ICON_PX / h);
  const dw = w * scale;
  const dh = h * scale;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, (ICON_PX - dw) / 2, (ICON_PX - dh) / 2, dw, dh);
  ctx.restore();
}

function IconPickerModal({ image, onClose }: { image: HTMLImageElement; onClose: () => void }) {
  const toast = useStore((s) => s.toast);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [fit, setFit] = useState<'fill' | 'fit'>(image.naturalWidth === image.naturalHeight ? 'fit' : 'fill');
  const [round, setRound] = useState(true);
  const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!canvas.current) return;
    drawIcon(canvas.current, image, fit, round);
    try {
      setPreview(canvas.current.toDataURL('image/png'));
    } catch {
      setPreview('');
    }
  }, [image, fit, round]);
  const apply = async () => {
    if (!preview) {
      toast({ kind: 'error', title: "That picture can't be used", body: 'Try a PNG or JPG file.' });
      return;
    }
    setBusy(true);
    try {
      const next = await window.rlj.iconSet(preview);
      if (!next) throw new Error('not saved');
      useStore.setState({ appIcon: next });
      toast({ kind: 'success', title: 'App icon changed', body: iconPlaces() });
      onClose();
    } catch {
      toast({ kind: 'error', title: "Couldn't change the icon", body: 'Try another picture.' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title="New app icon"
      subtitle="Pick how the picture fills the square. It's saved in your data folder, so the original file can be moved or deleted."
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy || !preview} onClick={apply}>
            <Check size={15} /> Use this icon
          </button>
        </>
      }
    >
      <div className="icon-crop">
        <canvas ref={canvas} />
        <div style={{ flex: 1, minWidth: 180 }}>
          <div className="label" style={{ marginBottom: 6 }}>
            Picture
          </div>
          <Segmented
            value={fit}
            onChange={setFit}
            options={[
              { value: 'fill', label: 'Fill the square' },
              { value: 'fit', label: 'Show all of it' },
            ]}
          />
          <div style={{ marginTop: 6 }}>
            <Toggle title="Rounded corners" on={round} onChange={setRound} />
          </div>
          {preview && (
            <div className="small-previews" title="How it looks small (taskbar, tray)">
              <img src={preview} width={48} height={48} alt="" />
              <img src={preview} width={32} height={32} alt="" />
              <img src={preview} width={16} height={16} alt="" />
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

interface IconOption {
  id: AppIconChoice;
  name: string;
  desc: string;
  art: string;
}

/** Use this icon; true when it's in use now. */
async function chooseAppIcon(o: IconOption) {
  const next = await window.rlj.iconChoose(o.id).catch(() => null);
  if (!next) {
    useStore.getState().toast({ kind: 'error', title: "Couldn't change the icon", body: 'Try again, or pick another one.' });
    return false;
  }
  useStore.setState({ appIcon: next });
  useStore.getState().toast({ kind: 'success', title: `App icon: ${o.name}`, body: iconPlaces() });
  return true;
}

const iconPlaces = () =>
  window.rlj.platform === 'win32'
    ? 'Used for the window, the taskbar, the tray and your RL Journal NewPath shortcuts. Windows can take a moment to show it on shortcuts.'
    : 'Used for the window, the tray and the app menu. Your desktop can take a moment to show it in the menu.';

/** An icon shown big, with how it looks in the taskbar and the tray; the arrows go to the other icons. */
function IconViewModal({ options, start, current, onClose }: { options: IconOption[]; start: AppIconChoice; current: AppIconChoice; onClose: () => void }) {
  const [at, setAt] = useState(() => Math.max(0, options.findIndex((o) => o.id === start)));
  const icon = options[Math.min(at, options.length - 1)];
  const go = (by: number) => setAt((i) => (i + by + options.length) % options.length);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') setAt((i) => (i - 1 + options.length) % options.length);
      if (e.key === 'ArrowRight') setAt((i) => (i + 1) % options.length);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [options.length]);
  const inUse = icon.id === current;
  return (
    <Modal
      title={icon.name}
      subtitle={icon.desc}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            Close
          </button>
          <button className="btn primary" disabled={inUse} onClick={async () => (await chooseAppIcon(icon)) && onClose()}>
            <Check size={15} /> {inUse ? 'In use' : 'Use this icon'}
          </button>
        </>
      }
    >
      <div className="icon-view">
        <button className="icon-btn" title="Previous icon" aria-label="Previous icon" onClick={() => go(-1)}>
          <ChevronLeft size={22} />
        </button>
        <img src={icon.art} alt={icon.name} draggable={false} />
        <button className="icon-btn" title="Next icon" aria-label="Next icon" onClick={() => go(1)}>
          <ChevronRight size={22} />
        </button>
      </div>
      <div className="icon-sizes">
        {[
          [64, 'Desktop'],
          [36, 'Taskbar'],
          [18, 'Tray'],
        ].map(([px, where]) => (
          <div key={where}>
            <img src={icon.art} width={px} height={px} alt="" draggable={false} />
            <span className="tiny muted">{where}</span>
          </div>
        ))}
      </div>
    </Modal>
  );
}

function AppIconCard() {
  const appIcon = useStore((s) => s.appIcon);
  const toast = useStore((s) => s.toast);
  const file = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<HTMLImageElement | null>(null);
  const [viewing, setViewing] = useState<AppIconChoice | null>(null);
  const options: IconOption[] = [
    ...APP_ICONS.map((i) => ({ id: i.id, name: i.name, desc: i.desc, art: ICON_ART[i.id] })),
    ...(appIcon.custom ? [{ id: 'custom' as const, name: 'Your picture', desc: 'The picture you picked yourself.', art: appIcon.custom }] : []),
  ];
  const choose = (f: File | undefined) => {
    if (!f) return;
    if (f.size > 25_000_000) {
      toast({ kind: 'error', title: 'That picture is too big', body: 'Pick one under 25 MB.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => setPicked(img);
      img.onerror = () => toast({ kind: 'error', title: "That file isn't a picture the app can read", body: 'Try PNG, JPG, WebP, GIF or SVG.' });
      img.src = String(reader.result);
    };
    reader.readAsDataURL(f);
  };
  return (
    <div className="card">
      <div className="row between" style={{ gap: 16, flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 220 }}>
          <div style={{ fontWeight: 600 }}>App icon</div>
          <div className="muted small" style={{ marginTop: 2 }}>
            Pick an icon, or use any picture of your own. {iconPlaces()}
          </div>
        </div>
        <button className="btn" onClick={() => file.current?.click()}>
          <ImagePlus size={15} /> {appIcon.custom ? 'Another picture…' : 'Your own picture…'}
        </button>
      </div>
      <div className="icon-picks">
        {options.map((o) => {
          const on = appIcon.choice === o.id;
          return (
            <div key={o.id} className={`icon-pick ${on ? 'on' : ''}`} data-icon={o.id}>
              <button className="ip-use" aria-pressed={on} title={on ? `${o.name} is in use` : `Use ${o.name}`} onClick={() => !on && void chooseAppIcon(o)}>
                <img src={o.art} alt="" draggable={false} />
                <span className="ip-name">
                  {o.name}
                  {on && <Check size={14} />}
                </span>
              </button>
              <button className="icon-btn ip-view" title="See it bigger" aria-label={`See ${o.name} bigger`} onClick={() => setViewing(o.id)}>
                <Maximize2 size={14} />
              </button>
            </div>
          );
        })}
      </div>
      <input
        ref={file}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/bmp,image/svg+xml,image/x-icon"
        style={{ display: 'none' }}
        onChange={(e) => {
          choose(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      {picked && <IconPickerModal image={picked} onClose={() => setPicked(null)} />}
      {viewing && <IconViewModal options={options} start={viewing} current={appIcon.choice} onClose={() => setViewing(null)} />}
    </div>
  );
}

export function AppearanceSettings() {
  const settings = useStore((s) => s.data.settings);
  const mutate = useStore((s) => s.mutate);
  const custom = settings.customColors ?? {};
  const colors = effectiveColors(settings);
  const setTheme = (id: ThemeId) => mutate((d) => void (d.settings.theme = id));
  const setColors = (next: CustomColors) =>
    mutate((d) => {
      if (Object.keys(next).length) d.settings.customColors = next;
      else delete d.settings.customColors;
    });
  return (
    <>
      <div className="section-title">
        <h2>
          <Sparkles size={15} /> Appearance
        </h2>
      </div>
      <div className="theme-picks">
        {THEMES.map((t) => {
          const on = settings.theme === t.id;
          return (
            <button key={t.id} className={`theme-pick ${on ? 'on' : ''}`} onClick={() => setTheme(t.id)} aria-pressed={on}>
              <ThemePreview id={t.id} colors={effectiveColors({ theme: t.id, customColors: custom })} />
              <div className="tp-name">
                {t.name}
                {t.id === 'aurora' && <span className="badge blue">New</span>}
                {on && <Check size={15} style={{ marginLeft: 'auto', color: 'var(--blue)' }} />}
              </div>
              <div className="tp-desc">{t.desc}</div>
            </button>
          );
        })}
      </div>

      <div className="card" style={{ marginTop: 12 }}>
        <div className="row between" style={{ marginBottom: 10 }}>
          <div>
            <div style={{ fontWeight: 600 }} className="row">
              <Palette size={15} /> Colors
            </div>
            <div className="muted small" style={{ marginTop: 2 }}>
              Start from a set, or pick each color yourself. Works with both looks.
            </div>
          </div>
          {Object.keys(custom).length > 0 && (
            <button className="btn small ghost" onClick={() => setColors({})}>
              <RotateCcw size={14} /> Reset colors
            </button>
          )}
        </div>
        <div className="palette-row">
          {PALETTES.map((p) => {
            const c = effectiveColors({ theme: settings.theme, customColors: p.colors });
            return (
              <button key={p.name} className={`palette-btn ${sameColors(custom, p.colors) ? 'on' : ''}`} onClick={() => setColors({ ...p.colors })}>
                <span className="palette-dots">
                  <span style={{ background: c.accent }} />
                  <span style={{ background: c.accent2 }} />
                  <span style={{ background: c.surface }} />
                </span>
                {p.name}
              </button>
            );
          })}
        </div>
        <div className="color-fields">
          {COLOR_FIELDS.map((f) => (
            <ColorField
              key={f.key}
              k={f.key}
              label={f.label}
              help={f.help}
              value={colors[f.key]}
              custom={validHex(custom[f.key])}
              onChange={(v) => setColors({ ...custom, [f.key]: v })}
              onReset={() => {
                const next = { ...custom };
                delete next[f.key];
                setColors(next);
              }}
            />
          ))}
        </div>
      </div>

      <div style={{ marginTop: 12 }}>
        <AppIconCard />
      </div>
    </>
  );
}
