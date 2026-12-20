# Security Summary

**Reviewed Files**: 36
**Issues Resolved**: 6

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Admin Session Storage | `src/App.tsx` | 109 | Custom Express admin bearer tokens were saved to and read from `window.sessionStorage`, exposing them to script reads in the same origin. | Medium | Fixed | Switched `adminToken` to React in-memory state (`useState<string \| null>(null)`) and removed all `sessionStorage` reads and writes. |
| Image Proxy Hardening | `server.ts` | 370 | `GET /api/proxy-image` followed upstream HTTP redirects by default, permitted `image/svg+xml` payloads, had no maximum byte limit, and returned `Access-Control-Allow-Origin: *`. | Medium | Fixed | Enforced `redirect: 'error'`, rejected SVG MIME types, added a 5 MB size cap, set `X-Content-Type-Options: nosniff`, and removed the wildcard CORS header. |
| SVG Data URI Upload & URL Handling | `src/utils/urlSanitize.ts`, `src/server/cmsAnalytics.ts`, `src/components/admin/AdminSettingsPanel.tsx`, `src/components/admin/AdminAnimeManager.tsx`, `server.ts` | 28 | Logo uploads (`accept="image/*"`) and `data:image/` URL checks accepted `data:image/svg+xml`, which can embed executable script markup. | Medium | Fixed | Restricted `data:image/` URLs and file uploads strictly to base64 raster PNG, JPEG, and WebP images, and enforced `new URL()` protocol validation on `PUT /api/admin/settings`. |
| Database Restore & Cloud Payload URL Validation | `src/server/db.ts`, `src/firebase/firestoreStore.ts`, `src/components/Navbar.tsx`, `src/App.tsx` | 1534 | Database snapshot restoration (`restoreDatabaseSnapshot`), client Firestore payload builders, and logo `<img>` elements stored or rendered URLs without stripping `javascript:` or SVG `data:` URIs. | High | Fixed | Applied `sanitizeMediaUrl`, `sanitizeExternalLinkUrl`, and `sanitizeLinkOrRelativeUrl` across restore ingestion, Firestore write builders, and navbar/footer rendering. |
| Unauthenticated Refresh Amplification | `server.ts` | 267 | `POST /api/season/:seasonKey/refresh` allowed unauthenticated callers to repeatedly trigger upstream AniList multi-page refreshes (`forceRefresh: true`). | Low | Fixed | Added a 60-second per-season cooldown (`unauthRefreshCooldown`) returning HTTP 429 for unauthenticated requests while keeping admin refreshes immediate. |
| Bulk Action Pre-Validation | `server.ts` | 994 | `POST /api/admin/anime/:seasonKey/bulk` validated `action` inside the mutation loop and did not validate `targetSeasonKey` upfront for `'move'`. | Low | Fixed | Pre-validated `action` against `ALLOWED_BULK_ACTIONS` and verified `targetSeasonKey` for `'move'` before modifying any records. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Firebase & Firestore Security Rules | `firestore.rules` | Enforces Rules v2 with a default-deny catch-all, verified-email admin RBAC (`isAdmin()` / `isSuperAdmin()`), strict schema checks, user-owned `user_wishlists` isolation, and immutable `activity_logs`. |
| SQL Database Access | `src/server/db.ts` | Uses `node:sqlite` prepared statements with `?` parameter bindings across all user, anime, season, and community queries; table stats iterate only over a hardcoded internal allowlist. |
| Admin Authentication & Passcodes | `src/server/auth.ts` | Hashes passcodes with `crypto.scryptSync` and per-user salts (`timingSafeEqual` verification) and signs HMAC-SHA256 bearer tokens using a persistent 32-byte random secret stored in SQLite (or `ADMIN_SESSION_SECRET`). |
| External Link & Modal Rendering | `src/components/AnimeDetailModal.tsx`, `src/App.tsx` | Parses external links with `new URL()` allowing strictly `http:` and `https:` protocols, renders all text via React bindings without raw HTML injection, and opens links with `rel="noopener noreferrer"`. |
| Third-Party Dependencies | `package.json` | Verified via `npm audit --json`: 0 known vulnerabilities across 186 dependencies. |

