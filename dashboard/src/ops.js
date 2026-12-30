import {
  Bot,
  KeyRound,
  LogIn,
  LogOut,
  Play,
  Square,
  Send,
  ShieldCheck,
  Siren,
  ListChecks,
  NotebookPen,
  RefreshCw,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Link2Off,
  Workflow,
} from "lucide";

/**
 * Operator console for a running Decepticon runtime.
 *
 * Read: assistants, threads, thread state (OPPLAN objectives, messages,
 * pending interrupts), operator journal.
 * Act: dispatch a new agent session, send a message, answer a pending
 * approval/question, cancel the active run, validate a RoE document.
 * Every action is server-proxied to the runtime; the browser never holds
 * runtime credentials.
 */

const STATUS = { pending: "대기", "in-progress": "진행 중", completed: "완료", blocked: "차단", cancelled: "취소" };
const RUN = { pending: "대기", running: "실행 중", interrupted: "승인 대기", completed: "완료", error: "오류" };

let status = null; // { configured, signedIn }
let overview = null; // { configured, reachable, assistants, threads, pending }
let journal = [];
let detail = null; // current thread detail
let loading = false;
let message = "";
let signingIn = true;

const $ = (s) => document.querySelector(s);
const enc = (s) => encodeURIComponent(String(s));

async function api(path, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(options.method && options.method !== "GET"
        ? { "X-Operator-Console": "1" }
        : {}),
      ...(options.headers ?? {}),
    },
    cache: "no-store",
  });
  let data = null;
  const text = await res.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  return { ok: res.ok, status: res.status, data };
}

export async function opsRefresh() {
  loading = true;
  try {
    const s = await api("/api/operator/status");
    status = s.data ?? { configured: false, signedIn: false };
    if (status.signedIn) {
      const [o, j] = await Promise.all([api("/api/ops/overview"), api("/api/journal")]);
      overview = o.ok ? o.data : { configured: true, reachable: false };
      journal = j.ok && Array.isArray(j.data) ? j.data : [];
      if (detail) {
        const d = await api(`/api/ops/threads/${enc(detail.id)}`);
        if (d.ok) detail = d.data;
      }
    } else {
      overview = null;
      journal = [];
    }
  } catch {
    overview = { configured: true, reachable: false };
  } finally {
    loading = false;
  }
}

const when = (t) => {
  if (!t) return "—";
  const d = new Date(t);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("ko-KR", { timeZone: "Asia/Seoul", hour12: false });
};

function statusBadge(k, map) {
  const tone = { completed: "ok", running: "blue", "in-progress": "blue", interrupted: "warn", error: "down", blocked: "warn", cancelled: "down" }[k] || "";
  return `<span class="badge ${tone}"><u></u>${map[k] || k}</span>`;
}

function signIn(icon, esc) {
  if (status && status.configured === false)
    return `<article class="ops-gate"><h2>${icon(KeyRound, 18)} 운영자 콘솔 미설정</h2><p>서버에 <code>CONSOLE_KEY</code>가 설정되지 않아 운영 기능이 모두 닫혀 있습니다. 환경 변수로 콘솔 키(8자 이상)를 설정한 뒤 다시 빌드·배포하세요. 런타임 자격 증명(<code>RUNTIME_URL</code>, <code>RUNTIME_TOKEN</code>)은 서버에만 둡니다.</p></article>`;
  return `<article class="ops-gate"><h2>${icon(LogIn, 18)} 운영자 로그인</h2><p>Decepticon 런타임에 세션을 보내고 승인 요청에 응답하려면 콘솔 키로 로그인하세요. 로그인은 이 브라우저에 8시간 동안 유지됩니다.</p>
  <div class="ops-row"><input id="ops-key" type="password" autocomplete="off" placeholder="콘솔 키" aria-label="콘솔 키" maxlength="512"><button class="primary" data-ops="signin" ${signingIn ? "" : ""}>${icon(LogIn, 16)} 로그인</button></div>
  <small role="status" id="ops-msg">${esc(message)}</small></article>`;
}

