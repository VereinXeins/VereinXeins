import Card from "@mui/material/Card";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { ReactNode, Ref } from "react";

type Props = { title: string; action?: ReactNode; titleRef?: Ref<HTMLHeadingElement>; children: ReactNode };

export function Panel({ title, action, titleRef, children }: Props) {
  return (
    <Card component="section" sx={{ p: 3 }}>
      <Stack direction="row" sx={{ justifyContent: "space-between", alignItems: "center", gap: 1, mb: 2 }}>
        <Typography ref={titleRef} tabIndex={titleRef ? -1 : undefined} variant="h6" component="h2">
          {title}
        </Typography>
        {action}
      </Stack>
      {children}
    </Card>
  );
}
