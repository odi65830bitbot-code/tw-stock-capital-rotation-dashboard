import { useState } from "react";

type Dataset = { status: string; data: Record<string, unknown> | null };
type Factor = { name: string; side: number | null; detail: string };
type Signal = { stock_code: string; stock_name: string; event: string | null; direction: number; reason: string; factors: Factor[]; trade_date: string };
type Props = { datasets: Record<string, Dataset>; portfolio: { id: string }[]; portfolioLoaded: boolean; onNavigateToStock: (code: string) => void; news: { title: string; link: string; pubDate: string }[] };
const categories = ["首買", "首賣", "首賣轉首買", "首買轉首賣", "多頭共振", "空頭共振"];
const count = (s: Signal, side: number) => s.factors.filter(f => f.side === side).length;
const matches = (s: Signal, category: string) => category === "全部" ? !!s.event || count(s,1)>=4 || count(s,-1)>=4 : category === "多頭共振" ? count(s,1)>=4 && s.direction===1 : category === "空頭共振" ? count(s,-1)>=4 && s.direction===-1 : s.event===category;
const color = (n: number) => n>0 ? "#b91c1c" : n<0 ? "#15803d" : "inherit";
export default function InvestorHome({ datasets, portfolio, portfolioLoaded, onNavigateToStock, news }: Props) {
  const [filter,setFilter] = useState("全部");
  const [limit,setLimit] = useState(15);
  const ds = datasets.investorSignals;
  const payload = ds?.data;
  const signals = ds?.status==="ready" && payload?.status==="ok" && Array.isArray(payload.records) ? payload.records.filter((r): r is Signal => !!r && typeof r.stock_code==="string" && Array.isArray(r.factors)) : [];
  const ready = ds?.status==="ready" && payload?.status==="ok" && signals.length>0;
  const date = String(payload?.data_timestamp || "未提供");
  const market = datasets.marketData?.data;
  const index = (Array.isArray(market?.records) ? market.records : []).find(r=>r.index_name==="TAIEX");
  const marketDate = String(index?.trade_date || market?.as_of_date || "未提供");
  const today = new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Taipei"}).format(new Date());
  const old = ready && date !== "未提供" && (Date.parse(today)-Date.parse(date))/86400000 > 3;
  const byCode = new Map(signals.map(s=>[s.stock_code,s]));
  const ids = [...new Set(portfolio.map(p=>String(p.id).trim()).filter(Boolean))];
  const list = signals.filter(s=>matches(s,filter)).sort((a,b)=>Math.max(count(b,1),count(b,-1))-Math.max(count(a,1),count(a,-1)) || a.stock_code.localeCompare(b.stock_code));
  const metric = (v: unknown) => typeof v==="number" && Number.isFinite(v) ? v.toLocaleString("zh-TW",{maximumFractionDigits:2}) : "未提供";
  const row = (s: Signal) => <article key={s.stock_code} style={{borderTop:"1px solid var(--line)",padding:"12px 0"}}>
    <div style={{display:"flex",flexWrap:"wrap",alignItems:"center",gap:8}}>
      <button type="button" onClick={()=>onNavigateToStock(s.stock_code)} style={{fontWeight:700}}>{s.stock_code} {s.stock_name}</button>
      <strong style={{color:color(s.direction)}}>{s.event || (s.direction>0?"偏多狀態":s.direction<0?"偏空狀態":"中性")}</strong>
      <span style={{color:color(1)}}>多 {count(s,1)}/6</span><span style={{color:color(-1)}}>空 {count(s,-1)}/6</span>
      <span>缺資料 {s.factors.filter(f=>f.side===null).length} 項</span>
    </div>
    <p style={{margin:"6px 0"}}>{s.reason}</p>
    <details><summary>觸發依據與共振明細</summary>{s.factors.map(f=><p key={f.name} style={{margin:"5px 0",color:color(f.side??0)}}>{f.name}：{f.side===null?"未提供":f.side>0?"多":f.side<0?"空":"中性"} · {f.detail}</p>)}</details>
  </article>;
  return <section className="page-stack">
    <section className="panel">
      <h2>市場狀態</h2>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(130px,1fr))",gap:12}}>
        <div><small>加權指數</small><h3>{metric(index?.close)}</h3></div>
        <div><small>漲跌幅</small><h3 style={{color:color(Number(index?.change_pct))}}>{metric(index?.change_pct)}{typeof index?.change_pct==="number"?"%":""}</h3></div>
        <div><small>整戶融資維持率</small><h3>未接入</h3></div>
      </div>
      <small>大盤日期：{marketDate} · 盤後批次，非即時行情</small>
    </section>
    <section className="panel">
      <h2>我的持股警示</h2>
      {!portfolioLoaded ? <p>正在讀取持股…</p> : ids.length===0 ? <p>目前未讀取到持股，請至「我的持股」確認。</p> : <>
        <p>已讀取 {ids.length} 檔 · 有資料 {ids.filter(id=>byCode.has(id)).length} 檔</p>
        {ids.map(id=>byCode.get(id)).filter((s):s is Signal=>!!s).sort((a,b)=>Number(b.event==="首買轉首賣")-Number(a.event==="首買轉首賣") || count(b,-1)-count(a,-1)).map(row)}
        {ids.filter(id=>!byCode.has(id)).map(id=><p key={id}><button onClick={()=>onNavigateToStock(id)}>{id}</button> · 訊號資料不足，不能判定無訊號</p>)}
      </>}
    </section>
    <section className="panel">
      <h2>買賣訊號與萬箭齊發</h2>
      <p>資料日期：{date} · {ready? "已評估 "+signals.length+" 檔／當日樣本 "+String(payload?.total_records??"未知")+" 檔":"尚無可用訊號資料"}</p>
      {old&&<p role="alert">歷史資料，非今日訊號；請先更新盤後資料。</p>}
      <p>暫定 MA20 觀察模型，非原策略、未回測。共振為同向條件數，非勝率；基本面尚未接入。</p>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(125px,1fr))",gap:8}}>
        {categories.map(c=><button key={c} type="button" aria-pressed={filter===c} onClick={()=>{setFilter(c);setLimit(15)}} style={{textAlign:"left",padding:12,border:filter===c?"2px solid var(--accent)":"1px solid var(--line)",borderRadius:8,background:"transparent",color:"inherit"}}>{c}<br/><strong style={{fontSize:22,color:color(c==="首賣"||c==="首買轉首賣"||c==="空頭共振"?-1:1)}}>{ready?signals.filter(s=>matches(s,c)).length:"—"}</strong></button>)}
      </div>
      <p><button onClick={()=>{setFilter("全部");setLimit(15)}} aria-pressed={filter==="全部"}>全部訊號</button> · {filter}</p>
      {!ready?<p role="status">{String(payload?.message || "等待盤後資料管線產生訊號檔案。")}</p>:list.length===0?<p>已評估樣本內無符合此分類的訊號。</p>:list.slice(0,limit).map(row)}
      {list.length>limit&&<button onClick={()=>setLimit(n=>n+30)}>顯示更多（{list.length-limit} 檔）</button>}
    </section>
    <section className="panel"><h2>近期財經重點</h2>{news.length?news.slice(0,3).map(n=><p key={n.link}><a href={n.link} target="_blank" rel="noreferrer">{n.title}</a> <small>{n.pubDate}</small></p>):<p>尚無新聞資料。</p>}</section>
  </section>;
}
