# PL-APP-001 owner preview (staging path)

Synthetic SG/TH owner/QA preview published as an isolated versioned path in
the existing jkproductlab/pocket-laoshi-staging Pages site:
`/pocket-laoshi-staging/pl-app-001-owner-preview/` (SG/TH under `sg/`, `th/`,
opened with `?qa=pl-app-001`).

Pinned sources: SG 9995fabceeee3f300ddb25a3e904a21c9a8bde68,
TH 688520bd430a70f9d1c4c4f25c24349c4a460e28 (qa/pl-app-001 files only).
Derivative changes only: exact staging origin/path gate, preview-only storage
namespace, technical diagnostics excluded, landing page, CSP/noindex.
No service worker, fetch/XHR, analytics, backend, keys or external APIs.
Synthetic fixture questions only; answers client-visible/formative only.
Not a pilot, learner record or production build.

Rollback: revert the commit that added this folder and the additive workflow
step; the existing staging artifact rebuilds without this path. Existing
previews/routes are preserved (workflow hash-checks all pre-existing site
files before/after copying this folder).
