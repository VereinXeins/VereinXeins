import LinearProgress from "@mui/material/LinearProgress";

export function Meter({ value, max, label }: { value: number; max: number; label: string }) {
  const percent = max > 0 ? Math.round(Math.min(1, value / max) * 100) : 0;
  return <LinearProgress variant="determinate" color="secondary" value={percent} aria-label={label} sx={{ height: 8, borderRadius: 4, bgcolor: "highlight", "& .MuiLinearProgress-bar": { bgcolor: "meter" } }} />;
}
