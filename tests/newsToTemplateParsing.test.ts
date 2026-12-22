import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNewsTextToDraftFields } from '../src/utils/aiStudioHub';
import { lookupAniListPosterByTitle } from '../src/utils/studioSmartFill';

test('parseNewsTextToDraftFields cleanly extracts titles, dates, studio, advisory, and skips copyright committee', () => {
  const newsInput = `♿ كرسي القتال يعود للساحة
📺 إعلان الموسم الثاني
📅 يبدأ البث في 2027
⚠️ تحذير: تصنيف R لعنف شديد ودماء وألفاظ
تانك تشير
TANK CHAIR
2027
Polygon Pictures
© Manabu Yashiro, Kodansha / TANK CHAIR Production Committee`;

  const parsed = parseNewsTextToDraftFields(newsInput);

  assert.equal(parsed.headline, 'كرسي القتال يعود للساحة');
  assert.equal(parsed.badgeText, 'إعلان الموسم الثاني');
  assert.equal(parsed.animeTitleAr, 'تانك تشير');
  assert.equal(parsed.englishTitle, 'TANK CHAIR');
  assert.equal(parsed.animeQuery, 'TANK CHAIR');
  assert.equal(parsed.releaseDateText, '2027');
  assert.equal(parsed.studioName, 'Polygon Pictures');
  assert.equal(parsed.details, 'تحذير: تصنيف R لعنف شديد ودماء وألفاظ');
  assert.match(parsed.sourceNote, /Production Committee/);

  // Assert no duplicate fields in details
  assert.ok(!parsed.details.includes('Polygon Pictures'));
  assert.ok(!parsed.details.includes('TANK CHAIR'));
  assert.ok(!parsed.details.includes('تانك تشير'));
  assert.ok(!parsed.details.includes('2027'));
  assert.ok(!parsed.details.includes('كرسي القتال'));
});

test('lookupAniListPosterByTitle strips Production Committee and fetches correct anime poster', async () => {
  const res = await lookupAniListPosterByTitle('TANK CHAIR Production Committee', []);
  assert.equal(res.titleArOrEn, 'TANK CHAIR');
  assert.ok(res.imageUrl && res.imageUrl.includes('anilist.co'));
});
