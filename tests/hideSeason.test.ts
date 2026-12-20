import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test, { after } from 'node:test';
import {
  db,
  getAnimeRecordsForSeason,
  getSeasonMeta,
  isSeasonVotingOpenNow,
  listSeasonsMeta,
  queryCommunityAggregates,
  syncParticipantPicks,
  upsertAnimeRecord,
  upsertSeasonMeta,
} from '../src/server/db';
import {
  buildSitemapXml,
  filterPublicSeasonsMeta,
  isSeasonMetaPublic,
  resolvePublicActiveSeasonKey,
} from '../src/server/seasonVisibility';
import { updateAnimeSynopsisFields } from '../src/firebase/firestoreStore';

const TEST_ACTIVE_SEASON = 'SPRING_2099';
const TEST_ARCHIVE_SEASON = 'WINTER_2098';
const TEST_ANIME_ID = 999888777;
const TEST_PARTICIPANT = 'test-participant-hide-season-0001';

function cleanupTestSeasons() {
  for (const seasonKey of [TEST_ACTIVE_SEASON, TEST_ARCHIVE_SEASON]) {
    db.prepare('DELETE FROM community_picks WHERE season_key = ?').run(seasonKey);
    db.prepare('DELETE FROM community_participants WHERE season_key = ?').run(seasonKey);
    db.prepare('DELETE FROM anime_records WHERE season_key = ?').run(seasonKey);
    db.prepare('DELETE FROM anime_overrides WHERE season_key = ?').run(seasonKey);
    db.prepare('DELETE FROM seasons_cache WHERE season_key = ?').run(seasonKey);
    db.prepare('DELETE FROM seasons_meta WHERE season_key = ?').run(seasonKey);
  }
}

cleanupTestSeasons();

after(() => {
  cleanupTestSeasons();
});

test('Scenario 1 & 2: Hiding an active season keeps it visible & editable in admin while removing it from all public lists & bootstrap selection', () => {
  const startAt = '2026-01-01T00:00:00.000Z';
  const endAt = '2099-05-01T00:00:00.000Z';

  upsertSeasonMeta({
    seasonKey: TEST_ACTIVE_SEASON,
    seasonName: 'SPRING',
    year: 2099,
    labelAr: 'ربيع 2099 التجريبي',
    labelEn: 'Spring 2099 Test',
    status: 'active',
    votingOpen: true,
    votingStartAt: startAt,
    votingEndAt: endAt,
    isArchived: false,
    isHidden: false,
    sortOrder: 99,
  });

  upsertAnimeRecord({
    seasonKey: TEST_ACTIVE_SEASON,
    animeId: TEST_ANIME_ID,
    titleRomaji: 'Test Hidden Season Anime',
    titleEnglish: 'Test Hidden Season Anime',
    arabicTitle: 'أنمي اختبار الموسم المخفي',
    description: 'Original English synopsis for test',
    arabicSynopsis: null,
    hidden: false,
    isDeleted: false,
  });

  // Confirm visible before hiding
  const beforePublic = filterPublicSeasonsMeta(listSeasonsMeta());
  assert.ok(beforePublic.some((s) => s.seasonKey === TEST_ACTIVE_SEASON));

  // Hide the active season (without touching status, votingOpen, dates, sortOrder, or archive)
  const hiddenMeta = upsertSeasonMeta({
    seasonKey: TEST_ACTIVE_SEASON,
    isHidden: true,
  });

  assert.equal(hiddenMeta.isHidden, true);
  assert.equal(hiddenMeta.isArchived, false);
  assert.equal(hiddenMeta.status, 'active');
  assert.equal(hiddenMeta.votingOpen, true);
  assert.equal(hiddenMeta.votingStartAt, startAt);
  assert.equal(hiddenMeta.votingEndAt, endAt);
  assert.equal(hiddenMeta.sortOrder, 99);

  // Admin listSeasonsMeta STILL includes it
  const adminList = listSeasonsMeta();
  assert.ok(adminList.some((s) => s.seasonKey === TEST_ACTIVE_SEASON && s.isHidden === true));

  // Anime records inside the hidden season remain intact without deleting IDs
  const adminRecords = getAnimeRecordsForSeason(TEST_ACTIVE_SEASON);
  assert.equal(adminRecords.has(TEST_ANIME_ID), true);
  assert.equal(adminRecords.get(TEST_ANIME_ID)?.is_deleted, 0);

  // Public filter removes it completely
  const afterPublic = filterPublicSeasonsMeta(adminList);
  assert.equal(afterPublic.some((s) => s.seasonKey === TEST_ACTIVE_SEASON), false);

  // Public bootstrap fallback does NOT expose the hidden active season as active community season
  const resolvedPublicKey = resolvePublicActiveSeasonKey(TEST_ACTIVE_SEASON, afterPublic);
  assert.notEqual(resolvedPublicKey, TEST_ACTIVE_SEASON);
});

