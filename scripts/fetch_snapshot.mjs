#!/usr/bin/env node
// Daily XRPL mainnet snapshot: AMM pool rankings + token issuer risk flags.
// Read-only public data only. Zero dependencies (Node 18+). Never signs or submits anything.
import { writeFileSync, mkdirSync, copyFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ASM_PREVIEW = "https://api.agentic-swarm-marketplace.com/xrpl/v1/preview";
const ASM_SELLER_PREVIEW = "https://api.agentic-swarm-marketplace.com/xrpl/v1/seller-quality/preview";
const RPCS = ["https://xrplcluster.com", "https://s1.ripple.com:51234/"];

// Candidate issuers. Every address is re-verified live against XRPL mainnet on each run;
// an address that does not exist, or whose Domain does not match, is excluded and reported.
const ISSUERS = [
  { key: "RLUSD", label: "Ripple USD (RLUSD)", address: "rMxCKbEDwqr76QuheSUMdEGf4B9xJ8m5De", expectDomain: "ripple.com" },
  { key: "Bitstamp", label: "Bitstamp", address: "rvYAfWj5gh67oV6fW32ZzP3Aw4Eubs59B", expectDomain: "bitstamp.net" },
  { key: "GateHub", label: "GateHub", address: "rhub8VRN55s94qWKDv6jmDy1pUykJzF3wq", expectDomain: null },
  { key: "Sologenic", label: "Sologenic (SOLO)", address: "rsoLo2S1kiGeCcn6hCUXVrCpGMWLrRrLZz", expectDomain: "sologenic.com" },
  { key: "Coreum", label: "Coreum (CORE)", address: "rcoreNywaoz2ZCQ8Lg2EbSLnGuRBmun6D", expectDomain: "coreum.com" },
];

// Known assets issued by the verified issuers. AMM pools are discovered live with amm_info
// for every XRP/asset pair and every asset/asset pair among these.
const ASSETS = [
  { code: "RLUSD", currency: "524C555344000000000000000000000000000000", issuer: "rMxCKbEDwqr76QuheSUMdEGf4B9xJ8m5De", usdStable: true },
  { code: "USD.BS", currency: "USD", issuer: "rvYAfWj5gh67oV6fW32ZzP3Aw4Eubs59B", usdStable: true },
  { code: "USD.GH", currency: "USD", issuer: "rhub8VRN55s94qWKDv6jmDy1pUykJzF3wq", usdStable: true },
  { code: "EUR.BS", currency: "EUR", issuer: "rvYAfWj5gh67oV6fW32ZzP3Aw4Eubs59B" },
  { code: "BTC.BS", currency: "BTC", issuer: "rvYAfWj5gh67oV6fW32ZzP3Aw4Eubs59B" },
  { code: "ETH.BS", currency: "ETH", issuer: "rvYAfWj5gh67oV6fW32ZzP3Aw4Eubs59B" },
  { code: "EUR.GH", currency: "EUR", issuer: "rhub8VRN55s94qWKDv6jmDy1pUykJzF3wq" },
  { code: "SOLO", currency: "534F4C4F00000000000000000000000000000000", issuer: "rsoLo2S1kiGeCcn6hCUXVrCpGMWLrRrLZz" },
  { code: "CORE", currency: "434F524500000000000000000000000000000000", issuer: "rcoreNywaoz2ZCQ8Lg2EbSLnGuRBmun6D" },
];

const FLAGS = {
  lsfDefaultRipple: 0x00800000,
  lsfRequireAuth: 0x00040000,
  lsfGlobalFreeze: 0x00400000,
  lsfNoFreeze: 0x00200000,
  lsfDisableMaster: 0x00100000,
  lsfRequireDestTag: 0x00020000,
  lsfDisallowXRP: 0x00080000,
  lsfAllowTrustLineClawback: 0x80000000,
  lsfDepositAuth: 0x01000000,
};
const BLACKHOLES = new Set(["rrrrrrrrrrrrrrrrrrrrrhoLvTp", "rrrrrrrrrrrrrrrrrrrrBZbvji", "rrrrrrrrrrrrrrrrrNAMEtxvNvQ", "rrrrrrrrrrrrrrrrrrrn5RM1rHd"]);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function rpc(method, params) {
  let last = "";
  for (const url of RPCS) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", "user-agent": "xrpl-mainnet-dataset/1.0" },
        body: JSON.stringify({ method, params: [params] }),
        signal: AbortSignal.timeout(20000),
      });
      const j = await res.json();
      const r = j.result ?? j;
      if (r.error && !["actNotFound", "entryNotFound", "actMalformed"].includes(r.error)) { last = r.error; continue; }
      return { result: r, endpoint: url };
    } catch (e) { last = String(e?.message || e); }
  }
  throw new Error(`${method} failed on all public RPCs: ${last}`);
}

