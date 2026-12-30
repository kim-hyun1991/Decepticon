import { blueView, readRecords, blueAction, changeFilter } from "./blue.js";
import { RadioTower, FolderSearch, ScanLine } from "lucide";
import { school, handleSchool } from "./school.js";
import { ShieldCheck } from "lucide";
import { opsView, opsAction, opsRefresh } from "./ops.js";
import { Bot } from "lucide";
import {
  LayoutDashboard,
  Server,
  Box,
  BrainCircuit,
  ClipboardCheck,
  ScrollText,
  Bell,
  Settings,
  FileChartColumn,
  PanelLeft,
  ChevronRight,
  Clock,
  RefreshCw,
  Download,
  Cpu,
  MemoryStick,
  HardDrive,
  ArrowUpRight,
  ArrowDownRight,
  TriangleAlert,
  CircleCheck,
  CircleX,
  ExternalLink,
  Database,
  Network,
} from "lucide";
const $ = (s) => document.querySelector(s),
  esc = (s) =>
    String(s)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
const icon = (node, size = 18) =>
  `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${node
    .map(
      ([tag, attrs]) =>
        `<${tag} ${Object.entries(attrs)
          .map(([k, v]) => `${k}="${v}"`)
          .join(" ")}/>`,
    )
    .join("")}</svg>`;
const names = [
    "통합 대시보드",
    "인프라",
    "컨테이너",
    "AI 리소스",
    "시스템 검증",
    "시스템 로그",
    "알림 센터",
    "보고서",
    "환경설정",
    "대응 체크리스트",
    "보안 개요",
    "사건 조사",
    "센서 모니터링",
    "에이전트 운영",
  ],
  icons = [
    LayoutDashboard,
    Server,
    Box,
    BrainCircuit,
    ClipboardCheck,
    ScrollText,
    Bell,
    FileChartColumn,
    Settings,
    ShieldCheck,
    ScanLine,
    FolderSearch,
    RadioTower,
    Bot,
  ],
  colors = ["#ff505b", "#a68bff", "#52a7ff", "#2bd4ad"],
  metrics = ["CPU 사용률", "메모리 사용률", "디스크 사용률", "네트워크"],
  statuses = { ok: "정상", warn: "주의", down: "중지" };
let page = 10,
  hours = 1,
  data,
  period = 30,
  timer,
  seq = 0,
  query = "",
  filter = "",
  visible = [0, 1],
  checked = "";
const time = (at, seconds = false) =>
    new Date(at).toTimeString().slice(0, seconds ? 8 : 5),
  stamp = (i) =>
    data.at - hours * 3600000 * (1 - i / (data.samples.length - 1)),
  alerts = () => data.events.filter((e) => e[1] !== "info"),
  go = (i, label) =>
    `<button data-page="${i}" class="link">${label}${icon(ChevronRight, 14)}</button>`;
