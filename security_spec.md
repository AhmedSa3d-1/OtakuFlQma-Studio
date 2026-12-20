# OtakuFlQma Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **No Unauthenticated Writes**: Visitors without verified Firebase Auth cannot write to any Firestore collection.
2. **Admin Privilege Isolation**: Only the bootstrapped Super Admins (`mr.moataz.tawfik@gmail.com`, `ahmed.sa3d.ahmed92@gmail.com` with `email_verified == true`) or verified users registered in `/admins/{uid}` may create or modify site settings, site content, site config, seasons metadata, anime records, community stats aggregates, or activity logs. Users cannot self-assign roles in `/admins/{uid}`.
3. **Master Gate Relational Integrity**: Every anime document under `/seasons_meta/{seasonKey}/anime/{animeId}` requires its parent `/seasons_meta/{seasonKey}` document to exist on create and update.
4. **Strict Key & Type Enforcement (Anti-Shadow-Update)**: Every create validates `keys().hasAll(...) && keys().hasOnly(...)` and every update validates `affectedKeys().hasOnly(...)` paired with the standalone `isValid[Entity](incoming())` helper.
5. **PII & Private State Isolation**: Admin emails (`/admins/{uid}`) and user wishlists (`/user_wishlists/{userId}/seasons/{seasonKey}`) are strictly isolated to the owner or authorized admins.
6. **Public Catalog Scoping**: Public reads on `seasons_meta` and `anime` exclude archived seasons and hidden/deleted anime unless `isAdmin()` is true.
7. **Immutable Audit Trail**: `/activity_logs/{logId}` entries require `actorUid == request.auth.uid`, server timestamp `createdAt == request.time`, and forbid all updates and deletes.
8. **Size & Array Bounds**: Every string field, array field, and document path variable enforces strict upper bounds (`isValidId`, `.size() <= MAX`).
9. **Admin-Only Studio Presets & Queue**: `/studio_presets/{presetId}` and `/studio_queue/{itemId}` strictly require `isAdmin()` for all reads and writes, enforce `createdByUid == request.auth.uid` on create, keep `createdByUid` and `createdAt` immutable on update, and bound payload sizes (no unvalidated fields or oversized binary blobs).

## 2. The "Dirty Dozen" Payloads (Attack Vectors)
1. **Self-Privilege Escalation (`/admins/{uid}`)**: A regular signed-in user attempts to create `/admins/{theirUid}` with `{ role: "super_admin" }` -> MUST return `PERMISSION_DENIED`.
2. **Email Spoofing (`email_verified: false`)**: A token claiming `email: "mr.moataz.tawfik@gmail.com"` with `email_verified: false` attempts to write `/site_settings/global` -> MUST return `PERMISSION_DENIED`.
3. **Shadow Field Injection (`/seasons_meta/WINTER_2027/anime/101`)**: An admin or user sends an extra unexpected key `{ hackedFlag: true }` -> MUST return `PERMISSION_DENIED`.
4. **Orphaned Anime Write**: Writing `/seasons_meta/WINTER_2099/anime/555` when `/seasons_meta/WINTER_2099` does not exist -> MUST return `PERMISSION_DENIED`.
5. **ID Poisoning (1.5KB Document ID)**: Creating `/seasons_meta/WINTER_2027/anime/<1500-char-string>` -> MUST return `PERMISSION_DENIED`.
6. **Cross-User Wishlist Theft (`GET /user_wishlists/victimUid/seasons/WINTER_2027`)**: Signed-in attacker reads or overwrites another user's wishlist -> MUST return `PERMISSION_DENIED`.
7. **Wishlist Identity Spoofing**: Attacker writes `/user_wishlists/attackerUid/seasons/WINTER_2027` with payload `{ userId: "victimUid", ... }` -> MUST return `PERMISSION_DENIED`.
8. **Unbounded Array / Denial-of-Wallet**: Writing `animeIds` with > 100 items or `genres` with > 25 items -> MUST return `PERMISSION_DENIED`.
9. **Client Timestamp Forgery**: Writing `updatedAt` or `createdAt` with a client-supplied past/future timestamp instead of `request.time` -> MUST return `PERMISSION_DENIED`.
10. **Audit Log Tampering (`UPDATE/DELETE /activity_logs/{logId}`)**: Even an admin attempts to alter or delete an existing activity log entry -> MUST return `PERMISSION_DENIED`.
11. **Public Scraping of Hidden/Deleted Anime**: Public unauthenticated `list` query on `/seasons_meta/WINTER_2027/anime` without filtering `hidden == false && isDeleted == false` -> MUST return `PERMISSION_DENIED`.
12. **Type Poisoning on Update**: Updating `episodes` to a string `"twelve"` or `arabicTitle` to a 5,000-character string -> MUST return `PERMISSION_DENIED`.