export function opsView(page, ctx) {
  const { icon, esc } = ctx;
  if (!status) return `<article><h2>운영 상태 확인 중…</h2></article>`;
  if (!status.signedIn) return signIn(icon, esc);
  if (!overview)
    return `<article><h2>런타임 연결 확인 중…</h2></article>`;

  const threads = overview.threads ?? [];
  const pending = overview.pending ?? [];
  const assistants = overview.assistants ?? [];

  const connected = overview.reachable
    ? `<span class="badge ok"><u></u>런타임 연결됨</span>`
    : `<span class="badge down"><u></u>런타임 미연결</span>`;

  const cards = `<div class="cards ops-cards">
    <article style="--accent:#569cff"><h3><i>${icon(Workflow, 19)}</i>런타임</h3><div class="value">${overview.reachable ? "정상" : "미연결"}<small>${overview.reachable ? "LangGraph 호환 API" : "RUNTIME_URL 확인"}</small></div></article>
    <article style="--accent:#a68bff"><h3><i>${icon(Bot, 19)}</i>등록 에이전트</h3><div class="value">${overview.reachable ? assistants.length : "—"}<small>assistants/search</small></div></article>
    <article style="--accent:#2bd4ad"><h3><i>${icon(ListChecks, 19)}</i>최근 세션</h3><div class="value">${threads.length}<small>최신 30개</small></div></article>
    <article style="--accent:#ffb454"><h3><i>${icon(Siren, 19)}</i>승인 대기</h3><div class="value">${pending.length}<small>응답 필요한 세션</small></div></article>
  </div>`;

  if (!overview.reachable)
    return `${cards}<article class="ops-gate"><h2>${icon(Link2Off, 18)} 런타임에 연결할 수 없습니다</h2><p>서버가 Decepticon 런타임의 LangGraph 호환 API에 접근하지 못했습니다. <code>RUNTIME_URL</code>(예: <code>https://호스트:2024</code>)과 필요 시 <code>RUNTIME_TOKEN</code>이 서버 환경에 설정됐는지, 런타임이 실행 중인지 확인하세요. 콘솔은 런타임 자격 증명을 브라우저로 보내지 않습니다.</p></article>`;

  const pendingPanel = `<article><h2>${icon(Siren, 17)} 승인·질문 대기</h2>${
    pending.length
      ? pending
          .map(
            (p) =>
              `<div class="log"><b>${esc(p.title)} · ${esc(p.engagement || "—")}</b><small>${esc(p.assistant || "—")} · ${when(p.updatedAt)}</small>${p.interrupts
                .map(
                  (it) =>
                    `<span class="ops-q">${it.type === "question" ? esc(it.question || it.header || "질문") : "런타임 승인 요청"}</span>`,
                )
                .join("")}<div class="ops-row"><button data-ops="open" data-thread="${esc(p.threadId)}">${icon(ChevronRight, 15)} 세션 열기</button></div></div>`,
          )
          .join("")
      : "<p>대기 중인 승인이나 질문이 없습니다.</p>"
  }</article>`;

  const threadRows = threads.length
    ? `<div class="scroll"><table><thead><tr>${["제목", "에이전트", "인게이지먼트", "상태", "업데이트", ""].map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${threads
        .map(
          (t) =>
            `<tr data-thread-row="${esc(t.id)}"><td><button data-ops="open" data-thread="${esc(t.id)}">${esc(t.title)}</button></td><td>${esc(t.assistant || "—")}</td><td>${esc(t.engagement || "—")}</td><td>${statusBadge(t.status, RUN)}</td><td>${when(t.updatedAt)}</td><td>${icon(ChevronRight, 16)}</td></tr>`,
        )
        .join("")}</tbody></table></div>`
    : "<p>아직 세션이 없습니다. 아래 운영 폼에서 첫 세션을 시작하세요.</p>";

  const options = assistants.length
    ? assistants
        .map((a) => `<option value="${esc(a.id)}">${esc(a.id)}</option>`)
        .join("")
    : `<option value="decepticon">decepticon</option>`;

  const dispatch = `<article><h2>${icon(Play, 17)} 새 세션 운영</h2><div class="ops-form">
    <label>에이전트<select id="ops-assistant">${options}</select></label>
    <label>인게이지먼트 슬러그<input id="ops-engagement" placeholder="예: acme-q1" maxlength="64" value="engagement"></label>
    <textarea id="ops-message" maxlength="4000" placeholder="에이전트에게 보낼 지시. RoE가 승인한 범위 안에서만 동작합니다."></textarea>
    <div class="ops-row"><button class="primary" data-ops="dispatch">${icon(Play, 16)} 세션 시작</button><small role="status" id="ops-msg">${esc(message)}</small></div>
  </div>
  <small class="ops-note">세션은 런타임에 스레드와 실행을 만듭니다. 실제 범위·예산·시간창 강제는 런타임이 수행합니다.</small></article>`;

  const journalPanel = `<article><h2>${icon(NotebookPen, 17)} 운영 일지 <small>콘솔 작업 기록</small></h2>${
    journal.length
      ? journal
          .map(
            (j) =>
              `<div class="log"><b>${esc(j.summary)}</b><small>${when(j.at)} · ${esc(j.kind)}${j.threadId ? " · " + esc(j.threadId.slice(0, 10)) : ""}</small>${j.detail ? esc(j.detail) : ""}</div>`,
          )
          .join("")
      : "<p>기록이 없습니다.</p>"
  }</article>`;

  return `${cards}<section class="ops-grid">${pendingPanel}<article><h2>${icon(Bot, 17)} 최근 세션 <button class="link" data-ops="refresh">${icon(RefreshCw, 14)} 새로고침</button></h2>${threadRows}</article></section>${dispatch}${journalPanel}`;
}

