# incoming

Drop zone for handoffs from sessions that can't reach GitHub directly (e.g. VPN-restricted).

Upload an export (zip/tgz) **here**, not to `main` — pick this branch in GitHub's
"Add file" branch dropdown. It gets extracted onto a proper `feature/*` branch and
merged into `main` via a reviewed PR, then this branch is reset back to empty.

Don't commit code here directly; this branch has no history shared with `main`.
