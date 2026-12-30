import {
  Activity,
  RadioTower,
  ShieldAlert,
  FolderSearch,
  Server,
  Monitor,
  Cloud,
  Mail,
  Database,
  ChevronRight,
  Download,
  X,
  Check,
} from "lucide";
import { guides, zones, queue } from "./school.js";
const levels = { critical: "긴급", high: "높음", medium: "주의" },
  tone = { critical: "down", high: "warn", medium: "blue" };
const states = ["신규", "조사 중", "조치 완료"],
  owners = ["미지정", "정보보호팀", "전산실", "개인정보 담당"];
const clock = (t) =>
  new Date(t).toLocaleTimeString("en-GB", {
    timeZone: "Asia/Seoul",
    hour: "2-digit",
    minute: "2-digit",
  });
const when = (t) =>
  new Date(t).toLocaleString("ko-KR", {
    timeZone: "Asia/Seoul",
    hour12: false,
  });
const options = (arr, chosen) =>
  arr
    .map((v) => `<option ${v === chosen ? "selected" : ""}>${v}</option>`)
    .join("");
let filter = "",
  records = [],
  ready = false;
export async function readRecords() {
  try {
    const r = await fetch("/api/cases");
    if (!r.ok) throw Error();
    records = await r.json();
    ready = true;
  } catch {
    ready = false;
  }
}
function key(d, a) {
  return d.mode + ":" + a.id;
}
function current(d, a) {
  return (
    records.find((r) => r.incident === key(d, a)) || {
      owner: "미지정",
      status: "신규",
    }
  );
}
function traffic(d, hours) {
  const rows = d.traffic;
  if (!rows)
    return "<article><h2>이벤트 추이</h2><p>추이 데이터 미연결</p></article>";
  const max = Math.max(4, Math.ceil(Math.max(...rows.flat()) / 20) * 20);
  return `<article><h2>이벤트 추이<div class="legend"><u class="blue"></u>전체 이벤트 <u class="warn"></u>의심 이벤트</div></h2><div class="curve">${[0, 1, 2, 3, 4].map((i) => `<div style="top:${i * 25}%"><span>${(max * (4 - i)) / 4}</span></div>`).join("")}${[
    "#448bff",
    "#f8a854",
  ]
    .map((c, k) => {
      const points = rows
        .map(
          (r, i) =>
            `${(i * 600) / (rows.length - 1)},${200 - (200 * r[k]) / max}`,
        )
        .join(" ");
      return `<svg class="line" viewBox="0 0 600 200" preserveAspectRatio="none"><defs><linearGradient id="fill${k}" x2="0" y2="1"><stop stop-color="${c}" stop-opacity=".45"/><stop offset="1" stop-color="${c}" stop-opacity=".02"/></linearGradient></defs><polygon fill="url(#fill${k})" points="0,200 ${points} 600,200"/><polyline points="${points}" fill="none" stroke="${c}" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`;
    })
    .join(
      "",
    )}<footer>${Array.from({ length: 7 }, (_, i) => `<span>${clock(d.at - (6 - i) * hours * 600000)}</span>`).join("")}</footer><div class="hotspots">${rows.map(([n, m], i) => `<span title="${clock(d.at - hours * 3600000 * (1 - i / (rows.length - 1)))} KST · 전체 ${n} · 의심 ${m}"></span>`).join("")}</div></div></article>`;
}
const healthy = (d, s) => d.at >= s.lastSeen && d.at - s.lastSeen <= 120000;
export function blueView(page, d, hours, icon, esc, go) {
  const rows = queue(d.incidents || [], 0),
    sensors = d.sensors || [],
    online = sensors.filter((s) => healthy(d, s)).length,
    critical = rows.filter((a) => a.severity === "critical").length,
    working = rows.filter((a) => current(d, a).status === states[1]).length;
  const sensorList = `<article class="feeds"><h2>센서 상태${page === 10 ? go(12, "전체 보기") : "<small>최근 2분 기준</small>"}</h2>${
    sensors
      .slice(0, page === 10 ? 5 : 60)
      .map(
        (s, i) =>
          `<div>${icon([Server, Monitor, Cloud, Mail, Database][i % 5], 17)}<b>${esc(s.name)}</b>${page === 12 ? `<small>${s.count.toLocaleString()}건 · ${when(s.lastSeen)} KST</small>` : ""}<span class="${healthy(d, s) ? "ok" : "warn"}"><u></u>${healthy(d, s) ? "정상" : "확인 필요"}</span></div>`,
      )
      .join("") || "<p>연결된 센서가 없습니다.</p>"
  }</article>`;
  if (page === 12) return sensorList;
  const tableRows = rows.filter(
    (a) =>
      page !== 11 ||
      !filter ||
      current(d, a).status === filter ||
      levels[a.severity] === filter,
  );
  const cases = `<article><h2>${page === 10 ? "주요 보안 사건" : "사건 목록"}${page === 10 ? go(11, "전체 보기") : `<select aria-label="사건 필터" id="case-filter">${options(["전체", ...states, ...Object.values(levels)], filter)}</select>`}</h2>${!ready ? "<p>조사 기록 저장소 미연결</p>" : ""}<div class="scroll"><table class="cases"><thead><tr>${["심각도", "사건명", "발생 구역", "시각 (KST)", "담당", "상태", ""].map((s) => `<th>${s}</th>`).join("")}</tr></thead><tbody>${tableRows
    .slice(0, page === 10 ? 5 : 200)
    .map((a) => {
      const r = current(d, a);
      return `<tr data-event="${a.id}"><td><span class="badge ${tone[a.severity]}"><u></u>${levels[a.severity]}</span></td><td><button data-open="${a.id}">${icon(guides[a.kind][1], 16)}${guides[a.kind][0]}</button></td><td>${zones[a.zone]}</td><td title="${when(a.time)}">${clock(a.time)}</td><td>${ready ? r.owner : "—"}</td><td class="${r.status === states[2] ? "ok" : r.status === states[1] ? "blue" : ""}">${ready ? r.status : "—"}</td><td>${icon(ChevronRight, 16)}</td></tr>`;
    })
    .join(
      "",
    )}</tbody></table>${tableRows.length ? "" : `<p>${d.incidents ? "조건에 맞는 사건이 없습니다." : "사건 수집기 미연결"}</p>`}</div></article>`;
  if (page === 11)
    return (
      cases +
      `<article><h2>조사 이력 <small>이 브라우저 · 최근 500건</small></h2>${
        records
          .filter((r) => r.incident.startsWith(d.mode + ":"))
          .map(
            (r) =>
              `<div class="log"><b>${esc(r.incident)} · ${r.status} · ${r.owner}</b><small>${when(r.saved)} KST</small>${esc(r.note)}</div>`,
          )
          .join("") || "<p>기록이 없습니다.</p>"
      }</article>`
    );
  const cards = [
    [
      "수집 이벤트",
      Activity,
      "#569cff",
      d.traffic?.reduce((v, r) => v + r[0], 0),
      `최근 ${hours}시간`,
    ],
    [
      "긴급 경보",
      ShieldAlert,
      "#ff6879",
      d.incidents ? critical : null,
      `전체 ${rows.length}건`,
    ],
    [
      "조사 중",
      FolderSearch,
      "#aa94ff",
      d.incidents && ready ? working : null,
      "이 브라우저",
    ],
    [
      "정상 센서",
      RadioTower,
      "#32d5b1",
      sensors.length ? online : null,
      `전체 ${sensors.length}개`,
    ],
  ];
  return `<div class="cards bc">${cards.map(([n, node, c, num, h], i) => `<article style="--accent:${c}"><h3><i>${icon(node, 20)}</i>${n}</h3><div class="value">${num == null ? "—" : num.toLocaleString()}<small>${num == null ? "미연결" : h}</small></div></article>`).join("")}</div><section class="bc-grid">${traffic(d, hours)}${sensorList}</section>${cases}`;
}
export function blueAction(b, d, icon, esc, render) {
  const id = b.dataset.open || b.dataset.event;
  if (!id) return false;
  const a = d.incidents.find((v) => v.id === id),
    r = current(d, a),
    dialog = document.querySelector("dialog"),
    history = records.filter((item) => item.incident === key(d, a)),
    g = guides[a.kind];
  dialog.innerHTML = `<h2>사건 조사<button aria-label="닫기" id="dismiss">${icon(X)}</button></h2><div class="detail"><small>${esc(key(d, a))} · ${when(a.time)} KST</small><h3>${g[0]} · ${zones[a.zone]}</h3><b class="${tone[a.severity]}">${levels[a.severity]} / ${d.mode === "demo" ? "모의훈련" : "수집기 경보"}</b><ol>${g
    .slice(2)
    .map((s) => `<li>${s}</li>`)
    .join(
      "",
    )}</ol><form><div class="actions"><select aria-label="처리 상태" name="status">${options(states, r.status)}</select><select aria-label="담당" name="owner">${options(owners, r.owner)}</select></div><textarea name="note" required maxlength="600" placeholder="조사 내용을 입력하세요. 개인정보 및 비밀정보 입력 금지"></textarea><small role="status">이 브라우저 전용 기록입니다. 실제 장비는 변경되지 않습니다.</small><div class="actions"><button type="button" id="report">${icon(Download, 16)}보고서</button><button class="primary" ${ready ? "" : "disabled"}>${icon(Check, 16)}조사 기록 저장</button></div></form></div>${history.map((v) => `<div class="log">${v.status} · ${v.owner}<small>${when(v.saved)} KST</small>${esc(v.note)}</div>`).join("")}`;
  dialog.querySelector("#dismiss").onclick = () => dialog.close();
  dialog.querySelector("#report").onclick = () => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob(
        [
          [
            key(d, a),
            when(a.time) + " KST",
            g[0],
            zones[a.zone],
            levels[a.severity],
            "저장된 조사 이력",
            ...history.map(
              (v) =>
                `${when(v.saved)} KST · ${v.status} · ${v.owner}\n${v.note}`,
            ),
          ].join("\n"),
        ],
        { type: "text/plain" },
      ),
    );
    link.download = `${d.mode}-${id}.txt`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  dialog.querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target,
      button = f.querySelector(".primary");
    button.disabled = true;
    try {
      const result = await fetch("/api/cases", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Blue-Console": "1" },
        body: JSON.stringify({
          incident: key(d, a),
          ...Object.fromEntries(new FormData(f)),
        }),
      });
      if (!result.ok) throw Error();
      records.unshift(await result.json());
      dialog.close();
      render();
    } catch {
      button.disabled = false;
      f.querySelector("small").textContent =
        "저장 실패: 입력 내용과 쿠키 설정을 확인하세요.";
    }
  };
  dialog.showModal();
  return true;
}
export function changeFilter(v) {
  filter = v === "전체" ? "" : v;
}