function threadDialog(icon, esc) {
  const d = detail;
  if (!d) return "";
  const objectives = d.objectives ?? [];
  const messages = d.messages ?? [];
  const interrupts = d.interrupts ?? [];
  const runs = d.runs ?? [];
  const active = runs.find((r) => r.status === "running" || r.status === "pending");

  const objHtml = objectives.length
    ? `<div class="scroll"><table><thead><tr>${["ID", "목표", "단계", "상태", "담당", "우선"].map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${objectives
        .map(
          (o) =>
            `<tr><td>${esc(o.id)}</td><td>${esc(o.title)}</td><td>${esc(o.phase || "—")}</td><td>${statusBadge(o.status, STATUS)}</td><td>${esc(o.owner || "—")}</td><td>${o.priority ?? "—"}</td></tr>`,
        )
        .join("")}</tbody></table></div>`
    : `<p>OPPLAN 목표가 아직 없습니다.</p>`;

  const msgHtml = messages.length
    ? `<div class="ops-log">${messages
        .slice(-12)
        .map(
          (m) =>
            `<div class="ops-msg ${m.role === "user" ? "me" : ""}"><small>${esc(m.role)}${m.name ? " · " + esc(m.name) : ""}</small>${esc(m.text)}</div>`,
        )
        .join("")}</div>`
    : "<p>대화 기록이 없습니다.</p>";

  const interruptHtml = interrupts.length
    ? interrupts
        .map((it) => {
          if (it.type === "question") {
            const opts = it.options
              .map(
                (o) =>
                  `<button data-ops="answer" data-answer="${esc(o.label)}"><b>${esc(o.label)}</b><small>${esc(o.description)}</small></button>`,
              )
              .join("");
            return `<div class="ops-interrupt"><b class="warn">${esc(it.header || "질문")}</b><p>${esc(it.question)}</p>${opts}<div class="ops-row"><input id="ops-answer" placeholder="직접 입력" maxlength="2000"><button class="primary" data-ops="answer-free">${icon(Send, 15)} 응답</button></div></div>`;
          }
          return `<div class="ops-interrupt"><b class="warn">런타임 승인 요청</b><p>${esc(it.payload || "")}</p><div class="ops-row"><button class="primary" data-ops="answer" data-answer="true">승인</button><button data-ops="answer" data-answer="false">거부</button></div></div>`;
        })
        .join("")
    : "";

  return `<h2>${icon(Bot, 18)} ${esc(d.title)}<button aria-label="닫기" id="dismiss">✕</button></h2>
  <div class="detail ops-detail">
    <small>${esc(d.id)} · ${esc(d.assistant || "—")} · ${esc(d.engagement || "—")} · ${statusBadge(d.status, RUN)}</small>
    ${interruptHtml}
    <h3>OPPLAN</h3>${objHtml}
    <h3>대화</h3>${msgHtml}
    <div class="ops-row"><input id="ops-followup" placeholder="이 세션에 메시지 보내기" maxlength="4000"><button class="primary" data-ops="send">${icon(Send, 15)} 보내기</button>${
      active
        ? `<button data-ops="cancel">${icon(Square, 15)} 실행 취소</button>`
        : ""
    }</div>
    <small role="status" id="ops-detail-msg">${esc(message)}</small>
  </div>`;
}

