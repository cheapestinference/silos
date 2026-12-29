# Executions

Part of the surface map of [docs/product.md](../../product.md), which is binding.

- **Executions** — when an agent drives a plan with the superpowers
  plugin's subagent-driven development, the plugin's ledger
  (`.superpowers/sdd/<plan>/progress.md`) is what Silos reads: the
  conversation's column shows the live steps under **Executing** and the
  task shows its executions. An optional integration: without that plugin
  the block simply never appears; Silos never writes the ledger. Hanging
  each execution from its task is the optional **Executions** silo (for
  users of the superpowers plugin), installed from Settings › Silos.