async function getJson(url) {
  const res = await fetch(url, { headers: { "user-agent": "xrpl-mainnet-dataset/1.0" }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`${url} HTTP ${res.status}`);
  return res.json();
}

const amt = (v) => (typeof v === "string" ? Number(v) / 1e6 : Number(v.value));
const decodeDomain = (h) => { if (!h) return ""; try { return Buffer.from(h, "hex").toString("utf8"); } catch { return ""; } };
const hostOf = (d) => d.replace(/^[a-zA-Z]+:\/\//, "").split("/")[0].trim().toLowerCase();

async function tomlCheck(domain, issuer) {
  if (!domain) return { checked: false };
  const url = `https://${domain}/.well-known/xrp-ledger.toml`;
  try {
    const res = await fetch(url, { headers: { "user-agent": "xrpl-mainnet-dataset/1.0" }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return { checked: true, url, found: false, http_status: res.status };
    const text = await res.text();
    return { checked: true, url, found: true, lists_issuer: text.includes(issuer) };
  } catch (e) { return { checked: true, url, found: false, error: String(e?.cause?.code || e?.name || e) }; }
}

function assetParam(a) { return a === "XRP" ? { currency: "XRP" } : { currency: a.currency, issuer: a.issuer }; }

async function main() {
  const now = new Date();
  const date = now.toISOString().slice(0, 10);
  const sources = { asm_preview: ASM_PREVIEW, asm_seller_quality_preview: ASM_SELLER_PREVIEW, xrpl_rpc: [] };

  // 1. ASM free previews (read-only GETs)
  let asmPreview = null, asmSeller = null;
  try { asmPreview = await getJson(ASM_PREVIEW); } catch (e) { asmPreview = { error: String(e.message) }; }
  try { const s = await getJson(ASM_SELLER_PREVIEW); asmSeller = { schema: s.schema, paid_endpoint: s.paid_endpoint, price_usd: s.price_usd, verdicts: s.verdicts, timestamp: s.timestamp }; } catch (e) { asmSeller = { error: String(e.message) }; }

  const srv = await rpc("server_info", {});
  const ledgerIndex = srv.result?.info?.validated_ledger?.seq ?? null;
  sources.xrpl_rpc.push(srv.endpoint);

  // 2. Issuers
  const issuers = [], excluded = [];
  for (const c of ISSUERS) {
    const { result } = await rpc("account_info", { account: c.address, ledger_index: "validated", signer_lists: true });
    if (result.error || !result.account_data) { excluded.push({ key: c.key, address: c.address, reason: result.error || "no account_data" }); continue; }
    const a = result.account_data;
    const domainRaw = decodeDomain(a.Domain);
    const host = domainRaw ? hostOf(domainRaw) : "";
    if (c.expectDomain && host !== c.expectDomain) { excluded.push({ key: c.key, address: c.address, reason: `domain mismatch: on-ledger '${host}', expected '${c.expectDomain}'` }); continue; }
    const fl = Number(a.Flags || 0);
    const on = Object.fromEntries(Object.entries(FLAGS).map(([k, v]) => [k, Boolean(fl & v)]));
    const { result: gb } = await rpc("gateway_balances", { account: c.address, ledger_index: "validated", strict: true });
    const obligations = Object.fromEntries(Object.entries(gb.obligations || {}).map(([k, v]) => [k, Number(v)]));
    const signerLists = result.signer_lists || a.signer_lists || [];
    const regularKey = a.RegularKey || null;
    const blackholed = on.lsfDisableMaster && signerLists.length === 0 && (!regularKey || BLACKHOLES.has(regularKey));
    const rate = Number(a.TransferRate || 0);
    const transferFeePct = rate ? Math.round(((rate - 1_000_000_000) / 10_000_000) * 1e4) / 1e4 : 0;
    const toml = await tomlCheck(host, c.address);

    const notes = [];
    let score = 0;
    if (on.lsfGlobalFreeze) { notes.push("Global freeze is ON: this issuer's tokens cannot move."); score += 50; }
    if (on.lsfAllowTrustLineClawback) { notes.push("Clawback enabled: the issuer can take tokens back from holders."); score += 15; }
    if (!on.lsfNoFreeze) { notes.push("Issuer can still freeze trust lines (common for regulated issuers)."); score += 3; }
    else notes.push("NoFreeze is set: the issuer permanently gave up the ability to freeze.");
    if (on.lsfRequireAuth) { notes.push("RequireAuth: holders need issuer authorization."); score += 3; }
    if (!on.lsfDefaultRipple && Object.keys(obligations).length) { notes.push("DefaultRipple is off on an issuing account."); score += 10; }
    if (transferFeePct > 0) { notes.push(`Transfer fee ${transferFeePct}% on every transfer.`); score += transferFeePct >= 0.5 ? 10 : 3; }
    if (!domainRaw) { notes.push("No Domain set on-ledger."); score += 15; }
    else if (toml.checked && !toml.found) { notes.push("Domain set, but xrp-ledger.toml could not be fetched."); score += 5; }
    else if (toml.found && !toml.lists_issuer) { notes.push("xrp-ledger.toml does not list this issuer address."); score += 15; }
    if (blackholed) notes.push("Blackholed: master key disabled with no usable regular key or signer list; settings can never change.");
    if (!Object.keys(obligations).length) { notes.push("No issued token balances outstanding."); score += 5; }
    score = Math.min(score, 100);
    const verdict = score >= 50 ? "HIGH" : score >= 20 ? "MEDIUM" : "LOW";

    issuers.push({
      key: c.key, label: c.label, issuer: c.address, verified_on_ledger: true,
      domain: domainRaw || null, domain_host: host || null,
      xrp_balance: Number(a.Balance) / 1e6,
      owner_count: a.OwnerCount, sequence: a.Sequence,
      flags_raw: fl,
      global_freeze: on.lsfGlobalFreeze, no_freeze: on.lsfNoFreeze, clawback: on.lsfAllowTrustLineClawback,
      require_auth: on.lsfRequireAuth, default_ripple: on.lsfDefaultRipple, disable_master: on.lsfDisableMaster,
      deposit_auth: on.lsfDepositAuth, require_dest_tag: on.lsfRequireDestTag,
      regular_key: regularKey, multisig: signerLists.length > 0, blackholed,
      transfer_fee_pct: transferFeePct,
      obligations, toml,
      risk_score: score, risk_level: verdict, risk_notes: notes,
      ledger_index: result.ledger_index ?? ledgerIndex,
    });
    await sleep(150);
  }
  const verified = new Set(issuers.map((i) => i.issuer));

  // 3. AMM pools (live discovery)
  const assets = ASSETS.filter((a) => verified.has(a.issuer));
  const poolReqs = [];
  for (const a of assets) poolReqs.push({ names: ["XRP", a.code], asset: "XRP", asset2: a });
  for (let i = 0; i < assets.length; i++) for (let j = i + 1; j < assets.length; j++) poolReqs.push({ names: [assets[i].code, assets[j].code], asset: assets[i], asset2: assets[j] });

  const raw = [];
  for (const q of poolReqs) {
    const { result } = await rpc("amm_info", { asset: assetParam(q.asset), asset2: assetParam(q.asset2), ledger_index: "validated" });
    if (result.amm) raw.push({ q, amm: result.amm, ledger_index: result.ledger_index ?? ledgerIndex });
    await sleep(120);
  }

  const codeOf = (amtObj, fallback) => {
    if (typeof amtObj === "string") return "XRP";
    const hit = ASSETS.find((a) => a.issuer === amtObj.issuer && a.currency === amtObj.currency);
    return hit ? hit.code : fallback;
  };
  const pools = raw.map(({ q, amm, ledger_index }) => {
    const base = codeOf(amm.amount, q.names[0]);
    const quote = codeOf(amm.amount2, q.names[1]);
    const slot = amm.auction_slot || null;
    return {
      pair: `${base}/${quote}`,
      amm_account: amm.account,
      base_asset: base, quote_asset: quote,
      base_issuer: typeof amm.amount === "string" ? null : amm.amount.issuer,
      quote_issuer: typeof amm.amount2 === "string" ? null : amm.amount2.issuer,
      reserve_base: amt(amm.amount), reserve_quote: amt(amm.amount2),
      trading_fee_bps: Math.round(Number(amm.trading_fee || 0)) / 10,
      lp_token_supply: Number(amm.lp_token?.value ?? 0),
      auction_slot_held: Boolean(slot?.account),
      frozen: Boolean(amm.asset_frozen || amm.asset2_frozen),
      ledger_index,
      tvl_usd_est: null, tvl_method: null,
    };
  });

  // XRP/USD reference: XRP/RLUSD pool price (RLUSD treated as $1), same method as ASM preview.
  const rlusdPool = pools.find((p) => [p.base_asset, p.quote_asset].includes("XRP") && [p.base_asset, p.quote_asset].includes("RLUSD"));
  let xrpUsd = null;
  if (rlusdPool) xrpUsd = rlusdPool.base_asset === "XRP" ? rlusdPool.reserve_quote / rlusdPool.reserve_base : rlusdPool.reserve_base / rlusdPool.reserve_quote;

  // USD price per asset code, bootstrapped from pools (XRP side or USD-stable side).
  const px = { XRP: xrpUsd };
  for (const a of ASSETS) if (a.usdStable) px[a.code] = 1;
  for (let pass = 0; pass < 3; pass++) {
    for (const p of pools) {
      const { base_asset: b, quote_asset: q, reserve_base: rb, reserve_quote: rq } = p;
      if (!rb || !rq) continue;
      if (px[b] != null && px[q] == null) px[q] = (rb * px[b]) / rq;
      if (px[q] != null && px[b] == null) px[b] = (rq * px[q]) / rb;
    }
  }
  for (const p of pools) {
    const vb = px[p.base_asset] != null ? p.reserve_base * px[p.base_asset] : null;
    const vq = px[p.quote_asset] != null ? p.reserve_quote * px[p.quote_asset] : null;
    if (vb != null && vq != null) { p.tvl_usd_est = Math.round((vb + vq) * 100) / 100; p.tvl_method = "both sides priced"; }
    else if (vb != null || vq != null) { p.tvl_usd_est = Math.round(2 * (vb ?? vq) * 100) / 100; p.tvl_method = "one side priced, doubled (AMM sides equal value)"; }
    else p.tvl_method = "unpriced";
    p.pool_price_quote_per_base = p.reserve_base ? Math.round((p.reserve_quote / p.reserve_base) * 1e10) / 1e10 : null;
  }
  pools.sort((a, b) => (b.tvl_usd_est ?? -1) - (a.tvl_usd_est ?? -1));
  pools.forEach((p, i) => { p.rank = i + 1; });

  const snapshot = {
    schema: "xrpl-mainnet-dataset.snapshot.v1",
    snapshot_date: date,
    generated_at: now.toISOString(),
    network: "xrpl:mainnet",
    validated_ledger_index: ledgerIndex,
    sources,
    xrp_usd_ref: xrpUsd != null ? Math.round(xrpUsd * 1e6) / 1e6 : null,
    xrp_usd_ref_source: "XRP/RLUSD AMM pool price (RLUSD treated as $1)",
    asset_usd_prices_est: Object.fromEntries(Object.entries(px).map(([k, v]) => [k, v == null ? null : Number(v.toPrecision(8))])),
    asm_preview: asmPreview,
    asm_seller_quality_preview: asmSeller,
    counts: { amm_pools: pools.length, issuers: issuers.length, issuers_excluded: excluded.length },
    amm_pools: pools,
    issuers,
    excluded_issuers: excluded,
    notes: [
      "Read-only public XRPL mainnet data. TVL and USD prices are estimates.",
      "Risk score is a heuristic of on-ledger issuer settings and domain verification; not investment advice.",
      "Pool universe: AMM pools discovered live for XRP and the listed assets of the verified issuers.",
    ],
    links: { cli_mcp: "https://github.com/Hobie1Kenobi/xrpl-intel-mcp", asm_xrpl_intel: "https://www.agentic-swarm-marketplace.com/xrpl-intel/" },
    disclaimer: "Information only, not investment advice.",
  };

  if (!pools.length || !issuers.length) throw new Error("Refusing to write an empty snapshot");

  const csv = (rows, cols) => [cols.join(","), ...rows.map((r) => cols.map((c) => {
    let v = r[c]; if (v == null) v = ""; if (typeof v === "object") v = JSON.stringify(v);
    v = String(v); return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  }).join(","))].join("\n") + "\n";

  const poolCols = ["snapshot_date", "rank", "pair", "amm_account", "base_asset", "quote_asset", "base_issuer", "quote_issuer", "reserve_base", "reserve_quote", "pool_price_quote_per_base", "tvl_usd_est", "tvl_method", "trading_fee_bps", "lp_token_supply", "auction_slot_held", "frozen", "ledger_index"];
  const issCols = ["snapshot_date", "key", "label", "issuer", "domain", "xrp_balance", "owner_count", "global_freeze", "no_freeze", "clawback", "require_auth", "default_ripple", "disable_master", "blackholed", "multisig", "transfer_fee_pct", "risk_score", "risk_level", "obligations", "risk_notes"];

  mkdirSync(join(ROOT, "data/history"), { recursive: true });
  const json = JSON.stringify(snapshot, null, 2) + "\n";
  writeFileSync(join(ROOT, "data/latest.json"), json);
  writeFileSync(join(ROOT, `data/history/${date}.json`), json);
  writeFileSync(join(ROOT, "data/amm_pools.csv"), csv(pools.map((p) => ({ snapshot_date: date, ...p })), poolCols));
  writeFileSync(join(ROOT, "data/issuer_risk.csv"), csv(issuers.map((r) => ({ snapshot_date: date, ...r })), issCols));
  for (const d of ["docs/data", "hf-space/data"]) {
    mkdirSync(join(ROOT, d), { recursive: true });
    copyFileSync(join(ROOT, "data/latest.json"), join(ROOT, d, "latest.json"));
  }
  console.log(JSON.stringify({ date, ledger: ledgerIndex, pools: pools.length, issuers: issuers.length, excluded, xrp_usd_ref: snapshot.xrp_usd_ref }));
}

main().catch((e) => { console.error(e); process.exit(1); });
