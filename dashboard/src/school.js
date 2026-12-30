import {
  ShieldCheck,
  ShieldAlert,
  Mail,
  Monitor,
  Users,
  Database,
  Cloud,
  ChevronRight,
  Download,
  Clock,
  Radio,
} from "lucide";
export const zones = {
  admin: "행정실",
  classroom: "교실",
  lab: "컴퓨터실",
  staff: "교무실",
  cloud: "학교 클라우드",
};
export const guides = {
  malware: [
    "악성코드 의심 경보",
    Monitor,
    "기기 사용을 중단하고 담당자에게 알리기",
    "학교 절차에 따라 네트워크에서 분리하고 전원은 유지하기",
    "보안 담당자가 원본 로그와 발생 시각을 보존하도록 요청하기",
  ],
  sharing: [
    "외부 공유 경고",
    Cloud,
    "개인정보 보호 담당자에게 즉시 알리기",
    "공유 범위와 변경 이력을 보존하고 불필요한 공유 중단 요청하기",
    "학생 정보 포함 여부와 보고 의무를 담당자와 확인하기",
  ],
  login: [
    "비정상 로그인 알림",
    Users,
    "등록된 별도 연락처로 본인 활동 여부 확인하기",
    "미승인 활동이면 계정 보호 절차를 관리자에게 요청하기",
    "관리자와 다중 인증 적용 상태 및 로그인 기록 확인하기",
  ],
  mail: [
    "피싱 의심 메일",
    Mail,
    "링크와 첨부 파일을 열지 않도록 수신자에게 공지하기",
    "학교의 공식 신고 채널로 원본 보존 요청하기",
    "보안 담당자에게 유사 메일 차단 및 수신자 안내 요청하기",
  ],
  backup: [
    "백업 실패",
    Database,
    "백업 담당자에게 마지막 성공 시점 확인 요청하기",
    "기존 정상 백업을 덮어쓰지 않도록 보존하기",
    "분리된 환경에서 복원 가능 여부 확인 요청하기",
  ],
};
const levels = ["전체", "긴급", "높음", "주의"],
  tone = ["all", "down", "warn", "blue"];
export function rank(a) {
  return a.severity === "critical" ? 1 : a.severity === "high" ? 2 : 3;
}
export function queue(rows, level) {
  return rows
    .filter((a) => !level || rank(a) === level)
    .sort((a, b) => rank(a) - rank(b) || b.time - a.time);
}
let level = 0,
  chosen = "",
  progress = new Map();
const key = (a, mode) => [mode, a.id, a.kind, a.zone, a.time].join(":");
const date = (t) =>
  new Date(t).toLocaleString("ko-KR", {
    timeZone: "Asia/Seoul",
    hour12: false,
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
export function school(data, icon) {
  const { incidents, mode } = data;
  if (!incidents)
    return `<article><h2>학교 경보 미연결</h2><p>수집기에 보안 경보 데이터가 없습니다. 학교의 안전 여부를 판단할 수 없습니다.</p></article>`;
  const rows = queue(incidents, level),
    a = rows.find((r) => key(r, mode) === chosen) || rows[0];
  chosen = a ? key(a, mode) : "";
  const steps = a ? guides[a.kind].slice(2) : [],
    marks = progress.get(chosen) || new Set();
  const banner = `<div class="source">${icon(Radio, 17)}${mode === "demo" ? "모의훈련 · 실제 학교 장비에 연결되지 않았습니다." : "수집기 경보 · 원본 장비에서 사실 여부를 확인하세요."}</div>`;
  const cards = `<div class="priorities">${levels
    .map((name, i) => {
      const n = queue(incidents, i).length;
      return `<button data-rank="${i}" class="${tone[i]}" aria-pressed="${level === i}"><span>${icon(i ? ShieldAlert : ShieldCheck, 20)}${name} 경보</span><strong>${n}<small>건</small></strong><div><div style="width:${(n * 100) / (incidents.length || 1)}%"></div></div></button>`;
    })
    .join("")}</div>`;
  const list = `<article class="inbox"><h2>보안 경보 <small>심각도순 · 동일 등급은 최신순</small></h2>${rows.map((r) => `<button data-case="${key(r, mode)}" aria-pressed="${key(r, mode) === chosen}"><i>${icon(guides[r.kind][1], 20)}</i><div>${guides[r.kind][0]}<small>${zones[r.zone]} · ${date(r.time)} KST</small></div><span class="badge ${tone[rank(r)]}">${levels[rank(r)]}</span>${icon(ChevronRight, 15)}</button>`).join("") || "<p>선택한 등급의 수신 경보가 없습니다.</p>"}</article>`;
  const detail = `<article class="response"><h2>${icon(ShieldCheck, 20)} 초기 대응 안내</h2>${a ? `<div class="incident"><small class="${tone[rank(a)]}">${levels[rank(a)]} · ${zones[a.zone]}</small><h3>${guides[a.kind][0]}</h3><small>${icon(Clock, 13)} ${date(a.time)} KST</small></div><h2>대응 체크리스트 <small>${marks.size} / ${steps.length}</small></h2>${steps.map((s, i) => `<button data-step="${i}" aria-pressed="${marks.has(i)}"><span>${marks.has(i) ? "✓" : i + 1}</span>${s}</button>`).join("")}<small>이 탭에서만 기록됩니다. 실제 조치는 자동으로 실행되지 않습니다.</small><button class="primary" id="handoff">${icon(Download, 16)}인계 메모 저장</button>` : "<p>목록에서 경보를 선택하세요.</p>"}</article>`;
  return banner + cards + `<section class="campus">${list}${detail}</section>`;
}
export function handleSchool(b, data) {
  const d = b.dataset;
  if (d.rank !== undefined) {
    level = Number(d.rank);
    chosen = "";
    return true;
  }
  if (d.case) {
    chosen = d.case;
    return true;
  }
  const a = data.incidents?.find((r) => key(r, data.mode) === chosen);
  if (!a) return false;
  const marks = progress.get(chosen) || new Set();
  if (d.step !== undefined) {
    const n = Number(d.step);
    if (marks.has(n)) marks.delete(n);
    else marks.add(n);
    progress.set(chosen, marks);
    return true;
  }
  if (b.id === "handoff") {
    const lines = [
      data.mode === "demo"
        ? "모의훈련 (실제 경보 아님)"
        : "수집기 경보 (사실 확인 필요)",
      new Date(a.time).toISOString(),
      zones[a.zone],
      levels[rank(a)],
      guides[a.kind][0],
      ...guides[a.kind]
        .slice(2)
        .map((s, i) => `${marks.has(i) ? "[확인]" : "[미확인]"} ${s}`),
      "수동 확인 기록이며 조치 결과를 증명하지 않습니다.",
    ];
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" }),
    );
    link.download = `${data.mode}-handoff-${a.time}.txt`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  return false;
}
