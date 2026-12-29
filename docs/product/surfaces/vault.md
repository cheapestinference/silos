# Vault

Part of the surface map of [docs/product.md](../../product.md), which is binding.

- **Vault** — the fleet's keyring, one page: every secret, who sees
  each one (the Knows scope colors), its age, and what deleting it takes
  away — said in plain words, a name collision never silent. Serves the
  Direct moment (handing an agent what it needs to do its job) and the
  standing audit that comes with keys (rotation). Reached from the rail's
  System door (its Vault tab) and ⌘K; the agent's Secrets tab keeps the per-agent view (what
  reaches THIS agent and why) — the page manages the ring, the tab edits
  its own. The secret is the thing, the Vault the place: «Add a
  secret» starts on the place it was opened from — the agent's Secrets
  adds for that agent and opens the Vault on its project («For all of
  acme ›», `/vault?add=project:<folder>`); from the Vault itself nothing is
  picked for you. An entry for every agent says the projects it reaches by
  name — «Every agent · acme + beta», on its row and before it is saved —
  once the install has more than one. Every agent an entry names is the
  door to that agent's Secrets;
  every row of the Secrets tab that is not its own alone (shared, its
  project's, everyone's) says «in the Vault ›» and opens the Vault on that
  entry (`/vault?entry=<id>`).
