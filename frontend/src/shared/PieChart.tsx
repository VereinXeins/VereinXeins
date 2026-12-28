import Box from "@mui/material/Box";
import { useTheme } from "@mui/material/styles";

type Slice = { key: string; label: string; count: number };

const size = 200;
const center = size / 2;
const radius = center - 2;
// Below this share a letter does not fit into the slice.
const minLetterShare = 0.04;

const letterOf = (index: number) => String.fromCharCode(65 + index);

function usePalette() {
  const theme = useTheme();
  return (theme.vars ?? theme).palette;
}

// The letter says which slice is meant without having to compare colours.
export function PieKey({ index }: { index: number }) {
  const slot = usePalette().chart[index];
  return (
    <Box
      component="span"
      aria-hidden
      sx={{ width: 24, height: 24, flexShrink: 0, display: "grid", placeItems: "center", borderRadius: "6px", bgcolor: slot?.fill, color: slot?.text, fontSize: "0.8rem", fontWeight: 700 }}
    >
      {letterOf(index)}
    </Box>
  );
}

// Only for shares that add up to a whole. The numbers belong next to it, marked with PieKey.
export function PieChart({ slices, label }: { slices: Slice[]; label: string }) {
  const { chart, background } = usePalette();
  const total = slices.reduce((sum, s) => sum + s.count, 0);
  const point = (share: number, r: number) => {
    const angle = share * 2 * Math.PI;
    return { x: center + r * Math.sin(angle), y: center - r * Math.cos(angle) };
  };
  const shown = slices.map((s, index) => {
    const start = slices.slice(0, index).reduce((sum, other) => sum + other.count, 0) / total;
    return { ...s, index, start, share: s.count / total };
  });
  const description = slices.map((s) => `${s.label}: ${s.count}`).join(", ");

  return (
    <Box component="svg" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${label}. ${description}`} sx={{ width: size, maxWidth: "100%", flexShrink: 0 }}>
      {shown
        .filter((s) => s.count > 0)
        .map(({ key, label: name, count, index, start, share }) => {
          const slot = chart[index];
          const from = point(start, radius);
          const to = point(start + share, radius);
          const middle = share === 1 ? { x: center, y: center } : point(start + share / 2, radius * 0.66);
          const shape = { fill: slot?.fill, stroke: background.paper, strokeWidth: 2 };
          return (
            <g key={key}>
              <title>{`${name}: ${count} · ${Math.round(share * 100)} %`}</title>
              {share === 1 ? (
                <circle cx={center} cy={center} r={radius} {...shape} />
              ) : (
                <path d={`M ${center} ${center} L ${from.x} ${from.y} A ${radius} ${radius} 0 ${share > 0.5 ? 1 : 0} 1 ${to.x} ${to.y} Z`} {...shape} />
              )}
              {share >= minLetterShare && (
                <text x={middle.x} y={middle.y} fill={slot?.text} fontSize={15} fontWeight={700} textAnchor="middle" dominantBaseline="central">
                  {letterOf(index)}
                </text>
              )}
            </g>
          );
        })}
    </Box>
  );
}
