import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { ReactNode } from "react";

import { IconBadge } from "./IconBadge";

type Props = { icon?: ReactNode; title: string; description?: string; action?: ReactNode; compact?: boolean };

export function PageHeader({ icon, title, description, action, compact = false }: Props) {
  return (
    <Stack direction={{ xs: "column", sm: "row" }} spacing={2} sx={{ justifyContent: "space-between", alignItems: { sm: "flex-end" }, mb: compact ? { sm: 2 } : 4 }}>
      <Stack direction="row" spacing={2} sx={{ minWidth: 0, alignItems: compact ? { xs: "center", sm: "flex-start" } : undefined }}>
        {icon && (
          <IconBadge solid size={48}>
            {icon}
          </IconBadge>
        )}
        <div>
          <Typography variant="h4" component="h1">
            {title}
          </Typography>
          {description && (
            <Typography color="textSecondary" sx={{ mt: 0.5, maxWidth: 640, display: compact ? { xs: "none", sm: "block" } : undefined }}>
              {description}
            </Typography>
          )}
        </div>
      </Stack>
      {action}
    </Stack>
  );
}