---

## PoC Verification

### Unsanitized URLs in Database Snapshot Restore & Firestore Payloads

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing URL Scheme Sanitization on Import & Write |
| Impact | High |
| Affected File | `src/server/db.ts:1534`, `src/firebase/firestoreStore.ts:237` |
| Test Scenario | Restoring a JSON snapshot containing `cover_image: "javascript:alert(1)"`, `customLogoUrl: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4="`, and `external_links_json` with `javascript:alert(1)`. |

#### How It Was Fixed
Added shared strict URL sanitizers (`sanitizeMediaUrl`, `sanitizeExternalLinkUrl`, `sanitizeLinkOrRelativeUrl`) in `src/utils/urlSanitize.ts` and invoked them across `restoreDatabaseSnapshot`, Firestore payload builders (`buildStrictSettingsPayload`, `buildStrictContentPayload`, `buildStrictConfigPayload`, `buildStrictAnimePayload`), and UI logo renderers (`Navbar.tsx`, `App.tsx`).

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Snapshot JSON enters `restoreDatabaseSnapshot` (`src/server/db.ts:1534`) | Entry fields are passed to sanitizers |
| 2 | `sanitizeMediaUrl` (`src/utils/urlSanitize.ts:28`) rejects `data:image/svg+xml` and `javascript:` schemes | Returns `null` for unsafe image/logo fields |
| 3 | `sanitizeExternalLinkUrl` (`src/utils/urlSanitize.ts:55`) filters `external_links_json` and `official_site_url` | Strips `javascript:` links while preserving `https:` links |
| 4 | Verified by automated test in `src/server/cms.test.ts:227` | **Handled Safely** |

#### Conclusion
**Fix Verified** - Unsafe URL schemes and SVG data URIs are stripped before persistence and defensively neutralized at render time.

---

### Admin Session Token Stored in Browser `sessionStorage`

#### Summary
| Field | Value |
|---|---|
| Issue Type | Sensitive Token in Browser Web Storage |
| Impact | Medium |
| Affected File | `src/App.tsx:109` |
| Test Scenario | Signing in with the local admin passcode and inspecting `window.sessionStorage.getItem('otakuflqma_admin_token')`. |

#### How It Was Fixed
Removed all `window.sessionStorage` read and write calls for `otakuflqma_admin_token` so the Express admin bearer token exists solely in React component memory (`useState<string \| null>(null)`).

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Admin logs in via `AdminDashboardView` and invokes `onTokenChange(token)` | Token reaches `handleAdminTokenChange` (`src/App.tsx:407`) |
| 2 | `setAdminToken(tok)` updates React state without touching `window.sessionStorage` | No token written to browser storage |
| 3 | On page reload, `useState<string \| null>(null)` initializes empty | **Handled Safely** |

#### Conclusion
**Fix Verified** - Custom admin bearer tokens are never persisted in browser web storage.

---

### Image Proxy Redirects, SVG Payloads, and Wildcard CORS

#### Summary
| Field | Value |
|---|---|
| Issue Type | Permissive Upstream Proxy Fetch & Response Headers |
| Impact | Medium |
| Affected File | `server.ts:370` |
| Test Scenario | Requesting `/api/proxy-image?url=https://s4.anilist.co/redirect` where the upstream host redirects off-allowlist, returns `image/svg+xml`, or returns >5 MB. |

#### How It Was Fixed
Configured `fetch` with `redirect: 'error'`, rejected any MIME type containing `svg`, enforced a 5 MB byte limit on both `Content-Length` and buffered bytes, added `X-Content-Type-Options: nosniff`, and removed `Access-Control-Allow-Origin: *`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request enters `GET /api/proxy-image` and passes hostname allowlist (`server.ts:385`) | Host verified as `https:` on allowlist |
| 2 | `fetch(..., { redirect: 'error' })` rejects any 3xx redirect (`server.ts:391`) | Upstream redirect throws and returns `502` |
| 3 | Response content-type & size checks (`server.ts:401-414`) reject SVG (`415`) and payloads >5 MB (`413`) | Only bounded raster images are returned (`nosniff`, same-origin) |

