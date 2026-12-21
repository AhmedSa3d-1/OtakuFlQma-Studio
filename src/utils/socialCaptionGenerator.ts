export type CaptionPlatformId = 'facebook' | 'instagram' | 'threads_x' | 'telegram';

export interface MultiPlatformCaptionInput {
  baseCaption: string;
  headline?: string;
  animeTitles?: string[];
  kindLabel?: string;
  socialHandle?: string;
  ctaQuestion?: string;
}

export interface GeneratedPlatformCaption {
  platform: CaptionPlatformId;
  label: string;
  shortLabel: string;
  text: string;
  charCount: number;
  hint: string;
}

function toHashtagToken(raw: string): string {
  const cleaned = raw
    .replace(/[^\p{L}\p{N}\s_]/gu, ' ')
    .trim()
    .replace(/\s+/g, '_');
  if (!cleaned || cleaned.length < 2) return '';
  return `#${cleaned.slice(0, 32)}`;
}

export function buildSmartHashtags(input: {
  animeTitles?: string[];
  kindLabel?: string;
  socialHandle?: string;
  maxTags?: number;
}): string[] {
  const tags = new Set<string>();
  const cleanHandle = (input.socialHandle || 'OtakuFlQma').replace(/^@/, '').trim();
  if (cleanHandle) tags.add(toHashtagToken(cleanHandle));

  tags.add('#أنمي');
  tags.add('#اوتاكو');
  tags.add('#Anime');
  tags.add('#Otaku');

  if (input.kindLabel) {
    if (input.kindLabel.includes('اقتباس')) {
      tags.add('#اقتباسات_أنمي');
      tags.add('#AnimeQuotes');
    } else if (input.kindLabel.includes('تأجيل')) {
      tags.add('#أخبار_الأنمي');
      tags.add('#تأجيل_أنمي');
    } else if (input.kindLabel.includes('تقييم')) {
      tags.add('#تقييمات_الأنمي');
      tags.add('#IMDb');
      tags.add('#MyAnimeList');
    } else if (input.kindLabel.includes('مقارنة') || input.kindLabel.includes('قبل')) {
      tags.add('#مقارنة_أنمي');
      tags.add('#نقاش_أنمي');
    } else if (input.kindLabel.includes('حلقة')) {
      tags.add('#حلقات_الأسبوع');
      tags.add('#موسم_الأنمي');
    } else {
      tags.add('#أخبار_الأنمي');
    }
  }

  for (const rawTitle of input.animeTitles ?? []) {
    const t = toHashtagToken(rawTitle);
    if (t) tags.add(t);
    if (tags.size >= (input.maxTags ?? 12)) break;
  }

  return Array.from(tags)
    .filter(Boolean)
    .slice(0, input.maxTags ?? 12);
}

export function generateMultiPlatformCaptions(
  input: MultiPlatformCaptionInput
): GeneratedPlatformCaption[] {
  const handle = (input.socialHandle || '@OtakuFlQma').trim();
  const base = input.baseCaption.trim();
  const headline = (input.headline || '').trim();
  const cta = (input.ctaQuestion || 'ما رأيكم؟ شاركونا في التعليقات!').trim();
  const hashtags = buildSmartHashtags({
    animeTitles: input.animeTitles,
    kindLabel: input.kindLabel,
    socialHandle: handle,
    maxTags: 12,
  });

  // Strip existing trailing hashtag line if already present in base
  const bodyWithoutTrailingTags = base
    .replace(/\n+(#[^\n#]+\s*)+$/g, '')
    .trim();

  const fbTags = hashtags.slice(0, 6).join(' ');
  const fbText = [
    bodyWithoutTrailingTags || headline,
    '',
    `💬 ${cta}`,
    `📌 تابعوا ${handle} للمزيد من تغطيات الأنمي اليومية.`,
    '',
    fbTags,
  ]
    .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
    .join('\n')
    .trim();

  const igTags = hashtags.join(' ');
  const igText = [
    headline ? `✨ ${headline}` : '',
    bodyWithoutTrailingTags && bodyWithoutTrailingTags !== headline
      ? bodyWithoutTrailingTags
      : '',
    '',
    `💭 ${cta}`,
    `🔖 احفظ المنشور وشاركه مع صديقك الأوتاكو`,
    '—',
    handle,
    '·',
    '·',
    igTags,
  ]
    .filter(Boolean)
    .join('\n')
    .trim();

  // Threads / X concise punchy version (~260 chars target)
  const coreFirstLine = (headline || bodyWithoutTrailingTags.split('\n')[0] || '').trim();
  const xTags = hashtags.slice(0, 3).join(' ');
  let xDraft = `${coreFirstLine}\n\n${cta}\n${xTags}`.trim();
  if (xDraft.length > 275) {
    const allowedHeadline = Math.max(80, 260 - cta.length - xTags.length - 6);
    xDraft = `${coreFirstLine.slice(0, allowedHeadline).trim()}…\n\n${cta}\n${xTags}`.trim();
  }

  const tgText = [
    headline ? `【 ${headline} 】` : '',
    '',
    bodyWithoutTrailingTags,
    '',
    `💬 ${cta}`,
    `━━━━━━━━━━━━━━`,
    `📢 قناة ${handle}`,
    hashtags.slice(0, 5).join(' '),
  ]
    .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
    .join('\n')
    .trim();

  return [
    {
      platform: 'facebook',
      label: 'فيسبوك',
      shortLabel: 'Facebook',
      text: fbText,
      charCount: fbText.length,
      hint: 'تفاصيل كاملة + سؤال تفاعل + هاشتاجات منظمة',
    },
    {
      platform: 'instagram',
      label: 'إنستجرام',
      shortLabel: 'Instagram',
      text: igText,
      charCount: igText.length,
      hint: 'فقرات مريحة + بلوك هاشتاجات موسّع للوصول',
    },
    {
      platform: 'threads_x',
      label: 'ثريدز / إكس',
      shortLabel: 'Threads / X',
      text: xDraft,
      charCount: xDraft.length,
      hint: 'نسخة مختصرة مناسبة لحد الأحرف السريع',
    },
    {
      platform: 'telegram',
      label: 'تيليجرام',
      shortLabel: 'Telegram',
      text: tgText,
      charCount: tgText.length,
      hint: 'تنسيق أنيق بعنوان بارز وفاصل للقنوات',
    },
  ];
}
