import { Check, Copy, Hash, Sparkles } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  generateMultiPlatformCaptions,
  type CaptionPlatformId,
} from '../../utils/socialCaptionGenerator';

interface MultiPlatformCaptionBoxProps {
  baseCaption: string;
  headline?: string;
  animeTitles?: string[];
  kindLabel?: string;
  socialHandle?: string;
  ctaQuestion?: string;
  onToast?: (kind: 'success' | 'error' | 'info', msg: string) => void;
}

export function MultiPlatformCaptionBox({
  baseCaption,
  headline,
  animeTitles,
  kindLabel,
  socialHandle,
  ctaQuestion,
  onToast,
}: MultiPlatformCaptionBoxProps) {
  const [activePlatform, setActivePlatform] = useState<CaptionPlatformId>('facebook');
  const [copiedKey, setCopiedKey] = useState<CaptionPlatformId | null>(null);

  const captions = useMemo(
    () =>
      generateMultiPlatformCaptions({
        baseCaption,
        headline,
        animeTitles,
        kindLabel,
        socialHandle,
        ctaQuestion,
      }),
    [baseCaption, headline, animeTitles, kindLabel, socialHandle, ctaQuestion]
  );

  const current = captions.find((c) => c.platform === activePlatform) ?? captions[0];

  const handleCopy = async (text: string, platform: CaptionPlatformId, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(platform);
      onToast?.('success', `تم نسخ كابشن ${label} مع الهاشتاجات.`);
      window.setTimeout(() => setCopiedKey((prev) => (prev === platform ? null : prev)), 1800);
    } catch {
      onToast?.('error', 'تعذر النسخ تلقائياً. يمكنك تحديد النص ونسخه يدوياً.');
    }
  };

  return (
    <div className="space-y-2.5 rounded-xl border border-[#101318]/12 bg-[#F6F7F9] p-3 dark:border-white/12 dark:bg-[#101318]">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#101318] dark:text-white">
          <Sparkles className="h-3.5 w-3.5 text-[#E60066]" />
          <span>كابشن ذكي لكل منصة</span>
        </span>
        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#646B7A] dark:text-[#BEBBB5]">
          <Hash className="h-3 w-3 text-[#D4AF37]" />
          <span className="font-mono-nums">{current.charCount} حرف</span>
        </span>
      </div>

      {/* Platform Tabs (thumb-friendly horizontal scroll on mobile) */}
      <div className="no-scrollbar flex items-center gap-1 overflow-x-auto pb-0.5 md:grid md:grid-cols-4 md:overflow-visible">
        {captions.map((item) => {
          const active = item.platform === activePlatform;
          return (
            <button
              key={item.platform}
              type="button"
              onClick={() => setActivePlatform(item.platform)}
              className={`min-h-[40px] md:min-h-[34px] shrink-0 whitespace-nowrap rounded-lg border px-3 md:px-1.5 py-1.5 text-[11px] font-bold transition-colors ${
                active
                  ? 'border-[#E60066] bg-[#E60066] text-white'
                  : 'border-[#101318]/12 bg-white text-[#434956] hover:border-[#E60066]/45 dark:border-white/12 dark:bg-[#181B22] dark:text-[#BEBBB5]'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      <p className="text-[10px] font-semibold text-[#646B7A] dark:text-[#BEBBB5]">{current.hint}</p>

      <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-lg border border-[#101318]/10 bg-white p-2.5 font-sans text-[11px] leading-relaxed text-[#101318] dark:border-white/10 dark:bg-[#181B22] dark:text-[#E5E3DE]">
        {current.text}
      </pre>

      <button
        type="button"
        onClick={() => handleCopy(current.text, current.platform, current.label)}
        className="inline-flex min-h-[44px] md:min-h-[38px] w-full items-center justify-center gap-2 rounded-lg bg-[#101318] px-3 py-2 text-xs font-extrabold text-white transition-colors hover:bg-[#E60066] dark:bg-white dark:text-[#101318] dark:hover:bg-[#E60066] dark:hover:text-white"
      >
        {copiedKey === current.platform ? (
          <>
            <Check className="h-4 w-4 text-emerald-400" />
            <span>تم نسخ كابشن {current.label}</span>
          </>
        ) : (
          <>
            <Copy className="h-4 w-4" />
            <span>نسخ كابشن {current.label} جاهز للنشر</span>
          </>
        )}
      </button>
    </div>
  );
}
