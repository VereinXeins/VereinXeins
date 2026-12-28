import CheckCircleOutlinedIcon from "@mui/icons-material/CheckCircleOutlined";
import EditNoteOutlinedIcon from "@mui/icons-material/EditNoteOutlined";
import PlayCircleOutlinedIcon from "@mui/icons-material/PlayCircleOutlined";
import type { ReactElement } from "react";

import type { SurveyStatus } from "../../api/gen";

export const statusIcon: Record<SurveyStatus, ReactElement> = {
  draft: <EditNoteOutlinedIcon />,
  running: <PlayCircleOutlinedIcon />,
  closed: <CheckCircleOutlinedIcon />,
};
