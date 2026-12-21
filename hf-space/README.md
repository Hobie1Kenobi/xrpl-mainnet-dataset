---
title: XRPL Issuer Risk Checker
emoji: 🛡️
colorFrom: blue
colorTo: indigo
sdk: static
pinned: false
license: mit
short_description: Free live XRPL mainnet issuer risk check and daily AMM snapshot
---

# XRPL Issuer Risk Checker

Static Hugging Face Space. `index.html` checks any XRPL mainnet token issuer live through the public XRPL JSON-RPC (`https://xrplcluster.com`) and shows the daily AMM pool snapshot from `data/latest.json`.

Mirrors:
- GitHub Pages: https://hobie1kenobi.github.io/xrpl-mainnet-dataset/
- Dataset + source: https://github.com/Hobie1Kenobi/xrpl-mainnet-dataset
- CLI + MCP: https://github.com/Hobie1Kenobi/xrpl-intel-mcp
- ASM XRPL Intelligence Feed: https://www.agentic-swarm-marketplace.com/xrpl-intel/

To publish (once a Hugging Face token with write access is set as `HF_TOKEN`):

```bash
hf upload Hobie1Kenobi/xrpl-issuer-risk-checker ./hf-space . --repo-type space
```
