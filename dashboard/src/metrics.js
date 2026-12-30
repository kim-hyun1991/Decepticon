import { z } from "zod";
const pct = z.number().min(0).max(100),
  value = z.number().nonnegative().max(1e12),
  label = z.string().min(1).max(100);
export const snapshot = z.object({
  at: z.number().int().positive(),
  samples: z
    .array(z.tuple([pct, pct, pct, value]))
    .min(2)
    .max(361),
  services: z
    .array(z.tuple([label, z.enum(["ok", "warn", "down"]), pct, pct, label]))
    .min(1)
    .max(100),
  events: z
    .array(z.tuple([value, z.enum(["info", "warn", "error"]), label, label]))
    .max(200),
  incidents: z
    .array(
      z.object({
        id: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/),
        time: z.number().int().positive().max(8640000000000000),
        zone: z.enum(["admin", "classroom", "lab", "staff", "cloud"]),
        kind: z.enum(["malware", "sharing", "login", "mail", "backup"]),
        severity: z.enum(["critical", "high", "medium"]),
      }),
    )
    .max(200)
    .refine((rows) => new Set(rows.map((r) => r.id)).size === rows.length)
    .optional(),
  models: z
    .array(z.tuple([label, value, value, value]))
    .max(50)
    .default([]),
});
export function demo(hours) {
  const at = Date.now(),
    end = Math.floor(at / 60000);
  const samples = Array.from({ length: 91 }, (_, i) => {
    let x = end - ((90 - i) * hours * 2) / 3;
    const noise = (n) =>
      Math.abs(Math.sin(Math.floor(x * 3) + n) * 1756.18) % 1;
    return [
      22 + noise(1) * 20 + 8 * Math.sin(x * 0.53) + 24 * noise(4) ** 8,
      55 + noise(2) * 9 + 6 * Math.cos(x * 0.28) + 10 * noise(3) ** 6,
      42 + noise(8) * 1.2 + Math.sin(x / 5),
      60 + noise(7) * 82 + 25 * Math.sin(x),
    ].map((v) => +v.toFixed(1));
  });
  return {
    at,
    samples,
    incidents: [
      ["malware", "critical", "lab", 3],
      ["sharing", "high", "cloud", 8],
      ["login", "high", "admin", 14],
      ["mail", "medium", "staff", 22],
      ["backup", "medium", "admin", 37],
      ["mail", "medium", "classroom", 54],
    ].map(([kind, severity, zone, minutes], i) => ({
      id: `demo-${i}`,
      kind,
      severity,
      zone,
      time: Math.floor(at / 3600000) * 3600000 - minutes * 60000,
    })),
    services: [
      "api-gateway",
      "postgres-db",
      "redis-cache",
      "metrics-worker",
      "web-frontend",
      "log-collector",
      "notification",
      "scheduler",
      "storage",
      "proxy",
      "dashboard",
      "backup",
    ].map((name, i) => [
      name,
      i === 3 ? "warn" : i === 11 ? "down" : "ok",
      i === 11 ? 0 : +((samples.at(-1)[0] * (i + 2)) % 21).toFixed(1),
      [32, 58, 24, 86, 12, 25, 16, 24, 43, 22, 18, 0][i],
      i === 11 ? "—" : `${3 + (i % 4)}일 ${i + 2}시간`,
    ]),
    events: [
      [2, "warn", "메모리 사용률 임계치 초과", "metrics-worker"],
      [5, "info", "헬스 체크 완료", "api-gateway"],
      [12, "info", "데이터베이스 백업 완료", "postgres-db"],
      [18, "error", "서비스 중지 감지", "backup"],
      [28, "info", "캐시 동기화 완료", "redis-cache"],
      [42, "info", "로그 정리 완료", "log-collector"],
    ],
    models: [
      ["Model A", 34500, 1.27, 340],
      ["Model B", 22490, 0.82, 410],
    ],
  };
}