export async function opsAction(b, render, ctx) {
  const { icon, esc } = ctx;
  const act = b.dataset.ops;
  if (!act) return false;

  if (act === "signin") {
    const key = $("#ops-key")?.value ?? "";
    if (!key) return true;
    signingIn = false;
    const r = await api("/api/operator/session", {
      method: "POST",
      body: JSON.stringify({ key }),
    });
    signingIn = true;
    if (!r.ok) message = "로그인 실패: 콘솔 키를 확인하세요.";
    else {
      message = "";
      await opsRefresh();
    }
    render();
    return true;
  }
  if (act === "logout") {
    await api("/api/operator/session", { method: "DELETE" });
    status = { ...status, signedIn: false };
    overview = null;
    detail = null;
    message = "";
    render();
    return true;
  }
  if (act === "refresh") {
    await opsRefresh();
    render();
    return true;
  }
  if (act === "open") {
    const id = b.dataset.thread;
    const r = await api(`/api/ops/threads/${enc(id)}`);
    const dialog = document.querySelector("dialog");
    if (!r.ok) {
      message = "세션을 불러오지 못했습니다.";
      render();
      return true;
    }
    detail = r.data;
    detail.id = detail.id || id;
    message = "";
    dialog.innerHTML = threadDialog(icon, esc);
    dialog.querySelector("#dismiss").onclick = () => dialog.close();
    dialog.showModal();
    return true;
  }
  if (act === "dispatch") {
    const assistant = $("#ops-assistant")?.value;
    const engagement = ($("#ops-engagement")?.value || "").trim();
    const text = ($("#ops-message")?.value || "").trim();
    if (!assistant || !engagement || !text) {
      message = "에이전트, 인게이지먼트, 지시를 모두 입력하세요.";
      render();
      return true;
    }
    b.disabled = true;
    const r = await api("/api/ops/threads", {
      method: "POST",
      body: JSON.stringify({ assistant, message: text, engagement }),
    });
    if (!r.ok) message = dispatchError(r.data?.error);
    else {
      message = `세션 시작됨 · ${r.data?.threadId?.slice(0, 8) ?? ""}`;
      await opsRefresh();
    }
    render();
    return true;
  }
  if (act === "send") {
    if (!detail) return true;
    const text = ($("#ops-followup")?.value || "").trim();
    if (!text) return true;
    const r = await api(`/api/ops/threads/${enc(detail.id)}/messages`, {
      method: "POST",
      body: JSON.stringify({ message: text }),
    });
    message = r.ok ? "메시지를 보냈습니다." : dispatchError(r.data?.error);
    await opsRefresh();
    const dialog = document.querySelector("dialog");
    if (dialog?.open) dialog.innerHTML = threadDialog(icon, esc);
    render();
    return true;
  }
  if (act === "answer" || act === "answer-free") {
    if (!detail) return true;
    const answer =
      act === "answer"
        ? b.dataset.answer === "true"
          ? true
          : b.dataset.answer === "false"
            ? false
            : b.dataset.answer
        : ($("#ops-answer")?.value || "").trim();
    if (answer === "" || answer === undefined) return true;
    const r = await api(`/api/ops/threads/${enc(detail.id)}/resume`, {
      method: "POST",
      body: JSON.stringify({ answer }),
    });
    message = r.ok ? "응답을 보냈습니다." : dispatchError(r.data?.error);
    await opsRefresh();
    const dialog = document.querySelector("dialog");
    if (dialog?.open) dialog.innerHTML = threadDialog(icon, esc);
    render();
    return true;
  }
  if (act === "cancel") {
    if (!detail) return true;
    const r = await api(`/api/ops/threads/${enc(detail.id)}/cancel`, { method: "POST" });
    message = r.ok ? (r.data?.cancelled ? "실행 취소를 요청했습니다." : "진행 중인 실행이 없습니다.") : dispatchError(r.data?.error);
    await opsRefresh();
    const dialog = document.querySelector("dialog");
    if (dialog?.open) dialog.innerHTML = threadDialog(icon, esc);
    render();
    return true;
  }
  return false;
}

function dispatchError(code) {
  return {
    runtime_not_configured: "런타임이 설정되지 않았습니다.",
    runtime_unreachable: "런타임에 연결할 수 없습니다.",
    assistant_not_registered: "런타임에 등록되지 않은 에이전트입니다.",
    no_pending_interrupt: "대기 중인 승인·질문이 없습니다.",
    run_active: "이미 실행 중인 작업이 있어 응답을 보낼 수 없습니다.",
    invalid: "입력 형식이 올바르지 않습니다.",
    not_found: "세션을 찾을 수 없습니다.",
  }[code] || "요청이 거부되었습니다.";
}
