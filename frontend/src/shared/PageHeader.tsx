import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { ReactNode } from "react";

import { IconBadge } from "./IconBadge";

type Props = {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  compact?: boolean;
  /** A single row on phones too, without the icon there. */
  slim?: boolean;
};

export function PageHeader({ icon, title, description, action, compact = false, slim = false }: Props) {
  return (
    <Stack direction={slim ? "row" : { xs: "column", sm: "row" }} spacing={2} sx={{ justifyContent: "space-between", alignItems: slim ? "center" : { sm: "flex-end" }, mb: slim ? 0 : compact ? { sm: 2 } : 4 }}>
      <Stack direction="row" useFlexGap spacing={2} sx={{ minWidth: 0, alignItems: compact ? { xs: "center", sm: "flex-start" } : undefined }}>
        {icon && (
          <Box sx={{ display: slim ? { xs: "none", sm: "block" } : undefined }}>
            <IconBadge solid size={48}>
              {icon}
            </IconBadge>
          </Box>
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
