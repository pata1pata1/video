// news-mt-jieitai-byoin-20261228 の図解。引用は報道された文言を文字で組み直したもの（実物の画像ではない）。
import React from "react";
import { Card, Diagrams, H, StepFrames, Svg, T, W, useSteps } from "../../src/diagram-kit";
import { color } from "../../src/theme";

type P = { steps: StepFrames };
const DOC = "#ffd23f";
const TES = color.accentOnDark;

/** 誰の言葉かの札（左上）。 */
const Tag: React.FC<{ x: number; y: number; w: number; fill: string; children: string }> = ({ x, y, w, fill, children }) => (
  <g>
    <rect x={x} y={y} width={w} height={76} fill={fill} />
    <T x={x + w / 2} y={y + 40} size={44} weight={900} fill="#0b0b0d">{children}</T>
  </g>
);

const QUOTES: { who: string; doc: boolean; l: string[]; hot?: number }[] = [
  { who: "逮捕前に提出", doc: true, l: ["陳述書"], hot: 0 },
  { who: "陳述書", doc: true, l: ["3年のお付き合いがあり", "ずっと面倒を見てきました"], hot: 1 },
  { who: "陳述書", doc: true, l: ["竹刀で「活」", "ムチで「気づきを与えた」"], hot: 1 },
  { who: "現場にいた隊員", doc: false, l: ["訓練とは言わない", "リンチのようだった"], hot: 1 },
  { who: "陳述書", doc: true, l: ["緊急性が高いと思える", "症状はありませんでした"], hot: 1 },
  { who: "陳述書", doc: true, l: ["病院に行きたいと言ったのに", "断ったことはありません"], hot: 1 },
  { who: "現場にいた隊員の証言", doc: false, l: ["病院に連れて行ったら", "警察沙汰になる"], hot: 1 },
  { who: "24日朝 部隊への報告", doc: false, l: ["体調不良のため", "休ませてもらいたい"], hot: 1 },
];
const Quote: React.FC<P> = ({ steps }) => {
  const { current } = useSteps(steps);
  return (
    <Svg>
      {QUOTES.map((q, i) => {
        const c = q.doc ? DOC : TES;
        const one = q.l.length === 1;
        return (
          <g key={i} opacity={current(i + 1)}>
            <Tag x={170} y={H / 2 - 300} w={90 + q.who.length * 46} fill={c}>{q.who}</Tag>
            <rect x={170} y={H / 2 - 180} width={10} height={one ? 300 : 400} fill={c} />
            {q.l.map((t, k) => (
              <T key={t} x={240} y={one ? H / 2 - 30 : H / 2 - 75 + k * 190} size={one ? 260 : 118} weight={900} anchor="start" fill={k === q.hot && !one ? c : color.ink}>{t}</T>
            ))}
          </g>
        );
      })}
    </Svg>
  );
};

const Doc: React.FC<P> = ({ steps }) => {
  const { reveal } = useSteps(steps);
  const p = reveal(1);
  return (
    <Svg>
      <g opacity={p}>
        <rect x={250} y={H / 2 - 340} width={500} height={660} fill="#e9e4d8" transform={`rotate(-3 500 ${H / 2})`} />
        <rect x={270} y={H / 2 - 335} width={500} height={660} fill="#f6f2e8" />
        <T x={520} y={H / 2 - 240} size={78} weight={900} fill="#1a1a1a">陳 述 書</T>
        {Array.from({ length: 8 }, (_, i) => <rect key={i} x={330} y={H / 2 - 140 + i * 50} width={i % 3 === 2 ? 270 : 380} height={12} fill="#b9b2a2" />)}
        <T x={520} y={H / 2 + 285} size={34} weight={500} fill="#6a6456">イメージ</T>
      </g>
      <T x={880} y={H / 2 - 170} size={60} anchor="start" fill={color.inkSoft}>作成したとされるのは</T>
      <T x={880} y={H / 2 - 40} size={104} weight={900} anchor="start">阿部亮容疑者</T>
      <T x={880} y={H / 2 + 90} size={64} anchor="start" fill={DOC}>訓練を企画した陸自OB</T>
    </Svg>
  );
};

const ROWS = [["9月24日", "3尉の死亡を確認"], ["10月21日", "陳述書の日付"], ["12月17日", "5人を逮捕"]];
const Timeline: React.FC<P> = ({ steps }) => {
  const { step, reveal } = useSteps(steps);
  return (
    <Svg>
      <line x1={330} y1={150} x2={330} y2={H - 120} stroke={color.line} strokeWidth={6} />
      {ROWS.map(([d, t], i) => {
        const on = step === i + 1;
        const y = 210 + i * 235;
        return (
          <g key={d} opacity={reveal(i + 1)}>
            <circle cx={330} cy={y} r={on ? 26 : 16} fill={on ? TES : color.inkSoft} />
            <T x={420} y={y} size={86} weight={900} anchor="start" fill={on ? TES : color.inkSoft}>{d}</T>
            <T x={900} y={y} size={86} weight={900} anchor="start" fill={on ? color.ink : color.inkSoft}>{t}</T>
          </g>
        );
      })}
    </Svg>
  );
};

