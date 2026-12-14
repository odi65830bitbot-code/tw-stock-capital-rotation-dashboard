import { useState } from "react";
import { validDate, priceAgeDays } from "../integrations/openstock/model";
import "./investor-home.css";

type Row = Record<string, unknown>;
type Props = {
  datasets: Record<string, { status: string; data: Row | null }>;
  portfolio: { id: string }[];
  portfolioLoaded: boolean;
  onNavigateToStock: (code: string) => void;
};

function index(records: unknown) {
  const rows = new Map<string, Row>();
  const seen = new Set<string>();
  if (Array.isArray(records)) for (const r of records) {
    const id = String(r?.stock_id ?? "").trim();
    if (!id || seen.has(id)) { rows.delete(id); continue; }
    seen.add(id);
    rows.set(id, r);
  }
  return rows;
}
const positive = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;
function state(row?: Row) {
  if (!row || !positive(row.close) || !positive(row.swing_defense)) return null;
  const low = row.swing_defense;
  const high = row.chandelier_exit_short ?? Number((low * 1.05).toFixed(2));
  if (!positive(high)) return null;
  const side = row.close <= low ? -1 : row.close >= high ? 1 : 0;
  const reason = side < 0 ? `收盤 ${row.close} ≤ 防守 ${low}` :
    side > 0 ? `收盤 ${row.close} ≥ 突破 ${high}` : `防守 ${low} · 收盤 ${row.close} · 突破 ${high}`;
  return { side, reason: reason + (side >= 0 && row.chandelier_exit_short == null ? "（估算）" : "") };
}