test('Scenario 3 & 4: Hidden season blocks public visibility, voting, sitemap URLs, SEO SSR, and Firestore rules', () => {
  const hiddenMeta = getSeasonMeta(TEST_ACTIVE_SEASON);
  assert.equal(isSeasonMetaPublic(hiddenMeta), false);

  // Voting is blocked when hidden without changing votingOpen flag
  const votingGate = isSeasonVotingOpenNow(TEST_ACTIVE_SEASON);
  assert.equal(votingGate.open, false);
  assert.equal(hiddenMeta?.votingOpen, true);

  // Sitemap XML must NOT include hidden or archived seasons
  const sitemapXml = buildSitemapXml(listSeasonsMeta(), 'https://otakuflqma.app');
  assert.equal(sitemapXml.includes(TEST_ACTIVE_SEASON), false);

  // Firestore rules must enforce isSeasonPublicData & isParentSeasonPublic for non-admins
  const rulesText = fs.readFileSync(path.join(process.cwd(), 'firestore.rules'), 'utf8');
  assert.match(rulesText, /function isSeasonPublicData\(data\)/);
  assert.match(rulesText, /function isParentSeasonPublic\(seasonKey\)/);
  assert.match(rulesText, /allow list:\s*if\s*isSeasonPublicData\(existing\(\)\)\s*\|\|\s*isAdmin\(\);/);
  assert.match(rulesText, /\(!\('hidden' in existing\(\)\)\s*\|\|\s*existing\(\)\.hidden\s*==\s*false\)/);

  // Public server endpoints & App deep-link guards exist
  const serverSource = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
  assert.match(serverSource, /app\.get\('\/sitemap\.xml'/);
  assert.match(serverSource, /if \(!adminAuth\.isAdmin && !isSeasonMetaPublic\(meta\)\)/);
  assert.match(serverSource, /if \(!isSeasonMetaPublic\(meta\)\) \{\s*return next\(\);\s*\}/);

  const appSource = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf8');
  assert.match(appSource, /AdminDashboardView/);
  assert.equal(appSource.includes('syncCommunityPicks'), false);
  assert.equal(appSource.includes('ExploreView'), false);
});

test('Scenario 5: Admin can edit anime and save synopsis inside a hidden season without un-hiding the season', async () => {
  upsertAnimeRecord({
    seasonKey: TEST_ACTIVE_SEASON,
    animeId: TEST_ANIME_ID,
    arabicTitle: 'عنوان محدّث داخل موسم مخفي',
    arabicSynopsis: 'نبذة عربية محدثة داخل الموسم المخفي',
  });

  const updatedRow = getAnimeRecordsForSeason(TEST_ACTIVE_SEASON).get(TEST_ANIME_ID);
  assert.equal(updatedRow?.arabic_title, 'عنوان محدّث داخل موسم مخفي');
  assert.equal(updatedRow?.arabic_synopsis, 'نبذة عربية محدثة داخل الموسم المخفي');

  // Verify Firestore partial synopsis helper works cleanly for a hidden season doc
  const mockDoc: Record<string, unknown> = {
    seasonKey: TEST_ACTIVE_SEASON,
    animeId: TEST_ANIME_ID,
    description: 'Original English synopsis for test',
    arabicSynopsis: null,
    updatedAt: '2026-11-26T00:00:00.000Z',
  };

  const res = await updateAnimeSynopsisFields(
    TEST_ACTIVE_SEASON,
    TEST_ANIME_ID,
    {
      arabicSynopsis: 'نبذة عربية محفوظة داخل موسم مخفي',
      description: 'Original English synopsis for test',
    },
    {
      getCurrentUser: () => ({ uid: 'admin-1', email: 'mr.moataz.tawfik@gmail.com', emailVerified: true }),
      checkIsAdmin: async () => true,
      docRefFactory: (sk, id) => ({ path: `seasons_meta/${sk}/anime/${id}` }),
      serverTimestampFn: () => '2026-11-26T10:00:00.000Z',
      updateDocFn: async (_ref, patch) => {
        Object.assign(mockDoc, patch);
      },
      getDocFromServerFn: async () => ({
        exists: () => true,
        data: () => ({ ...mockDoc }),
      }),
    }
  );

  assert.equal(res.verified, true);
  assert.equal(res.arabicSynopsis, 'نبذة عربية محفوظة داخل موسم مخفي');
  // Season stays hidden
  assert.equal(getSeasonMeta(TEST_ACTIVE_SEASON)?.isHidden, true);
});

test('Scenario 6 & 7: Unhiding restores visibility & previous settings while keeping community voting intact', () => {
  // Record community votes before hiding/unhiding
  syncParticipantPicks(TEST_PARTICIPANT, TEST_ACTIVE_SEASON, [TEST_ANIME_ID]);
  const aggBefore = queryCommunityAggregates(TEST_ACTIVE_SEASON);
  assert.equal(aggBefore.totalParticipants, 1);
  assert.equal(aggBefore.totalSelections, 1);

  // Unhide the season
  const unhiddenMeta = upsertSeasonMeta({
    seasonKey: TEST_ACTIVE_SEASON,
    isHidden: false,
  });

  assert.equal(unhiddenMeta.isHidden, false);
  assert.equal(unhiddenMeta.status, 'active');
  assert.equal(unhiddenMeta.votingOpen, true);
  assert.equal(unhiddenMeta.votingStartAt, '2026-01-01T00:00:00.000Z');
  assert.equal(unhiddenMeta.votingEndAt, '2099-05-01T00:00:00.000Z');
  assert.equal(unhiddenMeta.sortOrder, 99);
  assert.equal(unhiddenMeta.isArchived, false);
  assert.equal(isSeasonMetaPublic(unhiddenMeta), true);

  // Sitemap & voting re-open immediately
  const sitemapAfter = buildSitemapXml(listSeasonsMeta(), 'https://otakuflqma.app');
  assert.equal(sitemapAfter.includes(TEST_ACTIVE_SEASON), true);
  assert.equal(isSeasonVotingOpenNow(TEST_ACTIVE_SEASON).open, true);

  // Community votes & counts untouched
  const aggAfter = queryCommunityAggregates(TEST_ACTIVE_SEASON);
  assert.deepEqual(aggAfter.counts, aggBefore.counts);
  assert.equal(aggAfter.totalParticipants, 1);
  assert.equal(aggAfter.totalSelections, 1);
});

test('Scenario 8: Archiving continues to work independently alongside Hide Season and Admin UI includes required controls', () => {
  upsertSeasonMeta({
    seasonKey: TEST_ARCHIVE_SEASON,
    seasonName: 'WINTER',
    year: 2098,
    labelAr: 'شتاء 2098 المؤرشف',
    labelEn: 'Winter 2098 Archived',
    status: 'archived',
    isArchived: true,
    isHidden: false,
  });

  const archivedMeta = getSeasonMeta(TEST_ARCHIVE_SEASON);
  assert.equal(archivedMeta?.isArchived, true);
  assert.equal(archivedMeta?.isHidden, false);
  assert.equal(archivedMeta?.status, 'archived');
  assert.equal(isSeasonMetaPublic(archivedMeta), false);

  // Verify AdminSeasonsManager and AdminDashboardView wire all required UI elements
  const seasonsMgrSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/admin/AdminSeasonsManager.tsx'),
    'utf8'
  );
  assert.match(seasonsMgrSrc, /إخفاء الموسم/);
  assert.match(seasonsMgrSrc, /إظهار الموسم/);
  assert.match(seasonsMgrSrc, /تصفية حسب حالة الظهور/);
  assert.match(seasonsMgrSrc, /key:\s*'hidden',\s*label:\s*'المخفية'/);
  assert.match(seasonsMgrSrc, /data-testid=\{`season-filter-\$\{item\.key\}`\}/);
  assert.match(seasonsMgrSrc, /data-testid="confirm-hide-season-btn"/);

  const dashboardSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/AdminDashboardView.tsx'),
    'utf8'
  );
  assert.match(dashboardSrc, /fetchAdminSeasons/);
  assert.match(dashboardSrc, /adminSeasonOptions/);
});