const People: React.FC<P> = ({ steps }) => {
  const { reveal } = useSteps(steps);
  const p = reveal(1);
  const person = (cx: number, cy: number, fill: string) => (
    <g key={cx}><circle cx={cx} cy={cy - 44} r={38} fill={fill} /><path d={`M ${cx - 62} ${cy + 76} a 62 68 0 0 1 124 0 z`} fill={fill} /></g>
  );
  return (
    <Svg>
      <g opacity={p}>
        <T x={560} y={200} size={84} weight={900}>指導役 5人</T>
        {[0, 1, 2, 3, 4].map((i) => person(240 + i * 160, 430, i === 0 ? DOC : color.inkSoft))}
        <T x={560} y={620} size={56} fill={color.inkSoft}>陸自OB 1人・現役隊員 4人</T>
        <line x1={1090} y1={150} x2={1090} y2={660} stroke={color.line} strokeWidth={5} />
        <T x={1450} y={200} size={84} weight={900}>受講者 2人</T>
        {person(1350, 430, TES)}
        {person(1550, 430, color.inkSoft)}
        <T x={1450} y={620} size={56} fill={TES}>1人が亡くなった3尉</T>
      </g>
    </Svg>
  );
};

const VS = [
  { a: ["陳述書", "気づきを与えた"], b: ["現場にいた隊員", "リンチのようだった"] },
  { a: ["陳述書", "温めて飲ませていた"], b: ["捜査関係者", "意識のない状態"] },
  { a: ["陳述書", "回復すると考えた"], b: ["警察の見方", "発覚を免れるためか"] },
];
const Versus: React.FC<P> = ({ steps }) => {
  const { current } = useSteps(steps);
  return (
    <Svg>
      {VS.map((v, i) => (
        <g key={i} opacity={current(i + 1)}>
          <Tag x={170} y={110} w={90 + v.a[0].length * 46} fill={DOC}>{v.a[0]}</Tag>
          <T x={170} y={290} size={132} weight={900} anchor="start">{v.a[1]}</T>
          <line x1={170} y1={H / 2 + 10} x2={W - 170} y2={H / 2 + 10} stroke={color.line} strokeWidth={5} />
          <Tag x={170} y={H / 2 + 60} w={90 + v.b[0].length * 46} fill={TES}>{v.b[0]}</Tag>
          <T x={170} y={H / 2 + 240} size={132} weight={900} anchor="start" fill={TES}>{v.b[1]}</T>
        </g>
      ))}
    </Svg>
  );
};

const CARE = [["2時間に1回", "おう吐"], ["1時間に1回", "水分を温めて飲ませた"]];
const Care: React.FC<P> = ({ steps }) => {
  const { step, reveal } = useSteps(steps);
  return (
    <Svg>
      <Tag x={170} y={90} w={330} fill={DOC}>陳述書の説明</Tag>
      {CARE.map(([a, b], i) => (
        <g key={a} opacity={reveal(i + 1) * (step === i + 1 ? 1 : 0.55)}>
          <T x={170} y={320 + i * 250} size={100} weight={900} anchor="start" fill={DOC}>{a}</T>
          <T x={840} y={320 + i * 250} size={92} weight={900} anchor="start">{b}</T>
        </g>
      ))}
    </Svg>
  );
};

const Route: React.FC<P> = ({ steps }) => {
  const { reveal } = useSteps(steps);
  const a = reveal(1);
  const b = reveal(1, 16);
  const y = H / 2;
  return (
    <Svg>
      <g opacity={a}>
        <Card x={150} y={y - 170} w={600} h={340} />
        <T x={450} y={y - 70} size={56} fill={color.inkSoft}>長野県</T>
        <T x={450} y={y + 50} size={92} weight={900}>松本駐屯地</T>
      </g>
      <line x1={790} y1={y} x2={790 + 320 * b} y2={y} stroke={TES} strokeWidth={12} />
      <polygon points={`1150,${y} 1100,${y - 34} 1100,${y + 34}`} fill={TES} opacity={b} />
      <T x={960} y={y - 80} size={60} weight={900} fill={TES} opacity={b}>車で移動</T>
      <g opacity={b}>
        <Card x={1180} y={y - 170} w={600} h={340} highlight={b} />
        <T x={1480} y={y - 70} size={48} fill={color.inkSoft}>所属する駐屯地がある</T>
        <T x={1480} y={y + 50} size={104} weight={900}>青森県</T>
      </g>
    </Svg>
  );
};

export const DIAGRAMS: Diagrams = { quote: Quote, doc: Doc, timeline: Timeline, people: People, versus: Versus, care: Care, route: Route };
