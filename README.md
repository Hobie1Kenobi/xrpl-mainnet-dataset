---
license: mit
pretty_name: XRPL Mainnet AMM Pools and Issuer Risk Snapshot
tags:
  - xrpl
  - defi
  - amm
  - crypto
  - finance
  - ai-agents
task_categories:
  - tabular-classification
language:
  - en
configs:
  - config_name: amm_pools
    data_files:
      - split: latest
        path: data/amm_pools.csv
  - config_name: issuer_risk
    data_files:
      - split: latest
        path: data/issuer_risk.csv
---

# XRPL Mainnet AMM Pools and Issuer Risk Snapshot

A free, daily, auto-updating snapshot of **XRP Ledger mainnet** automated market maker (AMM) pools and token **issuer risk flags**, built from read-only public data. It refreshes every day at 12:00 UTC through a GitHub Action.

- Interactive checker: [XRPL Issuer Risk Checker](https://hobie1kenobi.github.io/xrpl-mainnet-dataset/)
- Source repo: [github.com/Hobie1Kenobi/xrpl-mainnet-dataset](https://github.com/Hobie1Kenobi/xrpl-mainnet-dataset)
- CLI + MCP server for agents: [github.com/Hobie1Kenobi/xrpl-intel-mcp](https://github.com/Hobie1Kenobi/xrpl-intel-mcp)
- ASM XRPL Intelligence Feed: [agentic-swarm-marketplace.com/xrpl-intel](https://www.agentic-swarm-marketplace.com/xrpl-intel/)

## Sources

- ASM free previews (read-only GET): `https://api.agentic-swarm-marketplace.com/xrpl/v1/preview` and `https://api.agentic-swarm-marketplace.com/xrpl/v1/seller-quality/preview`
- Public XRPL mainnet JSON-RPC: `https://xrplcluster.com` (backup `https://s1.ripple.com:51234/`), using `account_info`, `gateway_balances`, `amm_info` and `server_info`
- Issuer `xrp-ledger.toml` at `https://<domain>/.well-known/xrp-ledger.toml`

Every issuer address is re-verified on each run against XRPL mainnet `account_info` (the account must exist and its on-ledger Domain must match the expected domain). Unverified addresses are excluded and listed in `excluded_issuers`.

## Files

| File | Description |
| --- | --- |
| `data/latest.json` | Full latest snapshot (pools, issuers, ASM preview, metadata) |
| `data/amm_pools.csv` | AMM pool rankings from the latest snapshot |
| `data/issuer_risk.csv` | Issuer risk flags from the latest snapshot |
| `data/history/YYYY-MM-DD.json` | One full snapshot per day |

## Schema

### amm_pools

| Column | Description |
| --- | --- |
| `snapshot_date` | UTC date of the snapshot |
| `rank` | Rank by estimated TVL in USD (1 = largest) |
| `pair` | Asset pair, e.g. `XRP/RLUSD` |
| `amm_account` | AMM pool account address |
| `base_asset`, `quote_asset` | Asset codes |
| `base_issuer`, `quote_issuer` | Issuer addresses (empty for XRP) |
| `reserve_base`, `reserve_quote` | Pool reserves |
| `pool_price_quote_per_base` | Quote reserve / base reserve |
| `tvl_usd_est` | Estimated TVL in USD |
| `tvl_method` | How TVL was estimated |
| `trading_fee_bps` | Pool trading fee in basis points |
| `lp_token_supply` | LP token supply |
| `auction_slot_held` | Whether an auction slot is currently held |
| `frozen` | Whether either asset is frozen in the pool |
| `ledger_index` | Validated ledger the pool was read at |

USD estimates: the XRP/USD reference is the XRP/RLUSD AMM price with RLUSD treated as $1. RLUSD, Bitstamp USD and GateHub USD are treated as $1. Other assets are priced from the pools they trade in.

### issuer_risk

| Column | Description |
| --- | --- |
| `key`, `label`, `issuer` | Issuer short key, label, and address |
| `domain` | On-ledger Domain field (decoded) |
| `xrp_balance`, `owner_count` | Account XRP balance and owner count |
| `global_freeze`, `no_freeze`, `clawback`, `require_auth`, `default_ripple`, `disable_master` | Account flags |
| `blackholed`, `multisig` | Master key disabled with no usable regular key or signer list; signer list present |
| `transfer_fee_pct` | Transfer fee from TransferRate |
| `risk_score`, `risk_level` | Heuristic score 0-100 and LOW / MEDIUM / HIGH |
| `obligations` | Issued token balances outstanding (JSON) |
| `risk_notes` | Plain-English notes (JSON list) |

## Usage

```bash
# Refresh locally (Node 18+, no dependencies)
node scripts/fetch_snapshot.mjs

# Python
import pandas as pd
pools = pd.read_csv("data/amm_pools.csv")
```

```python
from datasets import load_dataset
pools = load_dataset("Hobie1Kenobi/xrpl-mainnet-dataset", "amm_pools")
```

## Disclaimer

Read-only public XRPL mainnet data. TVL and USD values are estimates. Risk scores are a heuristic of on-ledger settings and domain checks. Information only, not investment advice.

License: MIT

## Mirror to Hugging Face

Once a Hugging Face write token is set as `HF_TOKEN`:

```bash
# Dataset repo (from the repo root)
hf upload Hobie1Kenobi/xrpl-mainnet-dataset . . --repo-type dataset --exclude ".git/*" "hf-space/*"
# Static Space
hf upload Hobie1Kenobi/xrpl-issuer-risk-checker ./hf-space . --repo-type space
```
