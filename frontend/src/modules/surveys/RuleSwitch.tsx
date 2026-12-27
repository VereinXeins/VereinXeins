import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import Typography from "@mui/material/Typography";
import { useId, type ReactNode } from "react";

type Props = { icon: ReactNode; label: string; text: string; checked: boolean; disabled: boolean; onChange: (checked: boolean) => void };

export function RuleSwitch({ icon, label, text, checked, disabled, onChange }: Props) {
  const textId = useId();
  return (
    <Stack
      component="label"
      direction="row"
      spacing={2}
      sx={{
        alignItems: "center",
        p: 2,
        borderRadius: "12px",
        border: 1,
        borderColor: checked ? "secondary.main" : "divider",
        bgcolor: checked ? "highlight" : "transparent",
        cursor: disabled ? "default" : "pointer",
      }}
    >
      {icon}
      <Box sx={{ flexGrow: 1 }}>
        <Typography sx={{ fontWeight: 600 }}>{label}</Typography>
        <Typography id={textId} variant="body2" color="textSecondary">
          {text}
        </Typography>
      </Box>
      <Switch
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        slotProps={{ input: { "aria-label": label, "aria-describedby": textId } }}
      />
    </Stack>
  );
}
