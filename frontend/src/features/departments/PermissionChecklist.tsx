import Box from "@mui/material/Box";
import Checkbox from "@mui/material/Checkbox";
import Chip from "@mui/material/Chip";
import FormControlLabel from "@mui/material/FormControlLabel";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";

import type { PermissionInfo } from "../../api/gen";
import { inCatalogOrder } from "./suggestions";

type Props = { catalog: PermissionInfo[]; value: string[]; onChange: (value: string[]) => void; standard?: string[] };

export function PermissionChecklist({ catalog, value, onChange, standard }: Props) {
  const groups = [...new Set(catalog.map((p) => p.group))];
  const toggle = (key: string, checked: boolean) => onChange(inCatalogOrder(catalog, checked ? [...value, key] : value.filter((k) => k !== key)));

  return (
    <Stack spacing={2.5}>
      {groups.map((group) => (
        <Box key={group} component="fieldset" aria-label={group} sx={{ border: 0, p: 0, m: 0, minWidth: 0 }}>
          <Typography component="legend" variant="overline" color="textSecondary" sx={{ p: 0 }}>
            {group}
          </Typography>
          <Stack spacing={1}>
            {catalog
              .filter((p) => p.group === group)
              .map((p) => {
                const checked = value.includes(p.key);
                return (
                  <Stack key={p.key} direction="row" useFlexGap sx={{ alignItems: "flex-start", justifyContent: "space-between", flexWrap: "wrap", columnGap: 1 }}>
                    <FormControlLabel
                      sx={{ alignItems: "flex-start", m: 0, minWidth: 0, flex: "1 1 16rem" }}
                      control={<Checkbox checked={checked} onChange={(e) => toggle(p.key, e.target.checked)} sx={{ mt: -0.5, ml: -1 }} />}
                      label={
                        <>
                          <Typography sx={{ fontWeight: 600 }}>{p.name}</Typography>
                          <Typography variant="body2" color="textSecondary">
                            {p.description}
                          </Typography>
                        </>
                      }
                    />
                    {standard && checked !== standard.includes(p.key) && <Chip size="small" variant="outlined" label="weicht vom Standard ab" sx={{ ml: 4 }} />}
                  </Stack>
                );
              })}
          </Stack>
        </Box>
      ))}
    </Stack>
  );
}
