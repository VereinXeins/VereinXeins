import DarkModeOutlinedIcon from "@mui/icons-material/DarkModeOutlined";
import LightModeOutlinedIcon from "@mui/icons-material/LightModeOutlined";
import SettingsBrightnessOutlinedIcon from "@mui/icons-material/SettingsBrightnessOutlined";
import { useColorScheme } from "@mui/material/styles";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";

const modes = [
  { value: "light", label: "Hell", icon: <LightModeOutlinedIcon fontSize="small" /> },
  { value: "dark", label: "Dunkel", icon: <DarkModeOutlinedIcon fontSize="small" /> },
  { value: "system", label: "Wie Gerät", icon: <SettingsBrightnessOutlinedIcon fontSize="small" /> },
] as const;

type Mode = (typeof modes)[number]["value"];

export function ColorModeToggle({ fullWidth = false }: { fullWidth?: boolean }) {
  const { mode, setMode } = useColorScheme();

  return (
    <ToggleButtonGroup
      exclusive
      size="small"
      fullWidth={fullWidth}
      value={mode ?? "system"}
      onChange={(_, next: Mode | null) => next && setMode(next)}
      aria-label="Darstellung"
    >
      {modes.map((m) => (
        <ToggleButton key={m.value} value={m.value} aria-label={m.label} title={m.label}>
          {m.icon}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}