#### Conclusion
**Fix Verified** - The image proxy cannot be used to bounce redirects off-allowlist, exceed 5 MB memory bounds, or serve SVG scripts.

---

### SVG Data URIs in Logo Uploads and Anime Image Fields

#### Summary
| Field | Value |
|---|---|
| Issue Type | Unrestricted SVG Data URI Acceptance |
| Impact | Medium |
| Affected File | `src/components/admin/AdminSettingsPanel.tsx:48`, `src/components/admin/AdminAnimeManager.tsx:183`, `server.ts:1529` |
| Test Scenario | Submitting a `data:image/svg+xml;base64,...` payload via logo upload, anime cover form, or `PUT /api/admin/settings`. |

#### How It Was Fixed
Created `isSafeLogoUploadMime` and `isSafeRasterDataImage` in `src/utils/urlSanitize.ts` to allow only PNG, JPEG, and WebP raster formats across client forms, `cmsAnalytics.ts`, and `PUT /api/admin/settings`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Admin selects or submits an SVG file/URL | Enters `handleLogoUpload`, `normalizeOptionalUrl`, or `PUT /api/admin/settings` |
| 2 | `isSafeLogoUploadMime` / `isSafeRasterDataImage` (`src/utils/urlSanitize.ts:6,11`) checks MIME/prefix | Non-raster SVG data is rejected with an error response/toast |
| 3 | Verified via unit test (`src/server/cms.test.ts:38`) | **Handled Safely** |

#### Conclusion
**Fix Verified** - Only validated raster PNG, JPEG, and WebP images are accepted for uploaded or inline image fields.

---

### Unauthenticated AniList Refresh Amplification

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Rate Limit on Upstream Refresh Endpoint |
| Impact | Low |
| Affected File | `server.ts:267` |
| Test Scenario | Sending rapid consecutive unauthenticated `POST /api/season/WINTER_2027/refresh` requests. |

#### How It Was Fixed
Added an in-memory per-season 60-second cooldown (`unauthRefreshCooldown`) when no valid admin session is present, returning HTTP 429 on repeated unauthenticated calls.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Unauthenticated `POST /api/season/WINTER_2027/refresh` arrives (`server.ts:267`) | `session` evaluates to `null` |
| 2 | First request records timestamp (`server.ts:284`); immediate repeat triggers cooldown (`server.ts:278`) | Returns HTTP 429 without calling AniList |
| 3 | Authenticated admin requests bypass cooldown (`if (!session)`) | **Handled Safely** |

#### Conclusion
**Fix Verified** - Unauthenticated callers cannot spam outbound AniList GraphQL fetches.

---

### Bulk Action Pre-Validation Before Record Mutation

#### Summary
| Field | Value |
|---|---|
| Issue Type | Incomplete Input Validation Before Database Loop |
| Impact | Low |
| Affected File | `server.ts:994` |
| Test Scenario | Calling `POST /api/admin/anime/WINTER_2027/bulk` with `action: "move"` and missing or identical `targetSeasonKey`, or an unknown `action`. |

#### How It Was Fixed
Added upfront validation against `ALLOWED_BULK_ACTIONS` and verified `targetSeasonKey` for `'move'` before loading snapshots or running any record mutations.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request enters `POST /api/admin/anime/:seasonKey/bulk` | `animeIds` and `action` parsed |
| 2 | `!ALLOWED_BULK_ACTIONS.has(action)` or invalid `targetSeasonKey` (`server.ts:994,1007`) triggers early return | Returns HTTP 400 before the mutation loop runs |
| 3 | Valid requests execute atomically across all selected items | **Handled Safely** |

#### Conclusion
**Fix Verified** - Invalid bulk actions and move targets are rejected cleanly before modifying any records.
