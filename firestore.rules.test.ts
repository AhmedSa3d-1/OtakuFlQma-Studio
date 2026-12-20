import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = process.cwd();
const rulesPath = path.join(ROOT, 'firestore.rules');
const draftRulesPath = path.join(ROOT, 'DRAFT_firestore.rules');
const activeRulesFile = fs.existsSync(rulesPath) ? rulesPath : draftRulesPath;
const rulesText = fs.readFileSync(activeRulesFile, 'utf8');
const blueprint = JSON.parse(fs.readFileSync(path.join(ROOT, 'firebase-blueprint.json'), 'utf8'));

test('firestore rules enforce version 2 and global default-deny catch-all', () => {
  assert.match(rulesText, /rules_version\s*=\s*'2';/);
  assert.match(rulesText, /match\s+\/\{document=\*\*\}\s*\{\s*allow\s+read,\s*write:\s*if\s+false;\s*\}/);
});

test('blueprint defines all 9 expected Firestore collections and rules cover every one', () => {
  const expectedCollections = [
    '/admins/{userId}',
    '/site_settings/{docId}',
    '/site_content/{docId}',
    '/site_config/{docId}',
    '/seasons_meta/{seasonKey}',
    '/seasons_meta/{seasonKey}/anime/{animeId}',
    '/user_wishlists/{userId}/seasons/{seasonKey}',
    '/community_stats/{seasonKey}',
    '/activity_logs/{logId}',
    '/studio_presets/{presetId}',
    '/studio_queue/{itemId}',
  ];

  for (const col of expectedCollections) {
    assert.ok(blueprint.firestore[col], `Missing blueprint path ${col}`);
  }

  assert.match(rulesText, /match \/admins\/\{userId\}/);
  assert.match(rulesText, /match \/site_settings\/\{docId\}/);
  assert.match(rulesText, /match \/site_content\/\{docId\}/);
  assert.match(rulesText, /match \/site_config\/\{docId\}/);
  assert.match(rulesText, /match \/seasons_meta\/\{seasonKey\}/);
  assert.match(rulesText, /match \/anime\/\{animeId\}/);
  assert.match(rulesText, /match \/user_wishlists\/\{userId\}\/seasons\/\{seasonKey\}/);
  assert.match(rulesText, /match \/community_stats\/\{seasonKey\}/);
  assert.match(rulesText, /match \/activity_logs\/\{logId\}/);
  assert.match(rulesText, /match \/studio_presets\/\{presetId\}/);
  assert.match(rulesText, /match \/studio_queue\/\{itemId\}/);
});

test('Dirty Dozen security gates are present in rules', () => {
  // 1 & 2: Bootstrapped admin requires verified email
  assert.match(rulesText, /request\.auth\.token\.email_verified\s*==\s*true/);
  assert.match(rulesText, /mr\.moataz\.tawfik@gmail\.com/);

  // 3: Strict keys check on create & affectedKeys on update
  assert.match(rulesText, /hasOnly\(/);
  assert.match(rulesText, /affectedKeys\(\)\.hasOnly\(/);

  // 4: Master gate parent check on anime subcollection
  assert.match(rulesText, /exists\(\/databases\/\$\(database\)\/documents\/seasons_meta\/\$\(seasonKey\)\)/);

  // 5: Path variable ID poisoning guard
  assert.match(rulesText, /function isValidId\(id\)/);

  // 6 & 7: Owner isolation & identity integrity on wishlists
  assert.match(rulesText, /isOwner\(userId\)/);
  assert.match(rulesText, /data\.userId\s*==\s*request\.auth\.uid/);

  // 8: Bounded arrays
  assert.match(rulesText, /data\.animeIds\.size\(\)\s*<=\s*100/);
  assert.match(rulesText, /data\.genres\.size\(\)\s*<=\s*25/);

  // 9: Strict server timestamps
  assert.match(rulesText, /request\.time/);

  // 10: Immutable activity logs
  assert.match(rulesText, /allow update, delete:\s*if\s*false;/);

  // 11: Public get & list queries enforce resource.data visibility & parent season public status
  assert.match(rulesText, /isParentSeasonPublic\(seasonKey\)/);
  assert.match(rulesText, /!\('hidden' in existing\(\)\)\s*\|\|\s*existing\(\)\.hidden\s*==\s*false/);
  assert.match(rulesText, /\(!data\.isDeleted\s*\|\|\s*data\.hidden\s*==\s*true\)/);

  // 12: SeasonMeta sortOrder and isHidden support in blueprint and rules
  assert.ok(blueprint.entities?.SeasonMeta?.properties?.sortOrder, 'Missing sortOrder in blueprint');
  assert.ok(blueprint.entities?.SeasonMeta?.properties?.isHidden, 'Missing isHidden in blueprint');
  assert.match(rulesText, /data\.sortOrder is int && data\.sortOrder >= 0 && data\.sortOrder <= 10000/);
  assert.match(rulesText, /!\('isHidden' in data\)\s*\|\|\s*data\.isHidden is bool/);
  assert.match(rulesText, /function isSeasonPublicData\(data\)/);
  assert.match(rulesText, /!\('isHidden' in data\)\s*\|\|\s*data\.isHidden == false/);
});
