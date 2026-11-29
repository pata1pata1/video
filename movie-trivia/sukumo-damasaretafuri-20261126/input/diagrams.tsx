// Diagrams for sukumo-damasaretafuri-20261126 only, by the name used in the script (visual.diagram).
// Shared parts: src/diagram-kit.tsx (useSteps, Svg, T, Card). Colors: color.accent / color.cool.
import React from "react";
import { Card, Diagrams, H, StepFrames, Svg, T, useSteps, W } from "../../src/diagram-kit";
import { color } from "../../src/theme";

const Arrow: React.FC<{ x1: number; x2: number; y: number; opacity: number }> = ({ x1, x2, y, opacity }) => (
  <g opacity={opacity}>
    <line x1={x1} y1={y} x2={x2 - 18} y2={y} stroke={color.accent} strokeWidth={8} />
    <polygon points={`${x2},${y} ${x2 - 28},${y - 18} ${x2 - 28},${y + 18}`} fill={color.accent} />
  </g>
);

/** SNS の投資広告 → メッセージアプリ → 投資アプリ（数字が増えて見える）→ 現金の手渡し */
const Flow: React.FC<{ steps: StepFrames }> = ({ steps }) => {
  const { reveal, current } = useSteps(steps);
  const boxW = 380;
  const gap = 90;
  const total = boxW * 4 + gap * 3;
  const x0 = (W - total) / 2;
  const y = H / 2 - 150;
  const items: [string, string][] = [
    ["SNSの", "投資広告"],
    ["メッセージ", "アプリ"],
    ["投資アプリ", "数字が増える"],
    ["現金を", "手渡し"],
  ];
  return (
    <Svg>
      <T x={W / 2} y={110} size={60} weight={900}>
        詐欺の流れ
      </T>
      {items.map(([a, b], i) => {
        const x = x0 + i * (boxW + gap);
        const r = reveal(i + 1);
        return (
          <g key={i} opacity={r}>
            <Card x={x} y={y} w={boxW} h={300} highlight={current(i + 1)} />
            <T x={x + boxW / 2} y={y + 110} size={54} weight={900}>
              {a}
            </T>
            <T x={x + boxW / 2} y={y + 195} size={54} weight={900} fill={i >= 2 ? color.accent : undefined}>
              {b}
            </T>
            {i < 3 ? <Arrow x1={x + boxW + 8} x2={x + boxW + gap - 8} y={y + 150} opacity={reveal(i + 2)} /> : null}
          </g>
        );
      })}
      <g opacity={reveal(3)}>
        <T x={x0 + 2 * (boxW + gap) + boxW / 2} y={y + 380} size={40} weight={700} fill={color.cool}>
          アプリの画面の上で増えていく
        </T>
      </g>
    </Svg>
  );
};

/** 11月25日 情報を入手 → 女性に連絡 → 11月26日 駐車場 → 現行犯逮捕 */
const Sting: React.FC<{ steps: StepFrames }> = ({ steps }) => {
  const { reveal, current } = useSteps(steps);
  const rows: [string, string][] = [
    ["11月25日", "警察が被害の情報を入手"],
    ["同じ日", "女性に連絡　だまされたふり作戦"],
    ["11月26日", "約束の駐車場に男が現れる"],
    ["その場で", "詐欺未遂の疑いで現行犯逮捕"],
  ];
  const top = 190;
  const rowH = 150;
  const lineX = 520;
  return (
    <Svg>
      <T x={W / 2} y={100} size={60} weight={900}>
        だまされたふり作戦
      </T>
      <line x1={lineX} y1={top + 20} x2={lineX} y2={top + rowH * 3 + 40} stroke={color.cool} strokeWidth={6} opacity={reveal(2)} />
      {rows.map(([d, t], i) => {
        const y = top + i * rowH + 40;
        const hl = current(i + 1);
        return (
          <g key={i} opacity={reveal(i + 1)}>
            <circle cx={lineX} cy={y} r={22 + 6 * hl} fill={i === 3 ? color.accent : color.cool} />
            <T x={lineX - 60} y={y} size={52} weight={900} anchor="end">
              {d}
            </T>
            <T x={lineX + 70} y={y} size={52} weight={i === 3 ? 900 : 700} anchor="start" fill={i === 3 ? color.accent : undefined}>
              {t}
            </T>
          </g>
        );
      })}
    </Svg>
  );
};

export const DIAGRAMS: Diagrams = { flow: Flow, sting: Sting };
