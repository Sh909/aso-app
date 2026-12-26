import { useEffect, useRef, useState } from "react";
import { type DayCheck, addDays } from "@aso/core";
import { formatDay } from "./api.ts";
import { t } from "./i18n.ts";

const HEIGHT = 220;
const PAD = { top: 12, right: 44, bottom: 26, left: 40 };
const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000;

/** Une solo días consecutivos con posición: los huecos y las ausencias cortan la línea. */
function segments(checks: DayCheck[]): DayCheck[][] {
  const result: DayCheck[][] = [];
  let previous: DayCheck | undefined;
  for (const check of checks) {
    if (check.position !== null) {
      if (previous && previous.position !== null && addDays(previous.day, 1) === check.day) result.at(-1)!.push(check);
      else result.push([check]);
    }
    previous = check;
  }
  return result;
}

export function RankChart({ history, marks }: { history: DayCheck[]; marks: { day: string; text: string }[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [active, setActive] = useState<number | null>(null);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => entry && setWidth(entry.contentRect.width));
    if (box.current) observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  const positions = history.flatMap((check) => (check.position === null ? [] : [check.position]));
  const first = history[0];
  const last = history.at(-1);
  if (!first || !last || positions.length === 0) {
    return <p className="empty">{history.length ? t("La app no ha aparecido en los resultados en este periodo.", "The app has not appeared in the results in this period.") : t("Aún no hay historial en este periodo.", "There is no history in this period yet.")}</p>;
  }

  // Eje invertido: el puesto 1 arriba.
  const low = Math.max(1, Math.min(...positions) - 2);
  const high = Math.max(low + 4, Math.max(...positions) + 2);
  const start = dayNumber(first.day);
  const span = dayNumber(last.day) - start;
  const inner = Math.max(50, width - PAD.left - PAD.right);
  const x = (day: string) => PAD.left + (span === 0 ? inner / 2 : ((dayNumber(day) - start) / span) * inner);
  const y = (position: number) => PAD.top + ((position - low) / (high - low)) * (HEIGHT - PAD.top - PAD.bottom);
  const ticks = [...new Set([low, Math.round((low + high) / 2), high])];
  const point = active === null ? undefined : history[active];
  const visible = marks.filter((mark) => mark.day >= first.day && mark.day <= last.day);
  const mark = visible.find((item) => item.day === point?.day);
  const move = (index: number) => setActive(Math.max(0, Math.min(history.length - 1, index)));

  return (
    <div
      className="chart" ref={box} tabIndex={0} role="group"
      aria-label={t("Evolución de la posición. Usa las flechas para recorrer los días.", "Rank over time. Use the arrow keys to move through the days.")}
      onPointerMove={(event) => {
        const px = event.clientX - event.currentTarget.getBoundingClientRect().left;
        move(history.reduce((best, check, i) => (Math.abs(x(check.day) - px) < Math.abs(x(history[best]!.day) - px) ? i : best), 0));
      }}
      onPointerLeave={() => setActive(null)} onBlur={() => setActive(null)} onFocus={() => move(history.length - 1)}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft") move((active ?? history.length) - 1);
        if (event.key === "ArrowRight") move((active ?? -1) + 1);
      }}
    >
      <svg width={width} height={HEIGHT} aria-hidden="true">
        {ticks.map((tick) => (
          <g key={tick}>
            <line className="grid" x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} />
            <text className="tick" x={PAD.left - 8} y={y(tick) + 4} textAnchor="end">{tick}</text>
          </g>
        ))}
        <text className="tick" x={PAD.left} y={HEIGHT - 6}>{formatDay(first.day)}</text>
        {span > 0 && <text className="tick" x={width - PAD.right} y={HEIGHT - 6} textAnchor="end">{formatDay(last.day)}</text>}
        {visible.map((item) => (
          <g key={item.day}><line className="mark" x1={x(item.day)} x2={x(item.day)} y1={PAD.top} y2={HEIGHT - PAD.bottom} />
            <path className="flag" d={`M${x(item.day) - 5} ${PAD.top - 8}h10l-5 8z`} /></g>
        ))}
        {point && <line className="cross" x1={x(point.day)} x2={x(point.day)} y1={PAD.top} y2={HEIGHT - PAD.bottom} />}
        {segments(history).map((part) =>
          part.length === 1
            ? <circle key={part[0]!.day} className="dot" cx={x(part[0]!.day)} cy={y(part[0]!.position!)} r={4} />
            : <polyline key={part[0]!.day} className="line" points={part.map((check) => `${x(check.day)},${y(check.position!)}`).join(" ")} />,
        )}
        {last.position !== null && (
          <>
            <circle className="dot" cx={x(last.day)} cy={y(last.position)} r={4} />
            <text className="end" x={x(last.day) + 9} y={y(last.position) + 4}>{last.position}</text>
          </>
        )}
        {point && point.position !== null && <circle className="dot" cx={x(point.day)} cy={y(point.position)} r={5} />}
      </svg>
      {point && (
        <div className="tooltip" role="status" style={{ left: Math.max(70, Math.min(width - 70, x(point.day))) }}>
          <strong>{point.position === null ? t(`Fuera de los ${point.depth}`, `Not in the top ${point.depth}`) : t(`Puesto ${point.position}`, `Rank ${point.position}`)}</strong>
          <span>{formatDay(point.day)}</span>
          {mark && <span>{t("Cambio", "Change")}: {mark.text}</span>}
        </div>
      )}
      {visible.length > 0 && <p className="small muted">▼ {t("Cambios de ficha", "Listing changes")}: {visible.map((item) => `${formatDay(item.day)} (${item.text})`).join("; ")}</p>}
    </div>
  );
}
