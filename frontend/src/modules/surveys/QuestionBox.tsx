import Box from "@mui/material/Box";
import type { ReactNode } from "react";

export function QuestionBox({ children }: { children: ReactNode }) {
  return <Box sx={{ p: 2.5, border: 1, borderColor: "divider", borderRadius: "14px", bgcolor: "background.paper" }}>{children}</Box>;
}