function shell() {
  $("aside").innerHTML =
    `<div class="brand">${icon(ShieldCheck, 35)}<div>Blue Cell<small>DECEPTICON</small></div></div><nav>${[13, 10, 11, 12, 9, 0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => `${{ 13: "에이전트", 10: "보안 관제", 0: "시스템 모니터링", 4: "운영 관리", 8: "시스템" }[i] ? `<small>${{ 13: "에이전트", 10: "보안 관제", 0: "시스템 모니터링", 4: "운영 관리", 8: "시스템" }[i]}</small>` : ""}<button data-page="${i}" class="${page === i ? "active" : ""}">${icon(icons[i], 19)}${names[i]}${i === 11 && data?.incidents?.length ? `<b>${data.incidents.length}</b>` : ""}</button>`).join("")}</nav><a target="_blank" rel="noopener" href="https://github.com/kim-hyun1991/Decepticon">${icon(ExternalLink)} GitHub 저장소</a><div class="account"><strong>BC</strong><div>학교 보안센터<small>개인 작업공간</small></div></div>`;
  $("header").innerHTML =
    `<button id="menu" aria-label="메뉴">${icon(PanelLeft, 20)}</button><span class="crumb">Blue Cell ${icon(ChevronRight, 14)}</span>${names[page]}<span class="mode ${data?.mode === "demo" ? "warn" : "ok"}">${icon(Database, 14)} ${data?.mode === "demo" ? "데모 데이터" : "실제 데이터"}</span><button id="bell" aria-label="${page === 9 ? "학교 경보 전체" : "알림 센터"}" ${page === 9 ? 'data-rank="0"' : ""} data-page="${page >= 10 && page <= 12 ? 11 : page === 9 ? 9 : 6}" class="${(page >= 9 && page !== 13 ? data?.incidents?.length : data ? alerts().length : 0) ? "notify" : ""}">${icon(Bell, 20)}</button>`;
}
function graph(k, mini = false) {
  const values = data.samples.map((s) => s[k]),
    list = mini ? values.slice(-35) : values,
    min = mini ? Math.min(...list) : 0,
    max = mini ? Math.max(...list) : 100,
    id = `grad${mini}${k}`,
    points = list
      .map(
        (v, i) =>
          `${(i * 600) / (list.length - 1)},${(mini ? 160 : 200) - ((v - min) / (max - min || 1)) * (mini ? 130 : 200)}`,
      )
      .join(" ");
  return `<svg class="${mini ? "spark" : "line"}" viewBox="0 0 600 200" preserveAspectRatio="none"><defs><linearGradient id="${id}" x2="0" y2="1"><stop stop-color="${colors[k]}" stop-opacity="${mini ? 0.38 : 0.23}"/><stop offset="1" stop-color="${colors[k]}" stop-opacity="0"/></linearGradient></defs><polygon points="0,200 ${points} 600,200" fill="url(#${id})"/><polyline points="${points}" stroke-linejoin="round" fill="none" vector-effect="non-scaling-stroke" stroke="${colors[k]}" stroke-width="${mini ? 1.6 : 2}"/></svg>`;
}
function cards() {
  return `<div class="cards">${metrics
    .map((n, i) => {
      const v = data.samples.at(-1)[i],
        delta = v - data.samples.at(-2)[i];
      return `<article style="--accent:${colors[i]}"><h3><i>${icon([Cpu, MemoryStick, HardDrive, Network][i], 19)}</i>${n}</h3><div class="value">${v.toFixed(1)}<em>${i === 3 ? "Mbps" : "%"}</em></div><small><span class="${delta > 0 ? "down" : "ok"}">${icon(delta > 0 ? ArrowUpRight : ArrowDownRight, 14)}${Math.abs(delta).toFixed(1)}${i === 3 ? "" : "%p"}</span> 직전 대비</small>${graph(i, true)}</article>`;
    })
    .join("")}</div>`;
}
function trend() {
  return `<article><h2>리소스 사용 추이<div class="legend">${["CPU", "메모리", "디스크"].map((s, i) => `<button data-line="${i}" aria-pressed="${visible.includes(i)}"><u style="background:${colors[i]}"></u>${s}</button>`).join("")}</div></h2><div class="plot">${[100, 75, 50, 25, 0].map((n, i) => `<div style="top:${i * 25}%"><span>${n}%</span></div>`).join("")}${visible.map((k) => graph(k)).join("")}<footer>${Array.from({ length: 7 }, (_, i) => `<span>${time(stamp(((data.samples.length - 1) * i) / 6))}</span>`).join("")}</footer><output hidden></output></div></article>`;
}
function donut() {
  let offset = 0;
  const n = data.services.length,
    rows = Object.keys(statuses).map((k) => [
      k,
      data.services.filter((s) => s[1] === k).length,
    ]);
  return `<article><h2>컨테이너 상태${go(2, "전체 보기")}</h2><div class="donut"><div class="ring"><svg viewBox="0 0 120 120">${rows
    .map(([k, v]) => {
      let len = (v * 100) / n;
      offset += len;
      return `<circle class="${k}" cx="60" cy="60" r="51" pathLength="100" stroke="currentColor" fill="none" stroke-width="11" stroke-dasharray="${Math.max(0, len - (v === n ? 0 : 1))} 100" stroke-dashoffset="${len - offset}"/>`;
    })
    .join(
      "",
    )}</svg><div>${n}<small>전체 컨테이너</small></div></div><div class="counts">${rows.map(([k, v]) => `<button data-state="${k}"><u class="${k}"></u>${statuses[k]}<b>${v}</b></button>`).join("")}</div></div></article>`;
}
const empty = "<p>표시할 데이터가 없습니다.</p>";
function table(head, rows) {
  return `<div class="scroll"><table><thead><tr>${head.map((n) => `<th>${n}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((v) => `<td>${v}</td>`).join("")}</tr>`).join("")}</tbody></table>${rows.length ? "" : empty}</div>`;
}
function search(options) {
  return `<div class="search"><input placeholder="검색" aria-label="검색" value="${esc(query)}"><select id="filter" aria-label="상태"><option value="">전체</option>${Object.entries(
    options,
  )
    .map(
      ([k, v]) =>
        `<option value="${k}" ${filter === k ? "selected" : ""}>${v}</option>`,
    )
    .join("")}</select></div>`;
}
function matches(row) {
  return (
    (!filter || filter === row[1]) &&
    row.join(" ").toLowerCase().includes(query.toLowerCase())
  );
}
function services() {
  return `<article class="list"><h2>컨테이너 현황${!page ? go(2, "전체 보기") : ""}</h2>${page ? search(statuses) : ""}${table(
    ["컨테이너명", "상태", "CPU", "메모리", "가동 시간"],
    data.services
      .filter(matches)
      .slice(0, page ? 100 : 5)
      .map(([name, k, c, m, t]) => [
        `<span class="name">${icon(Box, 16)}${esc(name)}</span>`,
        `<span class="badge ${k}"><u></u>${statuses[k]}</span>`,
        c + "%",
        `<span class="bar"><span style="width:${m}%;background:${m >= 80 ? "#ffb454" : "#9b85fa"}"></span></span>${m}%`,
        esc(t),
      ]),
  )}</article>`;
}
function events() {
  return `<article class="list"><h2>${page ? names[page] : "최근 이벤트"}${page ? "" : go(5, "전체 보기")}</h2>${page ? search(page === 6 ? { warn: "주의", error: "오류" } : { warn: "주의", info: "정보", error: "오류" }) : ""}${
    (page === 6 ? alerts() : data.events)
      .filter(matches)
      .slice(0, page ? 200 : 4)
      .map(
        ([age, k, text, source]) =>
          `<div class="event"><i class="${k === "info" ? "ok" : k === "warn" ? "warn" : "down"}" title="${k}">${icon({ info: CircleCheck, warn: TriangleAlert, error: CircleX }[k], 16)}</i><div>${esc(text)}<small>${esc(source)}</small></div><small>${age}분 전</small></div>`,
      )
      .join("") || empty
  }</article>`;
}
const download = `<button class="primary" id="download">${icon(Download, 16)} CSV 내보내기</button>`;
function content() {
  switch (page) {
    case 13:
      return opsView(13, { icon, esc });
    case 10:
    case 11:
    case 12:
      return blueView(page, data, hours, icon, esc, go);
    case 9:
      return school(data, icon);
    case 0:
      return (
        cards() +
        `<section>${trend()}${donut()}${services()}${events()}</section>`
      );
    case 1:
      return cards() + trend() + historyTable();
    case 2:
      return services();
    case 3:
      return `<article><h2>모델별 사용량</h2>${table(
        ["모델", "토큰", "비용 (USD)", "응답 시간 (ms)"],
        data.models.map(([n, ...a]) => [esc(n), ...a]),
      )}</article>`;
    case 4:
      return `<article><h2>모니터링 연결 검증<button class="primary" id="check">검증 실행</button></h2><p>${checked || "대시보드 API와 지표 응답을 확인합니다. 컨테이너 자체를 테스트하지 않습니다."}</p></article>`;
    case 5:
    case 6:
      return events();
    case 7:
      return historyTable();
    case 8:
      return `<article><h2>자동 새로고침<select id="period">${[0, 10, 30, 60].map((v) => `<option ${period === v ? "selected" : ""} value="${v}">${v ? v + "초" : "사용 안 함"}</option>`).join("")}</select></h2><p>현재 탭에서 적용됩니다. 실제 지표는 서버의 METRICS_URL 설정을 통해 연결합니다.</p></article>`;
  }
}
function historyTable() {
  return `<article><h2>리소스 측정 기록</h2>${table(["측정 시간", "CPU (%)", "메모리 (%)", "디스크 (%)", "네트워크 (Mbps)"], data.samples.map((s, i) => [new Date(stamp(i)).toLocaleString("ko-KR"), ...s]).reverse())}</article>`;
}
function render() {
  shell();
  $("main").innerHTML =
    `<div class="title"><div><h1>${names[page]}</h1><small><u class="${page === 13 || period ? "ok" : ""}"></u>${page === 13 ? "런타임 운영자 콘솔" : `마지막 업데이트 ${time(data.at, true)} · ${period ? period + "초마다 갱신" : "수동 갱신"}`}</small></div><div class="actions">${[0, 1, 7, 10].includes(page) ? `<label>${icon(Clock, 16)}<select aria-label="시간 범위" id="hours">${[1, 6, 24].map((h) => `<option value="${h}" ${hours === h ? "selected" : ""}>최근 ${h}시간</option>`).join("")}</select></label>` : ""}<button id="refresh" aria-label="새로고침">${icon(RefreshCw, 16)}</button>${[0, 1, 7].includes(page) ? download : ""}</div></div>${content()}`;
  const plot = $(".plot");
  if (plot) {
    const out = $("output");
    plot.onmousemove = (e) => {
      let p = Math.max(
          0,
          Math.min(
            1,
            (e.clientX - plot.getBoundingClientRect().left) / plot.clientWidth,
          ),
        ),
        i = Math.round(p * (data.samples.length - 1));
      out.hidden = false;
      out.style.left = `min(${p * 100}%,100% - 145px)`;
      out.innerHTML =
        time(stamp(i), true) +
        visible.map((k) => `<br>${metrics[k]} ${data.samples[i][k]}%`).join("");
    };
    plot.onmouseleave = () => (out.hidden = true);
  }
}
async function load() {
  const id = ++seq;
  clearTimeout(timer);
  $("main").setAttribute("aria-busy", "true");
  try {
    const r = await fetch("/api/metrics?hours=" + hours),
      result = await r.json();
    if (id !== seq) return;
    if (!r.ok) throw Error();
    await readRecords();
    if (id !== seq) return;
    data = result;
    render();
  } catch {
    if (id === seq) {
      data = null;
      $("aside").innerHTML = $("header").innerHTML = "";
      $("main").innerHTML =
        '<article><h2>지표를 불러오지 못했습니다.<button id="refresh">다시 시도</button></h2><p>수집기 연결과 데이터 형식, 수집 시각을 확인하세요.</p></article>';
    }
  } finally {
    if (id === seq) {
      $("main").removeAttribute("aria-busy");
      schedule();
    }
  }
}
function schedule() {
  clearTimeout(timer);
  if (period)
    timer = setTimeout(
      () =>
        document.querySelector("dialog[open]") ||
        document.activeElement.matches("input,select")
          ? schedule()
          : load(),
      period * 1000,
    );
}
document.onclick = async (e) => {
  const b = e.target.closest("button,tr[data-event]");
  if (!b) {
    if (!e.target.closest("aside")) document.body.classList.remove("open");
    return;
  }
  const d = b.dataset;
  if (b.id === "menu") {
    document.body.classList.toggle(innerWidth <= 900 ? "open" : "compact");
    return;
  }
  if (b.id === "refresh") {
    if (page === 13) {
      await opsRefresh();
      return render();
    }
    return load();
  }
  if (page === 13) {
    if (b.dataset.ops && (await opsAction(b, render, { icon, esc }))) return;
    return;
  }
  if (!data) return;
  if (page >= 10 && blueAction(b, data, icon, esc, render)) return;
  if (page === 9 && handleSchool(b, data)) return render();
  if (d.page != null || d.state) {
    page = Number(d.page ?? 2);
    filter = d.state || "";
    query = "";
    document.body.classList.remove("open");
    window.scrollTo(0, 0);
    if (page === 13) opsRefresh().then(render);
    else render();
  }
  if (d.line != null) {
    let k = +d.line;
    visible = visible.includes(k)
      ? visible.length > 1
        ? visible.filter((x) => x !== k)
        : visible
      : [...visible, k];
    render();
  }
  if (b.id === "check") {
    b.disabled = true;
    try {
      let [h, m] = await Promise.all(
        ["/api/health", "/api/metrics"].map(async (u) => {
          const r = await fetch(u, { cache: "no-store" });
          if (!r.ok) throw Error();
          return r.json();
        }),
      );
      if (h.status !== "ok" || !m.samples.length) throw Error();
      checked = `${time(Date.now(), true)} · API 정상 · ${m.mode === "demo" ? "데모 (실제 서버 미연결)" : "실제 수집기 응답 정상"} · 측정값 ${m.samples.length}개`;
    } catch {
      checked = "검증 실패 · API 응답을 확인하세요.";
    }
    if (data && page === 4) render();
  }
  if (b.id === "download") {
    const csv = [
        "mode,time,cpu_percent,memory_percent,disk_percent,network_mbps",
        ...data.samples.map((s, i) =>
          [data.mode, new Date(stamp(i)).toISOString(), ...s].join(","),
        ),
      ].join("\r\n"),
      a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = `${data.mode}-${hours}h-${data.at}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
};
document.onchange = ({ target: t }) => {
  if (t.id === "case-filter") {
    changeFilter(t.value);
    render();
  }
  if (t.id === "hours") {
    hours = +t.value;
    load();
  }
  if (t.id === "period") {
    period = +t.value;
    schedule();
    render();
  }
  if (t.id === "filter") {
    filter = t.value;
    render();
  }
};
document.oninput = ({ target: t }) => {
  if (t.matches("input")) {
    query = t.value;
    const temp = document.createElement("template");
    temp.innerHTML = page === 2 ? services() : events();
    const searchBar = $(".search");
    while (searchBar.nextElementSibling) searchBar.nextElementSibling.remove();
    searchBar.after(
      ...Array.from(temp.content.firstElementChild.children).slice(2),
    );
  }
};
load();