export default function InvestorHome({ datasets, portfolio, portfolioLoaded, onNavigateToStock }: Props) {
  const [filter, select] = useState("全部訊號");
  const [limit, show] = useState(10);
  const [query, search] = useState("");
  const ds = datasets.goldenExit;
  const date = validDate(ds?.data?.data_timestamp);
  const age = priceAgeDays(date);
  const prices = index(ds?.data?.records);
  if (!ds || ds.status === "loading") return <p role="status">讀取盤後資料中…</p>;
  if (ds.status !== "ready" || ds.data?.status !== "ok" || !date || age === null || age < 0 || !prices.size)
    return <p role="alert">盤後資料或日期無法確認，暫停顯示訊號。</p>;
  const context = datasets.investorSignals?.data;
  const aligned = context?.version === "golden-context-v1" && context.status === "ok" && context.data_timestamp === date;
  const prior = aligned && validDate(context.previous_date);
  const previous = index(prior && prior < date && context?.previous);
  const alpha = datasets.stockAlpha?.data;
  const flows = index(aligned ? context.records : alpha?.data_timestamp === date && alpha.status === "ok" && alpha.records);
  const held = new Set((Array.isArray(portfolio) ? portfolio : []).map(p=>String(p?.id ?? "").trim()).filter(Boolean));
  const rows = Array.from(prices, ([id, r]) => {
    const now = state(r);
    const before = state(previous.get(id));
    const side = now?.side;
    const event = !before || !side || side === before.side ? "" :
      side > 0 ? before.side < 0 ? "首賣轉首買" : "首買" : before.side > 0 ? "首買轉首賣" : "首賣";
    const f = flows.get(id);
    const parts = [f?.foreign_net_shares, f?.trustee_net_shares, f?.dealer_net_shares];
    const net = parts.every((x): x is number => typeof x === "number" && Number.isFinite(x))
      ? parts.reduce((a,b)=>a+b,0) : null;
    const sync = !!side && net !== null && Math.sign(net) === side;
    const name = String(r.stock_name || "");
    return { id, name, now, before, event, net, sync, mine: held.has(id), side };
  }).filter(r=>r.now).sort((a,b)=> Number(b.mine)-Number(a.mine) || Number(!!b.event)-Number(!!a.event)
    || Number(b.sync)-Number(a.sync) || (a.side ?? 0)-(b.side ?? 0) || a.id.localeCompare(b.id));
  const mine = rows.filter(r=>r.mine);
  const alerts = rows.filter(r=>r.side);
  const covered = rows.filter(r=>r.before).length;
  const netCount = alerts.filter(r=>r.net !== null).length;
  const filters = [
    ["全部訊號", alerts], ["我的持股", mine], ["觸及防守", alerts.filter(r=>r.side===-1)],
    ["強勢突破", alerts.filter(r=>r.side===1)], ["法人共振", alerts.filter(r=>r.sync)],
    ...["首買","首賣","首買轉首賣","首賣轉首買"].map(k=>[k,alerts.filter(r=>r.event===k)])
  ] as [string, typeof rows][];
  const list = (filters.find(([k])=>k===filter)?.[1] ?? []).filter(r=>(r.id+r.name).includes(query.trim().toUpperCase()));
  return <section className="investor">
    <div className="iv-head">
      <div><small>{age > 0 ? "歷史盤後" : "盤後"}　{date}　·　僅供觀察</small>
        <h2>{!portfolioLoaded ? "讀取持股中…" : !held.size ? "市場訊號" :
          `持股 ${held.size} 檔，${mine.filter(r=>r.side).length} 檔觸發`}</h2>
        {held.size > mine.length && <span>缺少行情　{[...held].filter(id=>!mine.some(r=>r.id===id)).join("、")}</span>}
        {portfolioLoaded && !held.size && <span>尚無持股資料，可到「我的持股」加入。</span>}
      </div>
      <input type="search" aria-label="篩選代號或名稱" placeholder="篩選代號或名稱" value={query} onChange={e=>{search(e.target.value);show(10)}}/>
    </div>
    <div className="iv-tabs">{filters.map(([k,items],i)=>{
      const unknown = (i>=5 && !covered) || (i===4 && !netCount) || (i===1 && !portfolioLoaded);
      if (i>=5 && !covered) return null;
      return <button key={k} type="button" disabled={unknown} aria-pressed={filter===k} onClick={()=>{select(k);show(10)}}>{k}　{unknown?"—":items.length}</button>;
    })}</div>
    <div className="iv-note">{covered ? `前期 ${prior} · 可比對 ${covered}/${rows.length} 檔` : "缺前一交易日資料，首買、首賣與反轉暫不判定"}　·　法人資料涵蓋 {netCount}/{alerts.length} 檔訊號</div>
    <div className="iv-list">
      {!list.length && <p role="status">{filter==="我的持股" ? "目前沒有可比對的持股" : "此篩選下沒有符合的訊號"}</p>}
      {list.slice(0,limit).map(r=><article key={r.id}>
        <button type="button" onClick={()=>onNavigateToStock(r.id)}>{r.name} <small>{r.id}</small>{r.mine && <em>持股</em>}</button>
        <strong data-side={r.side}>{r.event || (r.side===1?"強勢突破":r.side===-1?"觸及防守":"區間內")}</strong>
        <div>{r.now?.reason}{r.event && <small>前期　{r.before?.reason}</small>}</div>
        <span>{r.sync && <b>共振　</b>}{r.net===null ? "法人未提供" : `法人${r.net>0?"買超":r.net<0?"賣超":"持平"} ${Math.abs(r.net).toLocaleString("zh-TW")} 股`}</span>
      </article>)}
      {list.length>limit && <button type="button" onClick={()=>show(limit+10)}>再看 10 檔 · 尚有 {list.length-limit} 檔</button>}
    </div>
    <details><summary>訊號怎麼判定？</summary>
      <p>沿用「黃金逃頂」。收盤 ≤ 防守價優先列入防守，收盤 ≥ 突破價列入突破。突破價缺值時沿用防守價 × 1.05 估算。</p>
      <p>首頁新增觀察定義，尚未回測。前一交易日在區間內，本期突破或觸及防守才標首買或首賣。相鄰交易日直接從一側換到另一側才標反轉，同側延續不重複標首次。</p>
      <p>法人共振指同日突破且三大法人合計買超，或觸及防守且合計賣超。缺資料不列入共振。持股頁另有成本與評分條件。</p>
    </details>
  </section>;
}
